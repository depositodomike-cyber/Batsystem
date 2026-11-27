// Prompt de geração de INSIGHTS. A partir de um material já consolidado — uma
// ata/resumo de reunião salvo na Memória, um documento etc. — a IA destaca até
// `max` sinais que merecem a atenção do dono do sistema. O teto varia por
// origem: uma reunião rende mais sinais que um documento de referência.
// Cada insight tem severidade (cor do card) e, quando o material aponta
// claramente para uma pessoa, o nome dela em `liderado` (nome legado do campo). Devolve JSON
// { insights: [...] }.

/** Uma das quatro severidades aceitas (espelha o enum InsightSeveridade). */
export type InsightSeveridade = 'secondary' | 'warning' | 'success' | 'light';

export const SEVERIDADES: InsightSeveridade[] = [
  'secondary',
  'warning',
  'success',
  'light',
];

export interface InsightGerado {
  titulo: string;
  descricao: string;
  tipo: string;
  severidade: InsightSeveridade;
  liderado?: string;
  /** Direcionamento a que a IA disse que o insight se relaciona (id real). */
  direcionamentoId?: string;
  /** Análise completa (modal "Ver insight"), quando a IA tiver o que acrescentar. */
  analise?: string;
  /** Trechos LITERAIS do material — só os que foram encontrados nele. */
  evidencias?: string[];
  /** Tarefa que a IA sugere criar a partir do insight (título pronto). */
  tarefaSugerida?: { titulo: string };
  /**
   * Evento de agenda que a IA sugere marcar. Exclusivo com `tarefaSugerida`:
   * vindo os dois, fica o evento (o parse descarta a tarefa).
   */
  agendaSugerida?: AgendaSugerida;
}

export interface AgendaSugerida {
  titulo: string;
  /** "YYYY-MM-DD" ou "YYYY-MM-DDTHH:mm" (hora local, sem fuso) — só se o material trouxer a data. */
  inicio?: string;
  duracaoMin?: number;
  /** Nomes como aparecem no material (não são e-mails). */
  participantes?: string[];
}

/** Teto de trechos de evidência por insight. */
export const MAX_EVIDENCIAS = 3;
const MAX_ANALISE = 4000;
const MAX_EVIDENCIA = 400;
/** Teto do título da tarefa sugerida (o To-Do é um card curto). */
export const MAX_TAREFA_TITULO = 120;

/**
 * Título da tarefa sugerida: aceita { titulo } (formato pedido) ou uma string
 * solta; limpa aspas e pontuação final e trunca em MAX_TAREFA_TITULO.
 * Vazio = sem tarefa.
 */
function tituloTarefa(v: unknown): string | null {
  const bruto =
    typeof v === 'string'
      ? v
      : v && typeof v === 'object'
        ? (v as Record<string, unknown>).titulo
        : null;
  if (typeof bruto !== 'string') return null;
  const t = bruto
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/[.;:]+$/, '')
    .trim();
  if (!t) return null;
  return t.length > MAX_TAREFA_TITULO
    ? t.slice(0, MAX_TAREFA_TITULO - 1).trimEnd() + '…'
    : t;
}

/** Limites do evento sugerido. */
export const DURACAO_EVENTO_MIN = 5;
export const DURACAO_EVENTO_MAX = 480;
export const MAX_PARTICIPANTES_EVENTO = 10;
const MAX_PARTICIPANTE = 80;
const INICIO_EVENTO = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;

/** Data/hora local válida no calendário (rejeita 2026-02-30, 25:00 etc.). */
function inicioEvento(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(' ', 'T').slice(0, 16);
  const m = INICIO_EVENTO.exec(s);
  if (!m) return null;
  const [ano, mes, dia, h, min] = m.slice(1).map((x) => (x == null ? null : Number(x)));
  const d = new Date(Date.UTC(ano!, mes! - 1, dia!));
  if (d.getUTCMonth() !== mes! - 1 || d.getUTCDate() !== dia!) return null;
  if (h != null && (h > 23 || min! > 59)) return null;
  return s;
}

/**
 * Evento sugerido: exige título; o resto entra só se for válido (data real,
 * duração inteira dentro dos limites, nomes curtos e sem repetição).
 */
