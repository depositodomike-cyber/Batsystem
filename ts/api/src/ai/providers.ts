import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createHash } from 'node:crypto';
import type { AiProvider } from '@prisma/client';
import type { ProvedorLlm } from './alfred/tipos';
import { descobertaOpenRouter } from './alfred/openrouter-descoberta';
import { sanitizarUnicode } from './texto-seguro';
import { usageAnthropic, usageOpenAiChat, usageOpenAiResponses } from './uso-llm';
import {
  escolhaAnthropic,
  escolhaOpenAi,
  ferramentasAnthropic,
  ferramentasOpenAi,
  mensagensAnthropic,
  mensagensOpenAi,
  respostaAnthropic,
  respostaOpenAi,
  type LlmToolsParams,
  type LlmToolsResult,
} from './tool-use';

/**
 * Tokens consumidos por uma chamada ao modelo. `entrada` é o total (inclui
 * cache). Os detalhes só existem quando o provedor os reporta — ausente quer
 * dizer "não informado", não zero.
 */
export interface LlmUsage {
  entrada: number;
  saida: number;
  /** Tokens de entrada lidos do cache do provedor (parte de `entrada`). */
  cacheLeitura?: number;
  /** Tokens de entrada gravados no cache (Anthropic; parte de `entrada`). */
  cacheEscrita?: number;
  /** Tokens de raciocínio (parte de `saida`), quando o provedor informa. */
  raciocinio?: number;
}

export interface LlmStreamParams {
  apiKey: string;
  model: string;
  system: string;
  messages: { role: 'user' | 'assistant'; text: string }[];
  /**
   * Chamado uma vez, ao final do stream, com o consumo de tokens da resposta.
   * Best-effort: se o provedor não expuser usage, simplesmente não é chamado.
   */
  onUsage?: (usage: LlmUsage) => void;
}

export interface LlmCompleteParams {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
}

export interface LlmCompleteResult {
  text: string;
  /** true quando a resposta foi cortada por atingir o limite de tokens. */
  truncated: boolean;
  /** Tokens consumidos, quando o provedor os expõe. */
  usage?: LlmUsage;
}

/** Fonte da web citada por uma resposta com busca. */
export interface WebFonte {
  titulo: string;
  url: string;
}

export interface LlmWebResult {
  text: string;
  /** Páginas citadas pela resposta (deduplicadas por URL). */
  fontes: WebFonte[];
  truncated: boolean;
  /** Tokens consumidos, quando o provedor os expõe. */
  usage?: LlmUsage;
}

export interface LlmProvider {
  /** Streaming de texto da resposta. */
  streamChat(params: LlmStreamParams): AsyncGenerator<string>;
  /** Resposta única (não-streaming) para relatórios longos, ex.: Análise. */
  complete(params: LlmCompleteParams): Promise<LlmCompleteResult>;
  /**
   * Resposta única com busca na web (fontes citadas). Opcional: nem todo
   * provedor oferece busca — quem não implementa cai no `complete` sem fontes.
   */
  completeWeb?(params: LlmCompleteParams): Promise<LlmWebResult>;
  /**
   * Um turno com ferramentas: o modelo responde em texto e/ou pede chamadas.
   * Histórico e ferramentas no formato neutro de `tool-use.ts`.
   */
  completeWithTools(params: LlmToolsParams): Promise<LlmToolsResult>;
  /** Confere a chave junto ao provedor. Nunca lança: classifica o resultado. */
  validateKey(apiKey: string): Promise<KeyCheck>;
}

// ---------- Checagem de chave ----------

/**
 * Resultado de conferir uma chave junto ao provedor.
 *
 * São três estados, e não um booleano, porque "não deu para conferir" é
 * diferente de "o provedor recusou". Só o segundo justifica barrar o cadastro;
 * tratar os dois como o mesmo `false` deixava o usuário sem conseguir conectar
 * chave boa quando a checagem esbarrava em rede, cota ou escopo da chave.
 */
export type KeyCheck =
  | { status: 'valida' }
  /** O provedor autenticou a requisição e recusou a chave (401). */
  | { status: 'invalida'; detalhe: string }
  /** Rede, cota, escopo restrito ou instabilidade — inconclusivo. */
  | { status: 'indeterminada'; detalhe: string };

