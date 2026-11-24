// Avaliador do Alfred: dado o que a tarefa pede (AnaliseTarefa) e os modelos
// disponíveis, decide quem entra na lista e em que ordem. Funções puras.

import { custoEstimado } from './catalogo-modelos';
import {
  DESCONHECIDO,
  type AnaliseTarefa,
  type CandidatoAvaliado,
  type MetaModelo,
} from './tipos';

/** Quantos gratuitos entram no failover do Alfred Free. */
export const MAX_GRATUITOS = 4;

interface Ordenavel<T> {
  item: T;
  meta: MetaModelo;
  /** Posição original (fila do tenant), para desempate estável. */
  posicao: number;
}

export interface ResultadoAvaliacao<T> {
  incluidos: T[];
  avaliados: CandidatoAvaliado[];
}

/** Por que um modelo NÃO serve para a tarefa (ou null se serve). */
export function inadequacao(a: AnaliseTarefa, m: MetaModelo): string | null {
  if (m.nivel !== DESCONHECIDO && m.nivel < a.complexidade) {
    return `capacidade ${m.nivel} < exigida ${a.complexidade}`;
  }
  if (a.precisaFerramentas && m.ferramentas === false) return 'não aceita ferramentas';
  if (a.precisaWeb && m.web === false) return 'não faz busca na web';
  if (
    m.contextoTokens !== DESCONHECIDO &&
    m.contextoTokens < a.entradaEstimada + a.saidaEstimada
  ) {
    return `contexto ${m.contextoTokens} insuficiente`;
  }
  return null;
}

/** Quantas propriedades relevantes ficaram desconhecidas (penaliza na ordem). */
function incertezas(a: AnaliseTarefa, m: MetaModelo): number {
  let n = 0;
  if (m.nivel === DESCONHECIDO) n++;
  if (a.precisaFerramentas && m.ferramentas === DESCONHECIDO) n++;
  if (a.precisaWeb && m.web === DESCONHECIDO) n++;
  if (m.contextoTokens === DESCONHECIDO) n++;
  return n;
}

/**
 * Alfred (pago): o mais barato que ainda é adequado.
 * Ordem: custo conhecido (crescente) → custo desconhecido (na ordem da fila).
 * Dentro do mesmo custo, menos incertezas primeiro, depois a fila.
 * Gratuitos nunca entram aqui (o Alfred pago não mistura os dois mundos).
 */
export function ordenarPagos<T>(
  a: AnaliseTarefa,
  itens: Ordenavel<T>[],
): ResultadoAvaliacao<T> {
  const avaliados: CandidatoAvaliado[] = [];
  const ok: (Ordenavel<T> & { custo: number | typeof DESCONHECIDO; inc: number })[] = [];
  for (const o of itens) {
    const custo = custoEstimado(o.meta, a.entradaEstimada, a.saidaEstimada);
    const base = { provider: o.meta.provider, model: o.meta.model, custoEstimadoUsd: custo };
    if (o.meta.gratuito === 'verificado' || o.meta.provider === 'openrouter') {
      avaliados.push({ ...base, incluido: false, motivo: 'modelo gratuito fica só no Alfred Free' });
      continue;
    }
    const motivo = inadequacao(a, o.meta);
    if (motivo) {
      avaliados.push({ ...base, incluido: false, motivo });
      continue;
    }
    ok.push({ ...o, custo, inc: incertezas(a, o.meta) });
  }
  ok.sort((x, y) => {
    const xc = x.custo === DESCONHECIDO ? Infinity : x.custo;
    const yc = y.custo === DESCONHECIDO ? Infinity : y.custo;
    if (xc !== yc) return xc - yc;
    if (x.inc !== y.inc) return x.inc - y.inc;
    return x.posicao - y.posicao;
  });
  for (const o of ok) {
    avaliados.push({
      provider: o.meta.provider,
      model: o.meta.model,
      incluido: true,
      custoEstimadoUsd: o.custo,
    });
  }
  return { incluidos: ok.map((o) => o.item), avaliados };
}

/**
 * Alfred Free: só gratuitos VERIFICADOS. Todos custam zero, então a ordem é
 * por menos incertezas, depois maior contexto, depois id (determinístico).
 * Corta em MAX_GRATUITOS para o failover não virar uma varredura.
 */
export function ordenarGratuitos(
  a: AnaliseTarefa,
  modelos: MetaModelo[],
): ResultadoAvaliacao<MetaModelo> {
  const avaliados: CandidatoAvaliado[] = [];
  const ok: MetaModelo[] = [];
  for (const m of modelos) {
    const base = { provider: m.provider, model: m.model, custoEstimadoUsd: 0 };
    if (m.gratuito !== 'verificado' || m.provider !== 'openrouter' || !m.model.endsWith(':free')) {
      avaliados.push({ ...base, incluido: false, motivo: 'não é gratuito verificado' });
      continue;
    }
    // Para gratuito, ferramenta desconhecida NÃO serve: o modelo precisa
    // declarar suporte (senão o turno do orquestrador quebra).
    if (a.precisaFerramentas && m.ferramentas !== true) {
      avaliados.push({ ...base, incluido: false, motivo: 'não declara suporte a ferramentas' });
      continue;
    }
    const motivo = inadequacao(a, { ...m, nivel: DESCONHECIDO });
    if (motivo) {
      avaliados.push({ ...base, incluido: false, motivo });
      continue;
    }
    ok.push(m);
  }
  ok.sort((x, y) => {
    const ix = incertezas(a, x);
    const iy = incertezas(a, y);
    if (ix !== iy) return ix - iy;
    const cx = x.contextoTokens === DESCONHECIDO ? 0 : x.contextoTokens;
    const cy = y.contextoTokens === DESCONHECIDO ? 0 : y.contextoTokens;
    if (cx !== cy) return cy - cx;
    return x.model.localeCompare(y.model);
  });
  const escolhidos = ok.slice(0, MAX_GRATUITOS);
  for (const m of ok) {
    const entrou = escolhidos.includes(m);
    avaliados.push({
      provider: m.provider,
      model: m.model,
      incluido: entrou,
      ...(entrou ? {} : { motivo: `fora dos ${MAX_GRATUITOS} primeiros` }),
      custoEstimadoUsd: 0,
    });
  }
  return { incluidos: escolhidos, avaliados };
}
