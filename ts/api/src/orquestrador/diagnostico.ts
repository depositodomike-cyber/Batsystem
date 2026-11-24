// Diagnóstico de desperdício de uma execução: sinais objetivos, calculados do
// estado do loop, que apontam onde a arquitetura gasta mais do que precisa.
// Não muda o comportamento da execução — vai para a auditoria
// (`execucao.concluida`) e para o endpoint de custos, para orientar ajustes.
//
// Só entram sinais que dá para medir sem chute. Cache "baixo" só é apontado
// quando o provedor INFORMOU os tokens de cache (ausente = não informado).
import { createHash } from 'node:crypto';
import type { LlmUsage } from '@/ai/providers';
import type { MensagemComFerramentas } from '@/ai/tool-use';

export type TipoSinal =
  | 'contexto_grande'
  | 'chamadas_repetidas'
  | 'resultados_truncados'
  | 'cache_pouco_aproveitado'
  | 'limite_atingido';

export interface SinalDesperdicio {
  tipo: TipoSinal;
  detalhe: string;
}

/** Contexto (estimado) a partir do qual o histórico do loop é "grande". */
export const LIMIAR_CONTEXTO_GRANDE = 60_000;
/** Entrada mínima para valer a pena olhar a taxa de cache. */
const ENTRADA_MIN_CACHE = 20_000;
const TAXA_CACHE_BAIXA = 0.2;
const MARCA_TRUNCADO = '[Resultado cortado por tamanho.]';

/** Estimativa grosseira de tokens (caracteres / 4), a mesma do analisador do Alfred. */
export function tokensEstimados(mensagens: MensagemComFerramentas[]): number {
  let chars = 0;
  for (const m of mensagens) {
    for (const b of m.blocos) {
      if (b.tipo === 'texto') chars += b.texto.length;
      else if (b.tipo === 'resultado') chars += b.conteudo.length;
      else chars += b.nome.length + JSON.stringify(b.entrada).length;
    }
  }
  return Math.ceil(chars / 4);
}

/** Identidade de uma chamada: ferramenta + entrada com as chaves ordenadas. */
export function assinaturaChamada(nome: string, entrada: Record<string, unknown>): string {
  return `${nome}:${createHash('sha256').update(jsonEstavel(entrada)).digest('hex').slice(0, 16)}`;
}

/** JSON com as chaves em ordem: a mesma entrada dá sempre a mesma string. */
export function jsonEstavel(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonEstavel).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonEstavel((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export function diagnosticarExecucao(e: {
  mensagens: MensagemComFerramentas[];
  usage: LlmUsage;
  turnos: number;
  limiteAtingido?: string;
}): SinalDesperdicio[] {
  const sinais: SinalDesperdicio[] = [];

  const estimado = tokensEstimados(e.mensagens);
  if (estimado > LIMIAR_CONTEXTO_GRANDE) {
    sinais.push({
      tipo: 'contexto_grande',
      detalhe: `Histórico do loop com ~${estimado} tokens estimados (limiar ${LIMIAR_CONTEXTO_GRANDE}).`,
    });
  }

  const vistas = new Map<string, number>();
  let truncados = 0;
  for (const m of e.mensagens) {
    for (const b of m.blocos) {
      if (b.tipo === 'chamada') {
        const a = assinaturaChamada(b.nome, b.entrada);
        vistas.set(a, (vistas.get(a) ?? 0) + 1);
      } else if (b.tipo === 'resultado' && b.conteudo.includes(MARCA_TRUNCADO)) {
        truncados++;
      }
    }
  }
  const repetidas = [...vistas.entries()].filter(([, n]) => n > 1);
  if (repetidas.length) {
    sinais.push({
      tipo: 'chamadas_repetidas',
      detalhe: `${repetidas.reduce((s, [, n]) => s + n - 1, 0)} chamada(s) idêntica(s) repetida(s): ${repetidas
        .map(([a, n]) => `${a.split(':')[0]}×${n}`)
        .join(', ')}.`,
    });
  }
  if (truncados) {
    sinais.push({
      tipo: 'resultados_truncados',
      detalhe: `${truncados} resultado(s) de ferramenta cortado(s) por tamanho.`,
    });
  }

  if (
    e.turnos >= 2 &&
    e.usage.cacheLeitura != null &&
    e.usage.entrada >= ENTRADA_MIN_CACHE &&
    e.usage.cacheLeitura / e.usage.entrada < TAXA_CACHE_BAIXA
  ) {
    sinais.push({
      tipo: 'cache_pouco_aproveitado',
      detalhe: `Só ${Math.round((100 * e.usage.cacheLeitura) / e.usage.entrada)}% da entrada veio do cache em ${e.turnos} turnos.`,
    });
  }

  if (e.limiteAtingido) {
    sinais.push({ tipo: 'limite_atingido', detalhe: `Limite de ${e.limiteAtingido} atingido.` });
  }
  return sinais;
}