/**
 * Frase legível dentro do corpo de erro dos dois SDKs. A Anthropic aninha em
 * `{ error: { message } }` e a OpenAI devolve `{ message }` direto; sem isso o
 * `err.message` chega ao usuário como o JSON cru da resposta.
 */
function mensagemDoCorpo(corpo: unknown): string | undefined {
  if (!corpo || typeof corpo !== 'object') return undefined;
  const erro = (corpo as { error?: unknown }).error ?? corpo;
  if (!erro || typeof erro !== 'object') return undefined;
  const msg = (erro as { message?: unknown }).message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : undefined;
}

/** Erro de qualquer um dos dois SDKs, normalizado em status HTTP + mensagem. */
function detalharErro(err: unknown): { http?: number; detalhe: string } {
  if (err instanceof Anthropic.APIError || err instanceof OpenAI.APIError) {
    return { http: err.status, detalhe: mensagemDoCorpo(err.error) ?? err.message };
  }
  if (err instanceof Error) return { detalhe: err.message };
  return { detalhe: String(err) };
}

/** Mensagens de cota/crédito: a chave é boa, mas o uso vai falhar mesmo assim. */
function pareceCota(detalhe: string): boolean {
  return /credit|balance|quota|billing|payment/i.test(detalhe);
}

/**
 * Traduz a falha de UMA chamada autenticada em veredito sobre a chave.
 *
 * O único status que prova chave ruim é 401. 400/404/413/422/429 significam que
 * a requisição chegou autenticada e travou por outro motivo (parâmetro, limite
 * de taxa) — a chave serve. 403 costuma ser escopo restrito da chave ou bloqueio
 * regional: inconclusivo, não recusado.
 */
function classificar(err: unknown): KeyCheck {
  const { http, detalhe } = detalharErro(err);
  if (http === 401) return { status: 'invalida', detalhe };
  if (http === 400 || http === 429) {
    // Sem crédito o provedor responde 400/429 com a chave já autenticada: é
    // chave válida, mas vale avisar antes que o primeiro chat falhe.
    return pareceCota(detalhe)
      ? { status: 'indeterminada', detalhe }
      : { status: 'valida' };
  }
  if (http === 404 || http === 413 || http === 422) return { status: 'valida' };
  return { status: 'indeterminada', detalhe };
}

/**
 * Última palavra sobre a chave: uma inferência mínima (1 token).
 *
 * `models.list()` exige um escopo próprio de leitura de modelos, que chaves
 * restritas não têm — elas geram texto normalmente e mesmo assim tomavam 401 na
 * listagem. Quando a listagem falha, quem decide é esta sonda; a mensagem da
 * listagem só sobrevive como detalhe caso a sonda também seja inconclusiva.
 */
async function sondarInferencia(
  chamada: () => Promise<unknown>,
  detalheDaListagem: string,
): Promise<KeyCheck> {
  try {
    await chamada();
    return { status: 'valida' };
  } catch (err) {
    const sonda = classificar(err);
    if (sonda.status !== 'indeterminada') return sonda;
    return { status: 'indeterminada', detalhe: sonda.detalhe || detalheDaListagem };
  }
}

/** Cliente da checagem: falha rápido em vez de segurar o cadastro por minutos. */
const CHECAGEM = { maxRetries: 1, timeout: 20_000 } as const;

/** Modelo mais barato de cada provedor, usado só como sonda de autenticação. */
const MODELO_SONDA = {
  anthropic: 'claude-haiku-4-5',
  openai: 'gpt-4o-mini',
} as const;

/**
 * Último filtro antes do texto virar JSON de request. Textos montados a partir
 * de notas, anexos e referências do usuário podem conter surrogates órfãos
 * (ver texto-seguro.ts) — a API responderia 400 "no low surrogate in string".
 */
function sanear<T extends LlmStreamParams | LlmCompleteParams>(p: T): T {
  return {
    ...p,
    system: sanitizarUnicode(p.system),
    ...('user' in p ? { user: sanitizarUnicode(p.user) } : {}),
    ...('messages' in p
      ? { messages: p.messages.map((m) => ({ ...m, text: sanitizarUnicode(m.text) })) }
      : {}),
  };
}

// ---------- Anthropic (Claude) ----------

