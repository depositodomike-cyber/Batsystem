// Compactação RECUPERÁVEL do histórico do loop do executor.
//
// Numa execução longa, cada turno reenvia todos os resultados de ferramenta
// anteriores (até 20k caracteres cada). Quando o histórico passa de um limiar,
// os resultados ANTIGOS viram uma prévia com a referência da etapa, e o
// original vai para o estado da execução (banco, fora do prompt). A ferramenta
// interna `reler_resultado` devolve o original quando o modelo precisar.
//
// O que NÃO muda: o pedido do usuário e o histórico da conversa (objetivo), o
// texto do modelo entre os turnos (decisões, hipóteses), as chamadas feitas
// (o que foi buscado), as fontes (guardadas à parte no estado) e os resultados
// dos turnos mais recentes. Nada é descartado: tudo continua recuperável, e a
// auditoria das etapas não é tocada.
//
// Determinístico, sem chamada de IA. Acontece em bloco e raramente — só quando
// o limiar é ultrapassado de novo — para não invalidar o prompt cache a cada
// turno.
import type { BlocoConversa, DefinicaoFerramenta, MensagemComFerramentas } from '@/ai/tool-use';
import { tokensEstimados } from './diagnostico';

/**
 * Limiar SEM cache do provedor: cada turno paga o histórico inteiro pelo preço
 * normal, então enxugar cedo compensa.
 */
export const LIMIAR_COMPACTACAO = 60_000;
/**
 * Limiar COM cache ativo (o provedor está devolvendo leitura de cache): o
 * histórico antigo sai a ~0,1× e compactar invalida o cache — medido no
 * benchmark, compactar a 60k custava MAIS. Aqui a compactação fica para quando
 * o tamanho pesa por si (janela de contexto e latência).
 */
export const LIMIAR_COMPACTACAO_COM_CACHE = 100_000;

/** Limiar efetivo: com cache funcionando, compacta mais tarde. */
export function limiarCompactacao(cacheLido: number | undefined, explicito?: number): number {
  if (explicito != null) return explicito;
  return (cacheLido ?? 0) > 0 ? LIMIAR_COMPACTACAO_COM_CACHE : LIMIAR_COMPACTACAO;
}
/** Mensagens de resultados mais recentes que ficam sempre inteiras. */
const RESULTADOS_RECENTES = 2;
/** Resultados menores que isto não valem a compactação. */
const MIN_CHARS_COMPACTAR = 2500;
const PREVIA_CHARS = 1500;
export const MARCA_COMPACTADO = '[Resultado compactado';
export const NOME_RELER = 'reler_resultado';

export const DEFINICAO_RELER: DefinicaoFerramenta = {
  nome: NOME_RELER,
  descricao:
    'Devolve o conteúdo COMPLETO de um resultado de ferramenta desta execução que aparece compactado no histórico. ' +
    'Use a referência de etapa indicada na prévia (ex.: "t2.1").',
  parametros: {
    type: 'object',
    properties: { etapa: { type: 'string', description: 'Referência da etapa (ex.: t2.1).' } },
    required: ['etapa'],
    additionalProperties: false,
  },
};

export interface EstadoCompactavel {
  mensagens: MensagemComFerramentas[];
  /** Originais dos resultados compactados, por referência de etapa. */
  resultadosCompletos?: Record<string, string>;
  /** Etapa de cada chamada (id da chamada → chave da etapa). */
  etapaPorChamada?: Record<string, string>;
}

const EMBRULHO = /^<resultado ferramenta="([^"]*)">\n([\s\S]*)\n<\/resultado>$/;

/**
 * Compacta os resultados antigos se o histórico passou do limiar. Altera o
 * estado (mensagens e originais) e devolve quantos resultados foram compactados.
 */
export function compactarResultados(e: EstadoCompactavel, limiar = LIMIAR_COMPACTACAO): number {
  if (tokensEstimados(e.mensagens) <= limiar) return 0;

  const comResultado = e.mensagens
    .map((m, i) => (m.papel === 'user' && m.blocos.some((b) => b.tipo === 'resultado') ? i : -1))
    .filter((i) => i >= 0);
  const protegidas = new Set(comResultado.slice(-RESULTADOS_RECENTES));

  let compactados = 0;
  for (const i of comResultado) {
    if (protegidas.has(i)) continue;
    const m = e.mensagens[i];
    const blocos = m.blocos.map((b): BlocoConversa => {
      if (b.tipo !== 'resultado' || b.erro) return b;
      if (b.conteudo.length < MIN_CHARS_COMPACTAR || b.conteudo.includes(MARCA_COMPACTADO)) return b;
      const ref = e.etapaPorChamada?.[b.idChamada] ?? b.idChamada;
      const casado = EMBRULHO.exec(b.conteudo);
      const nome = casado?.[1] ?? 'ferramenta';
      const interno = casado?.[2] ?? b.conteudo;
      (e.resultadosCompletos ??= {})[ref] = b.conteudo;
      compactados++;
      const previa =
        `${MARCA_COMPACTADO} — etapa ${ref}, ${interno.length} caracteres. ` +
        `O conteúdo completo continua disponível: chame ${NOME_RELER} com {"etapa":"${ref}"}.]\n` +
        `${interno.slice(0, PREVIA_CHARS).trimEnd()}…`;
      const seguro = previa.replace(/<\/resultado>/gi, '</ resultado>');
      return { ...b, conteudo: `<resultado ferramenta="${nome}">\n${seguro}\n</resultado>` };
    });
    e.mensagens[i] = { ...m, blocos };
  }
  return compactados;
}

/** Original de um resultado compactado (por etapa ou id da chamada). */
export function relerResultado(e: EstadoCompactavel, ref: string): string | undefined {
  const chave = ref.trim();
  return e.resultadosCompletos?.[chave];
}
