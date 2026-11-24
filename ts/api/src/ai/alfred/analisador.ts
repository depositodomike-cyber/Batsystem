// Task Analyzer do Alfred: classifica a chamada SEM usar LLM. Regras fixas e
// determinísticas — a mesma entrada sempre dá a mesma análise, e o custo é
// só olhar strings.

import type { AnaliseTarefa, NivelCapacidade } from './tipos';

export interface EntradaAnalise {
  /** Rótulo da origem da chamada (`chat`, `briefing`, `orquestrador`, …). */
  fonte: string;
  /** System prompt FINAL (com diretrizes, se houver). */
  system: string;
  /** Textos que vão ao modelo além do system (pergunta, histórico, resultados). */
  textos: string[];
  maxTokens: number;
  /** As diretrizes/preferências do tenant entraram no system prompt. */
  diretrizesAplicadas: boolean;
  /** Ferramentas oferecidas ao modelo neste turno. */
  ferramentas: string[];
  /** Ferramentas cujos RESULTADOS já estão no histórico enviado. */
  resultadosDeFerramentas: string[];
  precisaWeb: boolean;
  /**
   * Tokens (estimados) das DEFINIÇÕES de ferramentas que vão no request. Elas
   * ocupam a janela como qualquer texto; sem isto, a checagem de janela do
   * Alfred subestimava o contexto de quem usa ferramentas.
   */
  tokensFerramentas?: number;
}

/** Origens triviais: respostas de uma palavra ou um título. */
const NIVEL_1 = new Set(['orquestrador-rota', 'categorias:atribuicao', 'titulo', 'prompt-rota']);
/** Passos internos curtos e geradores de texto simples. */
const NIVEL_2 = new Set([
  'orquestrador-plano',
  'categorias:vocabulario',
  'melhorar',
  'carrossel',
  'video-roteiro',
]);
/** Produção de conteúdo longo, análise de material e decisões de segurança. */
const NIVEL_3 = new Set([
  'briefing',
  'insights',
  'ata',
  'transcricao',
  'audio',
  'documento',
  'analise',
  'apresentacao',
  'planilha',
  'dashboard',
  'artigo',
  'revisor-acao',
  'revisor-plano',
  'agente',
]);
/** Conversas: o nível depende do pedido. */
const CONVERSA = new Set(['chat', 'prompt', 'orquestrador', 'completar', 'web', 'ferramentas']);

/**
 * Origens cujo conteúdo é, por definição, material privado do usuário
 * (e-mails, agenda, arquivos, transcrições, notas do vault).
 */
const FONTES_SENSIVEIS = new Set([
  'briefing',
  'insights',
  'ata',
  'transcricao',
  'audio',
  'documento',
  'analise',
  'apresentacao',
  'planilha',
  'dashboard',
  'categorias:vocabulario',
  'categorias:atribuicao',
]);

/**
 * Ferramentas cujo resultado NÃO traz dado privado: conteúdo público da web e
 * o catálogo de agentes. Qualquer outro resultado no histórico (memória,
 * e-mail, agenda, Drive, desktop, regras…) torna a chamada sensível.
 */
const FERRAMENTAS_PUBLICAS = new Set(['buscar_web', 'abrir_pagina', 'listar_agentes']);

