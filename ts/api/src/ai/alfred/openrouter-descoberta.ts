// Descoberta dos modelos GRATUITOS do OpenRouter para o Alfred Free.
//
// O catálogo vem da API pública deles (GET /api/v1/models) e fica em cache
// por 6 horas. Um modelo só é "gratuito verificado" quando:
//   1. o id termina em `:free`, E
//   2. todos os preços numéricos que a API informa (prompt, completion,
//      request, image, …) são exatamente zero.
// Qualquer dúvida (campo ausente, valor não numérico, preço > 0) = fora.
//
// Este módulo é a fonte da verdade usada pela TRAVA do provedor OpenRouter
// (providers.ts): nenhum modelo que não esteja aqui é chamado por lá.

import { DESCONHECIDO, type MetaModelo } from './tipos';

export const URL_MODELOS_OPENROUTER = 'https://openrouter.ai/api/v1/models';
const TTL_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

interface ModeloApi {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  pricing?: unknown;
  supported_parameters?: unknown;
}

/** true só quando há preços e TODOS são numericamente zero. */
function precosZerados(pricing: unknown): boolean {
  if (!pricing || typeof pricing !== 'object') return false;
  const valores = Object.values(pricing as Record<string, unknown>);
  if (valores.length === 0) return false;
  // Precisa ter pelo menos prompt e completion declarados.
  const p = pricing as Record<string, unknown>;
  if (p.prompt === undefined || p.completion === undefined) return false;
  return valores.every((v) => {
    if (v === null || v === undefined) return true; // campo não se aplica
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) && n === 0;
  });
}

/**
 * Interpreta a resposta de /api/v1/models e devolve só os gratuitos
 * verificados, como `MetaModelo`. Função pura (testável sem rede).
 */
export function interpretarCatalogoOpenRouter(
  json: unknown,
  consultadoEm: string,
): MetaModelo[] {
  const lista = (json as { data?: unknown })?.data;
  if (!Array.isArray(lista)) return [];
  const out: MetaModelo[] = [];
  for (const bruto of lista as ModeloApi[]) {
    const id = typeof bruto.id === 'string' ? bruto.id : '';
    if (!id.endsWith(':free')) continue;
    if (!precosZerados(bruto.pricing)) continue;
    const params = Array.isArray(bruto.supported_parameters)
      ? (bruto.supported_parameters as unknown[])
      : null;
    out.push({
      provider: 'openrouter',
      model: id,
      nome: typeof bruto.name === 'string' && bruto.name.trim() ? bruto.name.trim() : id,
      // A API não informa capacidade comparável: fica desconhecido.
      nivel: DESCONHECIDO,
      contextoTokens:
        typeof bruto.context_length === 'number' && bruto.context_length > 0
          ? bruto.context_length
          : DESCONHECIDO,
      ferramentas: params ? params.includes('tools') : DESCONHECIDO,
      // Busca na web no OpenRouter (`:online`) é paga: nunca no Alfred Free.
      web: false,
      preco: {
        entradaPorMTok: 0,
        saidaPorMTok: 0,
        moeda: 'USD',
        fonte: URL_MODELOS_OPENROUTER,
        consultadoEm,
      },
      gratuito: 'verificado',
    });
  }
  return out;
}

type Buscar = (url: string, init: RequestInit) => Promise<Response>;

export class DescobertaOpenRouter {
  private cache: { em: number; modelos: MetaModelo[] } | null = null;
  private emAndamento: Promise<MetaModelo[]> | null = null;

  constructor(
    private readonly buscar: Buscar = (url, init) => fetch(url, init),
    private readonly agora: () => number = () => Date.now(),
  ) {}

  /** Gratuitos verificados (do cache quando ainda vale). Nunca lança. */
  async gratuitos(apiKey?: string): Promise<MetaModelo[]> {
    if (this.cache && this.agora() - this.cache.em < TTL_MS) {
      return this.cache.modelos;
    }
    this.emAndamento ??= this.carregar(apiKey).finally(() => {
      this.emAndamento = null;
    });
    return this.emAndamento;
  }

  /**
   * A trava do provedor: o modelo está na última lista verificada? Sem lista
   * carregada a resposta é `false` — o padrão é negar.
   */
  ehGratuitoVerificado(model: string): boolean {
    if (!model.endsWith(':free') || !this.cache) return false;
    return this.cache.modelos.some((m) => m.model === model);
  }

  /** Só para testes. */
  definirCache(modelos: MetaModelo[]): void {
    this.cache = { em: this.agora(), modelos };
  }

  limparCache(): void {
    this.cache = null;
  }

  private async carregar(apiKey?: string): Promise<MetaModelo[]> {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
    try {
      const res = await this.buscar(URL_MODELOS_OPENROUTER, {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        signal: controle.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const consultadoEm = new Date(this.agora()).toISOString().slice(0, 10);
      const modelos = interpretarCatalogoOpenRouter(await res.json(), consultadoEm);
      this.cache = { em: this.agora(), modelos };
      return modelos;
    } catch {
      // Sem catálogo novo: mantém o anterior (ainda verificado) se houver.
      return this.cache?.modelos ?? [];
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Instância única do processo: a trava do provedor e o Alfred leem a mesma. */
export const descobertaOpenRouter = new DescobertaOpenRouter();