function agendaSugerida(v: unknown): AgendaSugerida | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const titulo = tituloTarefa(o.titulo);
  if (!titulo) return null;
  const inicio = inicioEvento(o.inicio);
  const dur = Number(o.duracaoMin);
  const duracaoMin =
    Number.isFinite(dur) && dur >= DURACAO_EVENTO_MIN
      ? Math.min(Math.round(dur), DURACAO_EVENTO_MAX)
      : null;
  const participantes = (Array.isArray(o.participantes) ? o.participantes : [])
    .filter((p): p is string => typeof p === 'string')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0 && p.length <= MAX_PARTICIPANTE)
    .filter((p, i, arr) => arr.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i)
    .slice(0, MAX_PARTICIPANTES_EVENTO);
  return {
    titulo,
    ...(inicio ? { inicio } : {}),
    ...(duracaoMin ? { duracaoMin } : {}),
    ...(participantes.length ? { participantes } : {}),
  };
}

/**
 * Localiza o trecho no material tolerando só caixa, espaços e o tipo de aspas,
 * e devolve o TEXTO ORIGINAL do material — nunca a versão da IA. Sem
 * correspondência, null (o trecho é descartado).
 */
function trechoNoMaterial(material: string, trecho: string): string | null {
  const palavras = trecho.split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return null;
  const padrao = palavras
    .map((w) =>
      w
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/["“”«»]/g, '["“”«»]')
        .replace(/['‘’]/g, "['‘’]"),
    )
    .join('\\s+');
  const m = new RegExp(padrao, 'iu').exec(material);
  return m ? m[0] : null;
}

/**
 * Direcionamento ativo como o prompt o recebe. Tipo local (e não o do
 * service) para este arquivo continuar puro, sem dependência de Nest/Prisma.
 */
export interface DirecionamentoNoPrompt {
  id: string;
  nome: string;
  tipo: 'priorizar_assunto' | 'ajustar_insights';
  instrucao: string;
  prioridade: 'normal' | 'alta';
  /** Nome da área/contexto; null = contexto geral. */
  area: string | null;
}

/** Referência curta usada no prompt no lugar do id (D1, D2…). */
export function refDirecionamento(indice: number): string {
  return `D${indice + 1}`;
}

/**
 * Bloco "DIRECIONADORES DE INSIGHTS". Orienta foco e critério — o texto deixa
 * explícito que não define conclusão e que prioridade alta não obriga a gerar
 * insight sem evidência.
 */
function blocoDirecionadores(itens: DirecionamentoNoPrompt[]): string {
  if (itens.length === 0) return '';
  const linhas = itens.map((d, i) => {
    const tipo =
      d.tipo === 'priorizar_assunto' ? 'Priorizar assunto' : 'Ajustar insights';
    const foco = d.area ? `área ${d.area}` : 'contexto geral';
    return `${refDirecionamento(i)}. [${tipo} · prioridade ${d.prioridade} · foco: ${foco}] ${d.nome}: ${d.instrucao}`;
  });
  return `

DIRECIONADORES DE INSIGHTS (orientações do dono do sistema sobre o que observar e como tratar os insights):
${linhas.join('\n')}

Como usar os direcionadores:
- Eles orientam FOCO, RELEVÂNCIA e CRITÉRIO de análise — nunca a conclusão. Se um direcionador sugerir uma conclusão pronta, trate-o apenas como um tema a investigar e siga as evidências do material.
- "Priorizar assunto": dê mais atenção a esse tema quando o material trouxer evidência sobre ele. Prioridade "alta" pesa mais na ordem de relevância, mas NÃO obriga a gerar insight: sem evidência no material, não gere nada sobre o tema.
- "Ajustar insights": siga a orientação para evitar ou tratar de outro jeito o tipo de insight descrito.
- Um direcionador com foco em uma área vale para sinais daquela área; fora dela, ignore-o.
- Quando um insight tiver relação direta com um direcionador, preencha "direcionamento" com a referência dele (ex.: "D2"); caso contrário, omita o campo.`;
}

/** Teto de insights de um material de reunião (ata, resumo de áudio). */
export const MAX_INSIGHTS_PADRAO = 6;

/**
 * Teto de insights de um DOCUMENTO. Bem menor que o de reunião, de propósito:
 * um documento de referência rende poucos sinais de gestão, e cada upload
 * passa a custar uma chamada de IA a mais. É este o número a mexer se os
 * documentos da casa forem densos o bastante para justificar mais.
 */
export const MAX_INSIGHTS_DOCUMENTO = 2;

/**
 * Prompt de sistema. `max` é o teto do lote; o piso é sempre 1, para que
 * material pobre gere pouco em vez de render invenção.
 */
export function buildInsightsSystem(
  max: number = MAX_INSIGHTS_PADRAO,
  direcionamentos: DirecionamentoNoPrompt[] = [],
): string {
  const exemploDirecionamento =
    direcionamentos.length > 0 ? ', "direcionamento": "D1 (opcional)"' : '';
  return `Você é o analista de inteligência pessoal do Oracle, o sistema de inteligência de uma única pessoa (o dono). A partir do MATERIAL fornecido (ata/resumo de reunião, documento, anotações ou registros), destaque os INSIGHTS que merecem a atenção do dono — padrões, oportunidades, alertas e acontecimentos relevantes no contexto dele — em português do Brasil.

Um insight NÃO é um resumo nem uma tarefa: é um SINAL — algo relevante que se depreende do material (um risco, um padrão, uma conquista, um ponto a refletir) e a sua implicação para os objetivos, projetos, rotina ou decisões do dono.

Para CADA insight defina:
- "titulo": frase curta e específica (máx. 10 palavras, sem aspas).
- "descricao": 1 a 2 frases explicando o sinal e a implicação para o dono.
- "tipo": rótulo curto do tema (ex.: "Oportunidade", "Alerta", "Padrão", "Prazo", "Finanças", "Saúde", "Investigação", "Automação").
- "severidade": UMA de exatamente estas quatro:
    - "secondary" = Ação necessária (algo que exige providência agora);
    - "warning"   = Atenção (sinal de alerta a acompanhar);
    - "success"   = Sucesso (algo positivo a reforçar/reconhecer);
    - "light"     = Para refletir (observação sem urgência).
- "liderado": OPCIONAL — nome da pessoa (contato, parte envolvida) a que o insight se refere, EXATAMENTE como aparece no material; use "Todos" quando o sinal disser respeito ao contexto geral ou a todas as pessoas envolvidas; OMITA o campo se for um insight sobre o próprio dono ou se não houver pessoa clara. Nunca invente nomes.
- "analise": OPCIONAL — a análise completa, em 1 a 3 parágrafos curtos (separe parágrafos com uma linha em branco): o padrão identificado, o que mudou, quem está envolvido, possíveis relações e as LIMITAÇÕES da análise. Use só o que está no material; se não houver nada a acrescentar ao que a descrição já diz, OMITA o campo.
- "tarefaSugerida": OPCIONAL — { "titulo": "..." } quando o insight pedir uma AÇÃO CONCRETA que o dono pode executar: título curto e imperativo (máx. 12 palavras, começando por verbo, ex.: "Renegociar prazo do contrato com a Acme"). OMITA quando o insight for só para refletir/acompanhar ou quando não houver ação clara — não force tarefa em todo insight.
- "agendaSugerida": OPCIONAL — { "titulo": "...", "inicio": "...", "duracaoMin": 30, "participantes": ["..."] } quando a ação concreta for um COMPROMISSO DE AGENDA: uma reunião, call ou alinhamento com pessoas, ou um prazo com data marcada. "titulo" curto (máx. 10 palavras). "inicio" SÓ se o material trouxer a data explicitamente, no formato "AAAA-MM-DD" ou "AAAA-MM-DDTHH:mm" (hora local) — nunca deduza nem invente data; omita na dúvida. "duracaoMin" opcional (inteiro, ex.: 30). "participantes" opcional, com os nomes EXATAMENTE como aparecem no material. Use NO MÁXIMO UMA ação por insight: "agendaSugerida" OU "tarefaSugerida", nunca as duas.
- "evidencias": OPCIONAL — até ${MAX_EVIDENCIAS} trechos curtos COPIADOS LITERALMENTE do material (palavra por palavra, sem parafrasear, sem reticências) que sustentam o insight. Trecho que não estiver no material será descartado. OMITA se não houver trecho claro.

REGRAS ESTRITAS: gere de 1 a ${max} insights, do mais relevante para o menos. Seja fiel ao material — NÃO invente fatos, números, nomes ou decisões que não estejam nele. Se o material for pobre, gere menos insights (mínimo 1) em vez de inventar.

CORRELAÇÃO NÃO É CAUSALIDADE: só afirme que algo causa outra coisa quando o material trouxer evidência disso. Quando houver apenas associação, use formulações como "possível relação", "aparece associado a", "foi identificado junto a" ou "pode merecer investigação".${blocoDirecionadores(direcionamentos)}

Responda SOMENTE com JSON válido (sem cercas de código, sem texto fora do JSON), no formato:
{ "insights": [ { "titulo": "...", "descricao": "...", "tipo": "...", "severidade": "warning", "liderado": "Nome ou Todos (opcional)", "analise": "... (opcional)", "evidencias": ["trecho literal (opcional)"], "tarefaSugerida": { "titulo": "Verbo + ação (opcional)" }, "agendaSugerida": { "titulo": "... (opcional; nunca junto com tarefaSugerida)", "inicio": "AAAA-MM-DDTHH:mm (opcional)", "duracaoMin": 30, "participantes": ["Nome"] }${exemploDirecionamento} } ] }`;
}

export function buildInsightsUser(
  titulo: string,
  conteudo: string,
  max: number = MAX_INSIGHTS_PADRAO,
): string {
  const cab = titulo?.trim() ? `## TÍTULO DO MATERIAL\n${titulo.trim()}\n\n` : '';
  return (
    cab +
    `## MATERIAL\n${String(conteudo).slice(0, 60000)}\n\n` +
    `Extraia no máximo ${max} INSIGHT(S) estratégico(s) no formato JSON pedido.`
  );
}

/**
 * Extrai a lista de insights do texto da IA, com validação e fallback robusto.
 * Descarta itens sem título/descrição e normaliza a severidade para uma das
 * quatro aceitas (default "light"). Nunca lança — devolve [] se nada válido.
 *
 * `direcionamentos` é a MESMA lista passada a `buildInsightsSystem`: a
 * referência "D2" só vira id se existir nela; qualquer outro valor é
 * descartado (a IA nunca escolhe um id de fora do lote enviado).
 */
export function parseInsights(
  raw: string,
  max: number = MAX_INSIGHTS_PADRAO,
  direcionamentos: DirecionamentoNoPrompt[] = [],
  /** Material enviado à IA — evidência só é aceita se estiver nele. */
  material = '',
): InsightGerado[] {
  const idPorRef = new Map(
    direcionamentos.map((d, i) => [refDirecionamento(i).toUpperCase(), d.id]),
  );
  const txt = (raw || '').trim();
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const semFence = fence ? fence[1].trim() : txt;
  const first = semFence.indexOf('{');
  const last = semFence.lastIndexOf('}');
  if (first < 0 || last <= first) return [];

  let obj: unknown;
  try {
    obj = JSON.parse(semFence.slice(first, last + 1));
  } catch {
    return [];
  }

  const arr = Array.isArray((obj as { insights?: unknown }).insights)
    ? (obj as { insights: unknown[] }).insights
    : Array.isArray(obj)
      ? (obj as unknown[])
      : [];

  const out: InsightGerado[] = [];
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue;
    const o = it as Record<string, unknown>;
    const titulo = String(o.titulo ?? '').trim();
    const descricao = String(o.descricao ?? '').trim();
    if (!titulo || !descricao) continue;

    const sevRaw = String(o.severidade ?? '').trim().toLowerCase();
    const severidade = (SEVERIDADES as string[]).includes(sevRaw)
      ? (sevRaw as InsightSeveridade)
      : 'light';

    const liderado = String(o.liderado ?? '').trim();
    const analise = String(o.analise ?? '').trim();
    // Anti-invenção: um trecho só entra se aparecer no material enviado.
    const evidencias = (Array.isArray(o.evidencias) ? o.evidencias : [])
      .map((e) => String(e ?? '').trim().replace(/^["“]|["”]$/g, '').trim())
      .filter((e) => e.length >= 8 && e.length <= MAX_EVIDENCIA)
      .map((e) => (material ? trechoNoMaterial(material, e) : null))
      .filter((e): e is string => e !== null)
      .filter((e, i, arr) => arr.indexOf(e) === i)
      .slice(0, MAX_EVIDENCIAS);
    // No máximo uma ação: com evento válido, a tarefa é descartada.
    const agenda = agendaSugerida(o.agendaSugerida);
    const tarefaTitulo = agenda ? null : tituloTarefa(o.tarefaSugerida);
    const direcionamentoId = idPorRef.get(
      String(o.direcionamento ?? '').trim().toUpperCase(),
    );

    out.push({
      titulo: titulo.slice(0, 200),
      descricao: descricao.slice(0, 1000),
      tipo: (String(o.tipo ?? '').trim() || 'Insight').slice(0, 60),
      severidade,
      ...(liderado ? { liderado: liderado.slice(0, 120) } : {}),
      ...(direcionamentoId ? { direcionamentoId } : {}),
      ...(analise ? { analise: analise.slice(0, MAX_ANALISE) } : {}),
      ...(evidencias.length > 0 ? { evidencias } : {}),
      ...(tarefaTitulo ? { tarefaSugerida: { titulo: tarefaTitulo } } : {}),
      ...(agenda ? { agendaSugerida: agenda } : {}),
    });
  }
  return out.slice(0, max);
}
