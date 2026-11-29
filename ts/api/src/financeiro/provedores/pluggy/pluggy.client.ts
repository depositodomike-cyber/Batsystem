// Cliente HTTP da Pluggy (fetch nativo). Cuida de: API key (2 h, reaproveitada
// — POST /auth tem limite), timeout, 429 com Retry-After, novas tentativas em
// falha de rede/5xx e tradução de erros para ErroProvedor. Nunca registra
// segredo, apiKey nem corpo de resposta em log.
import { Logger } from '@nestjs/common';
import type { z } from 'zod';
import { ErroProvedor } from '../provedor-financeiro';
import { esquemaAuth, esquemaErro } from './pluggy.esquemas';

export interface ConfigPluggy {
  clientId: string;
  clientSecret: string;
  baseUrl: string;
}

export interface DependenciasCliente {
  fetch?: typeof fetch;
  agora?: () => number;
  esperar?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

/** Renova antes das 2 h oficiais. */
export const VALIDADE_API_KEY_MS = 110 * 60_000;
const TENTATIVAS = 3;
const ESPERA_429_MAX_MS = 60_000;

type Consulta = Record<string, string | number | undefined>;

export class PluggyClient {
  private readonly logger = new Logger('PluggyClient');
  private apiKey: { valor: string; expiraEm: number } | null = null;
  private autenticando: Promise<string> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly agora: () => number;
  private readonly esperar: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: ConfigPluggy,
    deps: DependenciasCliente = {},
  ) {
    this.fetchImpl = deps.fetch ?? fetch;
    this.agora = deps.agora ?? Date.now;
    this.esperar = deps.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.timeoutMs = deps.timeoutMs ?? 20_000;
  }

  /** Força uma autenticação (usado para testar as credenciais). */
  async autenticar(): Promise<void> {
    this.apiKey = null;
    await this.obterApiKey();
  }

  private async obterApiKey(): Promise<string> {
    if (this.apiKey && this.apiKey.expiraEm > this.agora()) return this.apiKey.valor;
    if (!this.autenticando) {
      this.autenticando = (async () => {
        const corpo = await this.requisitar('POST', '/auth', undefined, {
          clientId: this.config.clientId,
          clientSecret: this.config.clientSecret,
        });
        const r = esquemaAuth.safeParse(corpo);
        if (!r.success) throw new ErroProvedor('resposta_invalida', 'A Pluggy respondeu à autenticação num formato inesperado.');
        this.apiKey = { valor: r.data.apiKey, expiraEm: this.agora() + VALIDADE_API_KEY_MS };
        return r.data.apiKey;
      })().finally(() => {
        this.autenticando = null;
      });
    }
    return this.autenticando;
  }

  /** GET autenticado. 401 numa chamada de dados = apiKey vencida: renova uma vez. */
  async get<S extends z.ZodType>(caminho: string, consulta: Consulta, esquema: S): Promise<z.output<S>> {
    let chave = await this.obterApiKey();
    let corpo: unknown;
    try {
      corpo = await this.requisitar('GET', caminho, consulta, undefined, chave);
    } catch (e) {
      if (!(e instanceof ErroProvedor) || e.codigo !== 'credenciais_invalidas') throw e;
      this.apiKey = null;
      chave = await this.obterApiKey();
      corpo = await this.requisitar('GET', caminho, consulta, undefined, chave);
    }
    const r = esquema.safeParse(corpo);
    if (!r.success) {
      throw new ErroProvedor('resposta_invalida', `Resposta inesperada da Pluggy em ${caminho.split('?')[0]}.`);
    }
    return r.data;
  }

  private url(caminho: string, consulta?: Consulta): string {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const u = new URL(caminho.startsWith('http') ? caminho : `${base}${caminho.startsWith('/') ? '' : '/'}${caminho}`);
    if (caminho.startsWith('http') && u.origin !== new URL(base).origin) {
      // Cursor apontando para outro host: não seguimos (não vazamos a apiKey).
      throw new ErroProvedor('resposta_invalida', 'Cursor de paginação aponta para fora da Pluggy.');
    }
    for (const [k, v] of Object.entries(consulta ?? {})) {
      if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
    }
    return u.toString();
  }