/** Extrai o usage de uma resposta do SDK Anthropic (entrada = input + cache). */
const anthropicUsage = usageAnthropic;

const EFEMERO = { type: 'ephemeral' } as const;

/**
 * Prompt caching da Anthropic numa conversa com ferramentas. A renderização é
 * tools → system → messages, e o cache é por prefixo exato até um breakpoint:
 * - última definição de ferramenta: o prefixo das ferramentas é estável e é
 *   reaproveitado mesmo por passos com outro system (planejador, executor);
 * - (o system já leva o seu breakpoint em quem chama);
 * - último bloco da última mensagem: cada turno do loop relê, do cache, toda a
 *   conversa do turno anterior e só paga normal o que é novo.
 * São 3 dos 4 breakpoints permitidos. Prefixos abaixo do mínimo do modelo
 * simplesmente não são cacheados (sem erro).
 */
export function comCacheNasFerramentas(tools: Anthropic.Tool[]): Anthropic.Tool[] {
  if (!tools.length) return tools;
  const ultima = tools.length - 1;
  return tools.map((t, i) => (i === ultima ? { ...t, cache_control: EFEMERO } : t));
}

export function comCacheNaUltimaMensagem(
  mensagens: Anthropic.MessageParam[],
): Anthropic.MessageParam[] {
  if (!mensagens.length) return mensagens;
  const ultima = mensagens[mensagens.length - 1];
  const blocos: Anthropic.ContentBlockParam[] =
    typeof ultima.content === 'string'
      ? [{ type: 'text', text: ultima.content }]
      : [...ultima.content];
  const i = blocos.length - 1;
  if (i < 0) return mensagens;
  const alvo = blocos[i];
  // Só blocos que aceitam breakpoint (thinking não aceita; não mandamos thinking).
  if (!['text', 'tool_use', 'tool_result', 'image', 'document'].includes(alvo.type)) return mensagens;
  blocos[i] = { ...alvo, cache_control: EFEMERO } as Anthropic.ContentBlockParam;
  return [...mensagens.slice(0, -1), { ...ultima, content: blocos }];
}

/**
 * Recusa dos classificadores de segurança (Claude Opus 5 em diante): a chamada
 * volta 200, com `stop_reason: 'refusal'` e nenhum bloco de texto. Sem isto o
 * chamador recebe string vazia e a tela mostra uma resposta em branco, sem
 * explicação. Só entra quando não sobrou texto algum.
 */
function textoOuRecusa(
  text: string,
  stopReason: Anthropic.StopReason | null,
): string {
  if (text.trim() || stopReason !== 'refusal') return text;
  return 'O provedor de IA recusou esta solicitação por política de conteúdo. Reformule o pedido e tente de novo.';
}

