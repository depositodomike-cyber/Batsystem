// Catálogo central de metadados dos modelos de texto PAGOS que podem estar na
// fila do tenant. Fica por cima de `PROVIDER_CATALOG` (providers.ts), que
// continua sendo a lista do que pode ser cadastrado; aqui só entram os dados
// que o Alfred precisa para comparar custo e capacidade.
//
// Regras:
// - Preço só com fonte (URL oficial) e data da consulta. Sem isso: desconhecido.
// - Contexto/ferramentas/web: só o que está documentado; o resto é desconhecido.
// - `nivel` é classificação local do Oracle (ver tipos.ts).
//
// Os modelos gratuitos do OpenRouter NÃO moram aqui: são descobertos em
// runtime pela API deles (openrouter-descoberta.ts).

import {
  DESCONHECIDO,
  type MetaModelo,
  type PrecoLocal,
  type ProvedorLlm,
} from './tipos';
import { PROVIDER_CATALOG } from '../providers';

const FONTE_ANTHROPIC = 'https://platform.claude.com/docs/en/about-claude/pricing';
const FONTE_OPENAI = 'https://developers.openai.com/api/docs/pricing';

function preco(
  entradaPorMTok: number,
  saidaPorMTok: number,
  fonte: string,
  consultadoEm: string,
): PrecoLocal {
  return { entradaPorMTok, saidaPorMTok, moeda: 'USD', fonte, consultadoEm };
}

/**
 * Tabela oficial da Anthropic (preço padrão, sem batch), 2026-11-03. Cache
 * pela regra documentada na mesma página para estes modelos: leitura = 0,1×
 * a entrada; gravação com TTL de 5 minutos = 1,25× a entrada.
 */
const anthropic = (e: number, s: number): PrecoLocal => ({
  ...preco(e, s, FONTE_ANTHROPIC, '2026-11-03'),
  cacheLeituraPorMTok: e * 0.1,
  cacheEscritaPorMTok: e * 1.25,
});
/**
 * Tabela oficial da OpenAI (preço padrão, sem batch), consultada em 2026-11-22.
 * O preço de entrada em cache não foi conferido na fonte: fica ausente e a
 * estimativa cobra esses tokens pelo preço normal (estimativa conservadora).
 */
const openai = (e: number, s: number) => preco(e, s, FONTE_OPENAI, '2026-11-22');

const PAGOS: MetaModelo[] = [
  {
    provider: 'anthropic',
    model: 'claude-opus-5',
    nome: 'Claude Opus 5',
    nivel: 4,
    contextoTokens: 1_000_000,
    ferramentas: true,
    web: true,
    preco: anthropic(5, 25),
    gratuito: 'nao',
  },
  {
    provider: 'anthropic',
    model: 'claude-opus-4-8',
    nome: 'Claude Opus 4.8',
    nivel: 4,
    contextoTokens: 1_000_000,
    ferramentas: true,
    web: true,
    preco: anthropic(5, 25),
    gratuito: 'nao',
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-5',
    nome: 'Claude Sonnet 5',
    nivel: 3,
    contextoTokens: 1_000_000,
    ferramentas: true,
    web: true,
    preco: anthropic(2, 10),
    gratuito: 'nao',
  },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-4-6',
    nome: 'Claude Sonnet 4.6',
    nivel: 3,
    contextoTokens: 1_000_000,
    ferramentas: true,
    web: true,
    preco: anthropic(3, 15),
    gratuito: 'nao',
  },
  {
    provider: 'anthropic',
    model: 'claude-haiku-4-5',
    nome: 'Claude Haiku 4.5',
    nivel: 2,
    contextoTokens: 200_000,
    ferramentas: true,
    web: true,
    preco: anthropic(1, 5),
    gratuito: 'nao',
  },
  {
    provider: 'openai',
    model: 'gpt-4.1',
    nome: 'GPT-4.1',
    nivel: 3,
    contextoTokens: DESCONHECIDO,
    ferramentas: true,
    web: DESCONHECIDO,
    preco: openai(2, 8),
    gratuito: 'nao',
  },
  {
    provider: 'openai',
    model: 'gpt-4o',
    nome: 'GPT-4o',
    nivel: 3,
    contextoTokens: DESCONHECIDO,
    ferramentas: true,
    web: DESCONHECIDO,
    preco: openai(2.5, 10),
    gratuito: 'nao',
  },
  {
    provider: 'openai',
    model: 'gpt-4o-mini',
    nome: 'GPT-4o mini',
    nivel: 2,
    contextoTokens: DESCONHECIDO,
    ferramentas: true,
    web: DESCONHECIDO,
    preco: openai(0.15, 0.6),
    gratuito: 'nao',
  },
];

/**
 * Metadados de um modelo pago. Um modelo fora da tabela (ex.: cadastrado antes
 * de uma atualização do catálogo) volta com TUDO desconhecido — nunca chutado.
 */
export function metaDoModelo(provider: ProvedorLlm, model: string): MetaModelo {
  const achado = PAGOS.find((m) => m.provider === provider && m.model === model);
  if (achado) return achado;
  const nome =
    PROVIDER_CATALOG.find((p) => p.id === provider)?.models.find((m) => m.id === model)
      ?.name ?? model;
  return {
    provider,
    model,
    nome,
    nivel: DESCONHECIDO,
    contextoTokens: DESCONHECIDO,
    ferramentas: DESCONHECIDO,
    web: DESCONHECIDO,
    preco: DESCONHECIDO,
    // Fora do OpenRouter `:free` verificado, nada é tratado como gratuito.
    gratuito: provider === 'openrouter' ? DESCONHECIDO : 'nao',
  };
}

/** Só para inspeção/testes: a tabela inteira de modelos pagos. */
export function catalogoPagos(): readonly MetaModelo[] {
  return PAGOS;
}

/** Parte da entrada que veio do cache do provedor (subconjunto de `entrada`). */
export interface DetalheCache {
  cacheLeitura?: number;
  cacheEscrita?: number;
}

/**
 * Custo estimado em USD; desconhecido quando não há preço local. `entrada` é o
 * total; os tokens de cache dentro dele são cobrados pelo preço de cache do
 * modelo quando ele existe, senão pelo preço normal de entrada.
 */
export function custoEstimado(
  meta: Pick<MetaModelo, 'preco' | 'gratuito'>,
  entrada: number,
  saida: number,
  cache?: DetalheCache,
): number | typeof DESCONHECIDO {
  if (meta.gratuito === 'verificado') return 0;
  if (meta.preco === DESCONHECIDO) return DESCONHECIDO;
  const p = meta.preco;
  const lido = Math.max(0, cache?.cacheLeitura ?? 0);
  const gravado = Math.max(0, cache?.cacheEscrita ?? 0);
  const normal = Math.max(0, entrada - lido - gravado);
  return (
    (normal * p.entradaPorMTok +
      lido * (p.cacheLeituraPorMTok ?? p.entradaPorMTok) +
      gravado * (p.cacheEscritaPorMTok ?? p.entradaPorMTok) +
      saida * p.saidaPorMTok) /
    1_000_000
  );
}

/** true quando o modelo tem preço de leitura de cache documentado. */
export function temPrecoCache(meta: Pick<MetaModelo, 'preco'>): boolean {
  return meta.preco !== DESCONHECIDO && meta.preco.cacheLeituraPorMTok != null;
}