  private async requisitar(
    metodo: 'GET' | 'POST',
    caminho: string,
    consulta?: Consulta,
    corpo?: unknown,
    apiKey?: string,
  ): Promise<unknown> {
    const url = this.url(caminho, consulta);
    let ultimoErro: ErroProvedor | null = null;
    for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      let resp: Response;
      try {
        resp = await this.fetchImpl(url, {
          method: metodo,
          headers: {
            accept: 'application/json',
            ...(corpo ? { 'content-type': 'application/json' } : {}),
            ...(apiKey ? { 'X-API-KEY': apiKey } : {}),
          },
          body: corpo ? JSON.stringify(corpo) : undefined,
          signal: ctrl.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        const timeout = e instanceof Error && e.name === 'AbortError';
        ultimoErro = new ErroProvedor(
          'indisponivel',
          timeout ? 'A Pluggy não respondeu a tempo.' : 'Sem conexão com a Pluggy.',
          true,
        );
        this.logger.warn(`${metodo} ${caminho.split('?')[0]} falhou (${timeout ? 'timeout' : 'rede'}), tentativa ${tentativa}`);
        if (tentativa < TENTATIVAS) await this.esperar(1000 * 3 ** (tentativa - 1));
        continue;
      }
      clearTimeout(timer);

      if (resp.ok) {
        try {
          return await resp.json();
        } catch {
          throw new ErroProvedor('resposta_invalida', 'A Pluggy devolveu uma resposta que não é JSON.');
        }
      }

      if (resp.status === 429) {
        const espera = Math.min(ESPERA_429_MAX_MS, Number(resp.headers.get('retry-after') ?? '60') * 1000 || 60_000);
        ultimoErro = new ErroProvedor('limite_excedido', 'Limite de requisições da Pluggy atingido. Tente em 1 minuto.', true);
        if (tentativa < TENTATIVAS) {
          this.logger.warn(`429 em ${caminho.split('?')[0]}; aguardando ${espera} ms`);
          await this.esperar(espera);
          continue;
        }
        throw ultimoErro;
      }

      if (resp.status >= 500) {
        ultimoErro = new ErroProvedor('indisponivel', `A Pluggy está indisponível (HTTP ${resp.status}).`, true);
        if (tentativa < TENTATIVAS) {
          await this.esperar(1000 * 3 ** (tentativa - 1));
          continue;
        }
        throw ultimoErro;
      }

      throw await this.erroHttp(resp, caminho);
    }
    throw ultimoErro ?? new ErroProvedor('indisponivel', 'Falha ao falar com a Pluggy.', true);
  }

  private async erroHttp(resp: Response, caminho: string): Promise<ErroProvedor> {
    let codigo = '';
    try {
      const e = esquemaErro.safeParse(await resp.json());
      if (e.success) codigo = `${e.data.codeDescription ?? ''} ${e.data.code ?? ''} ${e.data.message ?? ''}`.toUpperCase();
    } catch {
      /* corpo sem JSON */
    }
    this.logger.warn(`HTTP ${resp.status} em ${caminho.split('?')[0]}`);
    if (/CLIENT_SECRET_EXPIRED/.test(codigo)) {
      return new ErroProvedor('secret_expirado', 'O client secret da Pluggy expirou (validade de 180 dias). Gere outro no dashboard.pluggy.ai.');
    }
    if (/CLIENT_IP_NOT_ALLOWED/.test(codigo)) {
      return new ErroProvedor('ip_nao_permitido', 'A Pluggy recusou este IP (lista de IPs permitidos da aplicação).');
    }
    if (resp.status === 401 || /CLIENT_KEYS_UNAUTHORIZED|CLIENT_DISABLED/.test(codigo)) {
      return new ErroProvedor('credenciais_invalidas', 'Client ID/Secret da Pluggy inválidos ou desativados.');
    }
    if (resp.status === 403) {
      return new ErroProvedor('sem_permissao', 'A Pluggy não liberou este recurso para a sua conta (plano Meu Pluggy).');
    }
    if (resp.status === 404 || resp.status === 410) {
      return new ErroProvedor('nao_encontrado', 'Item ou recurso não encontrado na Pluggy.');
    }
    return new ErroProvedor('resposta_invalida', `A Pluggy recusou a requisição (HTTP ${resp.status}).`);
  }
}