class AnthropicProvider implements LlmProvider {
  async *streamChat(params: LlmStreamParams) {
    const { apiKey, model, system, messages, onUsage } = sanear(params);
    const client = new Anthropic({ apiKey });
    const stream = client.messages.stream({
      model,
      max_tokens: 4096,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: messages.map((m) => ({ role: m.role, content: m.text })),
    });
    // O usage chega em partes: input no `message_start`, output (cumulativo) no
    // `message_delta`. Acumulamos e reportamos uma vez ao final.
    let usage: LlmUsage = { entrada: 0, saida: 0 };
    for await (const event of stream) {
      if (event.type === 'message_start') {
        const u = anthropicUsage(event.message.usage);
        if (u) usage = u;
      } else if (event.type === 'message_delta') {
        if (event.usage?.output_tokens != null) usage.saida = event.usage.output_tokens;
      } else if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        yield event.delta.text;
      }
    }
    onUsage?.(usage);
  }

  async complete(params: LlmCompleteParams): Promise<LlmCompleteResult> {
    const { apiKey, model, system, user, maxTokens } = sanear(params);
    const client = new Anthropic({ apiKey });
    const msg = await client.messages.create({
      model,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    });
    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    return {
      text: textoOuRecusa(text, msg.stop_reason),
      truncated: msg.stop_reason === 'max_tokens',
      usage: anthropicUsage(msg.usage),
    };
  }

  async completeWeb(params: LlmCompleteParams): Promise<LlmWebResult> {
    const { apiKey, model, system, user, maxTokens } = sanear(params);
    const client = new Anthropic({ apiKey });
    const msg = await client.messages.create({
      model,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: EFEMERO }],
      messages: [{ role: 'user', content: user }],
      // Ferramenta de servidor da Anthropic: a busca é executada pela própria
      // API e as páginas usadas voltam como citações nos blocos de texto.
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
    });

    const text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');

    // Coleta as fontes: das citações dos blocos de texto e, como reforço, dos
    // blocos de resultado da própria ferramenta. Dedup por URL.
    const fontesMap = new Map<string, string>();
    for (const block of msg.content) {
      const cites = (block as {
        citations?: Array<{ type?: string; url?: string; title?: string | null }>;
      }).citations;
      if (Array.isArray(cites)) {
        for (const c of cites) {
          if (c.url) fontesMap.set(c.url, (c.title || c.url).trim());
        }
      }
      if ((block as { type?: string }).type === 'web_search_tool_result') {
        const results = (block as {
          content?: Array<{ url?: string; title?: string | null }>;
        }).content;
        if (Array.isArray(results)) {
          for (const r of results) {
            if (r.url && !fontesMap.has(r.url)) {
              fontesMap.set(r.url, (r.title || r.url).trim());
            }
          }
        }
      }
    }
    const fontes: WebFonte[] = [...fontesMap].map(([url, titulo]) => ({ titulo, url }));
    return {
      text: textoOuRecusa(text, msg.stop_reason),
      fontes,
      truncated: msg.stop_reason === 'max_tokens',
      usage: anthropicUsage(msg.usage),
    };
  }

  async completeWithTools(params: LlmToolsParams): Promise<LlmToolsResult> {
    const { apiKey, model, system, mensagens, ferramentas, maxTokens } = params;
    const client = new Anthropic({ apiKey });
    const msg = await client.messages.create({
      model,
      max_tokens: maxTokens,
      system: [
        {
          type: 'text',
          text: sanitizarUnicode(system),
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: comCacheNaUltimaMensagem(mensagensAnthropic(mensagens)),
      ...(ferramentas.length
        ? {
            tools: comCacheNasFerramentas(ferramentasAnthropic(ferramentas)),
            tool_choice: escolhaAnthropic(params.escolha ?? 'auto'),
          }
        : {}),
    });
    const r = respostaAnthropic(msg);
    return {
      ...r,
      texto: textoOuRecusa(r.texto, msg.stop_reason),
      usage: anthropicUsage(msg.usage),
    };
  }

  async validateKey(apiKey: string): Promise<KeyCheck> {
    const client = new Anthropic({ apiKey, ...CHECAGEM });
    try {
      // Grátis e sem gastar token — o caminho normal para uma chave comum.
      await client.models.list({ limit: 1 });
      return { status: 'valida' };
    } catch (err) {
      const pelaListagem = classificar(err);
      if (pelaListagem.status === 'valida') return pelaListagem;
      return sondarInferencia(
        () =>
          client.messages.create({
            model: MODELO_SONDA.anthropic,
            max_tokens: 1,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        pelaListagem.detalhe,
      );
    }
  }
}

// ---------- OpenAI (GPT) ----------

/**
 * Texto, fontes (citações `url_citation`, deduplicadas por URL), corte e uso
 * de uma resposta da API Responses com busca na web.
 */
export function respostaWebOpenAi(res: OpenAI.Responses.Response): LlmWebResult {
  const fontesMap = new Map<string, string>();
  for (const item of res.output ?? []) {
    if (item.type !== 'message') continue;
    for (const parte of item.content) {
      if (parte.type !== 'output_text') continue;
      for (const a of parte.annotations ?? []) {
        if (a.type === 'url_citation' && a.url && !fontesMap.has(a.url)) {
          fontesMap.set(a.url, (a.title || a.url).trim());
        }
      }
    }
  }
  return {
    text: res.output_text ?? '',
    fontes: [...fontesMap].map(([url, titulo]) => ({ titulo, url })),
    truncated: res.status === 'incomplete' && res.incomplete_details?.reason === 'max_output_tokens',
    usage: usageOpenAiResponses(res.usage),
  };
}

class OpenAiProvider implements LlmProvider {
  /** Cliente do SDK (o OpenRouter troca a baseURL). */
  protected cliente(apiKey: string): OpenAI {
    return new OpenAI({ apiKey });
  }

  /**
   * Campos extras do corpo e checagens antes de qualquer request. A OpenAI não
   * tem; o OpenRouter usa para a trava de gratuitos.
   */
  protected extras(_model: string): Record<string, unknown> {
    return {};
  }

  /**
   * `prompt_cache_key` da OpenAI: requests com o mesmo valor tendem a cair na
   * mesma máquina e reaproveitar o cache automático de prefixo. Vai um hash do
   * system (nenhum dado legível). O OpenRouter não documenta o campo: lá fica
   * desligado, sem simular suporte.
   */
  protected chaveCache(system: string): Record<string, unknown> {
    return { prompt_cache_key: `oracle-${createHash('sha256').update(system).digest('hex').slice(0, 32)}` };
  }

  async *streamChat(params: LlmStreamParams) {
    const { apiKey, model, system, messages, onUsage } = sanear(params);
    const extras = this.extras(model);
    const client = this.cliente(apiKey);
    const stream = await client.chat.completions.create({
      ...extras,
      model,
      ...this.chaveCache(system),
      stream: true,
      // Pede o bloco de usage no chunk final (senão o SDK não o inclui em stream).
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: system },
        ...messages.map((m) => ({ role: m.role, content: m.text })),
      ],
    });
    let usage: LlmUsage | undefined;
    for await (const chunk of stream) {
      if (chunk.usage) usage = usageOpenAiChat(chunk.usage);
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
    if (usage) onUsage?.(usage);
  }

  async complete(params: LlmCompleteParams): Promise<LlmCompleteResult> {
    const { apiKey, model, system, user, maxTokens } = sanear(params);
    const extras = this.extras(model);
    const client = this.cliente(apiKey);
    const res = await client.chat.completions.create({
      ...extras,
      model,
      ...this.chaveCache(system),
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    const choice = res.choices[0];
    return {
      text: choice?.message?.content || '',
      truncated: choice?.finish_reason === 'length',
      usage: usageOpenAiChat(res.usage),
    };
  }

  async completeWithTools(params: LlmToolsParams): Promise<LlmToolsResult> {
    const { apiKey, model, system, mensagens, ferramentas, maxTokens } = params;
    const extras = this.extras(model);
    const client = this.cliente(apiKey);
    const res = await client.chat.completions.create({
      ...extras,
      model,
      ...this.chaveCache(system),
      max_tokens: maxTokens,
      messages: mensagensOpenAi(system, mensagens),
      ...(ferramentas.length
        ? {
            tools: ferramentasOpenAi(ferramentas),
            tool_choice: escolhaOpenAi(params.escolha ?? 'auto'),
          }
        : {}),
    });
    return respostaOpenAi(res);
  }

  /**
   * Resposta com busca na web pela API Responses (ferramenta nativa
   * `web_search`): a OpenAI pesquisa, lê as páginas e devolve o texto com as
   * citações. Sem isto, num tenant que cai na OpenAI o modo Web respondia só
   * com o conhecimento do modelo, sem pesquisar.
   *
   * Se o modelo não aceitar a ferramenta (400), cai na resposta comum sem
   * fontes — o mesmo comportamento de antes, em vez de falhar.
   */
  async completeWeb(params: LlmCompleteParams): Promise<LlmWebResult> {
    const { apiKey, model, system, user, maxTokens } = sanear(params);
    const client = new OpenAI({ apiKey });
    let res: OpenAI.Responses.Response;
    try {
      res = await client.responses.create({
        model,
        instructions: system,
        input: user,
        max_output_tokens: maxTokens,
        tools: [{ type: 'web_search' }],
      });
    } catch (err) {
      if (err instanceof OpenAI.APIError && err.status === 400) {
        const r = await this.complete(params);
        return { text: r.text, fontes: [], truncated: r.truncated, usage: r.usage };
      }
      throw err;
    }
    return respostaWebOpenAi(res);
  }

  async validateKey(apiKey: string): Promise<KeyCheck> {
    const client = new OpenAI({ apiKey, ...CHECAGEM });
    try {
      await client.models.list();
      return { status: 'valida' };
    } catch (err) {
      const pelaListagem = classificar(err);
      if (pelaListagem.status === 'valida') return pelaListagem;
      // Chave de projeto/restrita sem o escopo `model.read` toma 401 aqui e
      // ainda assim gera texto: quem decide é a sonda.
      return sondarInferencia(
        () =>
          client.chat.completions.create({
            model: MODELO_SONDA.openai,
            max_tokens: 1,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        pelaListagem.detalhe,
      );
    }
  }
}

// ---------- OpenRouter (só Alfred Free) ----------

export const URL_OPENROUTER = 'https://openrouter.ai/api/v1';

/** O modelo pedido não é um gratuito verificado: a chamada nem sai. */
export class ModeloNaoGratuitoError extends Error {
  constructor(model: string) {
    super(`Bloqueado: "${model}" não é um modelo gratuito verificado do OpenRouter.`);
    this.name = 'ModeloNaoGratuitoError';
  }
}

/**
 * O OpenRouter entra no Oracle SÓ para o Alfred Free. Por isso a trava fica
 * no próprio provedor, antes de qualquer request:
 *  1. o id precisa terminar em `:free` e estar na última lista verificada
 *     pela descoberta (preços todos zero na API do OpenRouter);
 *  2. o corpo leva `provider.max_price` zerado, para o próprio OpenRouter
 *     recusar rotear para um endpoint pago.
 * Mesmo que um id pago chegue aqui por engano, nada é enviado.
 */
class OpenRouterProvider extends OpenAiProvider {
  protected cliente(apiKey: string): OpenAI {
    return new OpenAI({ apiKey, baseURL: URL_OPENROUTER });
  }

  /** O OpenRouter não documenta `prompt_cache_key`: não mandamos. */
  protected chaveCache(): Record<string, unknown> {
    return {};
  }

  protected extras(model: string): Record<string, unknown> {
    if (!model.endsWith(':free') || !descobertaOpenRouter.ehGratuitoVerificado(model)) {
      throw new ModeloNaoGratuitoError(model);
    }
    return { provider: { max_price: { prompt: 0, completion: 0, request: 0, image: 0 } } };
  }

  /** A busca do OpenRouter (`:online`) é paga: não existe no Alfred Free. */
  async completeWeb(): Promise<LlmWebResult> {
    throw new Error('Busca na web não está disponível no Alfred Free.');
  }

  async validateKey(apiKey: string): Promise<KeyCheck> {
    try {
      const res = await fetch(`${URL_OPENROUTER}/key`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(CHECAGEM.timeout),
      });
      if (res.ok) return { status: 'valida' };
      if (res.status === 401) return { status: 'invalida', detalhe: 'chave recusada (401)' };
      return { status: 'indeterminada', detalhe: `HTTP ${res.status}` };
    } catch (err) {
      return { status: 'indeterminada', detalhe: err instanceof Error ? err.message : String(err) };
    }
  }
}

const PROVIDERS: Record<ProvedorLlm, LlmProvider> = {
  anthropic: new AnthropicProvider(),
  openai: new OpenAiProvider(),
  openrouter: new OpenRouterProvider(),
};

export function getProvider(provider: ProvedorLlm): LlmProvider {
  return PROVIDERS[provider];
}

// ---------- Catálogo exposto ao front ----------

export interface ProviderInfo {
  id: AiProvider;
  name: string;
  models: { id: string; name: string }[];
}

export const PROVIDER_CATALOG: ProviderInfo[] = [
  {
    id: 'anthropic',
    name: 'Claude (Anthropic)',
    // A lista é aditiva: modelos antigos continuam aqui porque tenants podem
    // tê-los gravados na fila, e um id fora do catálogo apareceria cru na UI.
    models: [
      { id: 'claude-opus-5', name: 'Claude Opus 5' },
      { id: 'claude-sonnet-5', name: 'Claude Sonnet 5' },
      { id: 'claude-opus-4-8', name: 'Claude Opus 4.8' },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5' },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI (GPT)',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'gpt-4o-mini', name: 'GPT-4o mini' },
      { id: 'gpt-4.1', name: 'GPT-4.1' },
    ],
  },
];

/** Lista de modelos válidos por provedor (para validação leve). */
export function isKnownModel(provider: AiProvider, model: string): boolean {
  const info = PROVIDER_CATALOG.find((p) => p.id === provider);
  return !!info && info.models.some((m) => m.id === model);
}