/** Blocos que os prompts do Oracle usam para injetar contexto privado. */
const MARCADORES_PRIVADOS: { re: RegExp; motivo: string }[] = [
  { re: /## MEMÓRIA \(suas notas\)/, motivo: 'notas da Memória' },
  { re: /## REFERÊNCIAS/, motivo: 'referências (notas/to-dos)' },
  { re: /## ANEXO/, motivo: 'anexo' },
  { re: /## CONTEXTO PESSOAL/, motivo: 'Perfil Pessoal' },
  { re: /## CONTEXTO\n/, motivo: 'contexto de outro agente' },
  // A lista de títulos só é privada quando traz títulos (não o aviso de vazio).
  { re: /## TÍTULOS DA MEMÓRIA \(VAULT\)\n(?!\(Nenhuma nota)/, motivo: 'títulos das notas' },
];

/** Dados pessoais reconhecíveis por formato. */
const PADROES_PESSOAIS: { re: RegExp; motivo: string }[] = [
  { re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, motivo: 'CPF' },
  { re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/, motivo: 'CNPJ' },
  { re: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/, motivo: 'e-mail' },
  { re: /(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]\d{4}\b/, motivo: 'telefone' },
  { re: /\b(?:\d{4}[ -]){3}\d{4}\b/, motivo: 'número de cartão' },
  { re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}\b/, motivo: 'IBAN' },
];

/** Palavras que indicam pedido mais exigente numa conversa. */
const EXIGENTE =
  /\b(c[óo]digo|programa[çc][ãa]o|arquitetura|estrat[ée]gi|jur[íi]dic|contrato|financeir|planilha|anális|analis[ae]|compar[ae]|plano de|passo a passo|detalhad)/i;

const clamp = (n: number): NivelCapacidade =>
  Math.min(4, Math.max(1, Math.round(n))) as NivelCapacidade;

const CONHECIDAS = [NIVEL_1, NIVEL_2, NIVEL_3, CONVERSA, FONTES_SENSIVEIS];

/**
 * Rótulo normalizado: o exato quando há regra para ele; senão a família antes
 * do primeiro "-" (`apresentacao-plano` → `apresentacao`).
 */
export function familiaDaFonte(fonte: string): string {
  if (CONHECIDAS.some((s) => s.has(fonte))) return fonte;
  return fonte.split('-')[0];
}

export function analisarTarefa(entrada: EntradaAnalise): AnaliseTarefa {
  const e = { ...entrada, fonte: familiaDaFonte(entrada.fonte) };
  const corpo = e.textos.join('\n');
  const tudo = `${e.system}\n${corpo}`;
  const entradaEstimada = Math.ceil(tudo.length / 4) + Math.max(0, e.tokensFerramentas ?? 0);
  const motivosComplexidade: string[] = [];

  // ---- complexidade ----
  let nivel: number;
  if (NIVEL_1.has(e.fonte) || (e.maxTokens <= 64 && !e.diretrizesAplicadas)) {
    nivel = 1;
    motivosComplexidade.push('passo interno curto');
  } else if (NIVEL_2.has(e.fonte)) {
    nivel = 2;
    motivosComplexidade.push(`origem "${e.fonte}"`);
  } else if (NIVEL_3.has(e.fonte)) {
    nivel = 3;
    motivosComplexidade.push(`origem "${e.fonte}"`);
  } else if (CONVERSA.has(e.fonte)) {
    nivel = 2;
    motivosComplexidade.push('conversa');
    if (e.ferramentas.length > 0) {
      nivel = 3;
      motivosComplexidade.push('usa ferramentas');
    }
    if (EXIGENTE.test(corpo)) {
      nivel = Math.max(nivel, 3);
      motivosComplexidade.push('pedido exigente');
    }
  } else {
    nivel = 2;
    motivosComplexidade.push('origem sem regra própria');
  }
  if (nivel >= 3 && entradaEstimada > 60_000) {
    nivel += 1;
    motivosComplexidade.push('contexto muito longo');
  }

  // ---- sensibilidade ----
  const motivosSensivel: string[] = [];
  if (e.diretrizesAplicadas) motivosSensivel.push('diretrizes/preferências do tenant');
  if (FONTES_SENSIVEIS.has(e.fonte)) motivosSensivel.push(`origem "${e.fonte}" usa material privado`);
  for (const m of MARCADORES_PRIVADOS) if (m.re.test(tudo)) motivosSensivel.push(m.motivo);
  const privadas = [...new Set(e.resultadosDeFerramentas)].filter(
    (n) => !FERRAMENTAS_PUBLICAS.has(n),
  );
  if (privadas.length) motivosSensivel.push(`resultado de ${privadas.join(', ')}`);
  for (const p of PADROES_PESSOAIS) if (p.re.test(corpo)) motivosSensivel.push(p.motivo);

  const saidaEstimada =
    nivel === 1 ? Math.min(e.maxTokens, 64) : Math.min(e.maxTokens, 1500);

  return {
    fonte: entrada.fonte,
    complexidade: clamp(nivel),
    precisaFerramentas: e.ferramentas.length > 0,
    precisaWeb: e.precisaWeb,
    entradaEstimada,
    saidaEstimada,
    sensivel: motivosSensivel.length > 0,
    motivosSensivel,
    motivosComplexidade,
  };
}
