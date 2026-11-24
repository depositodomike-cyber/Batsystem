// Prompt caching nos requests: onde ficam os breakpoints da Anthropic e a
// chave de cache da OpenAI — com os SDKs simulados (nenhuma chamada de rede).
import { getProvider } from './providers';

const anthropicCreate = jest.fn();
const openaiCreate = jest.fn();

jest.mock('@anthropic-ai/sdk', () => {
  class Anthropic {
    messages = { create: (p: unknown) => anthropicCreate(p) };
  }
  return { __esModule: true, default: Anthropic };
});
jest.mock('openai', () => {
  class OpenAI {
    chat = { completions: { create: (p: unknown) => openaiCreate(p) } };
  }
  return { __esModule: true, default: OpenAI };
});

const ferramentas = [
  { nome: 'a', descricao: 'A', parametros: { type: 'object', properties: {} } },
  { nome: 'b', descricao: 'B', parametros: { type: 'object', properties: {} } },
];
const mensagens = [
  { papel: 'user' as const, blocos: [{ tipo: 'texto' as const, texto: 'pedido' }] },
  { papel: 'assistant' as const, blocos: [{ tipo: 'chamada' as const, id: 'c1', nome: 'a', entrada: {} }] },
  { papel: 'user' as const, blocos: [{ tipo: 'resultado' as const, idChamada: 'c1', conteudo: 'dados' }] },
];

function breakpoints(p: Record<string, unknown>): string[] {
  const achados: string[] = [];
  (p.tools as { name: string; cache_control?: unknown }[] | undefined)?.forEach((t) => {
    if (t.cache_control) achados.push(`tool:${t.name}`);
  });
  (p.system as { cache_control?: unknown }[] | undefined)?.forEach((s, i) => {
    if (s.cache_control) achados.push(`system:${i}`);
  });
  (p.messages as { role: string; content: unknown }[]).forEach((m, i) => {
    if (Array.isArray(m.content)) {
      m.content.forEach((b: { type: string; cache_control?: unknown }, j: number) => {
        if (b.cache_control) achados.push(`msg:${i}:${j}:${b.type}`);
      });
    }
  });
  return achados;
}

beforeEach(() => {
  anthropicCreate.mockReset();
  openaiCreate.mockReset();
  anthropicCreate.mockResolvedValue({
    content: [{ type: 'text', text: 'ok' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 5 },
  });
  openaiCreate.mockResolvedValue({
    choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 1, prompt_tokens_details: { cached_tokens: 4 } },
  });
});

describe('Anthropic: breakpoints de cache', () => {
  it('ferramentas, system e o último bloco da conversa — no máximo 4', async () => {
    const r = await getProvider('anthropic').completeWithTools({
      apiKey: 'k',
      model: 'claude-sonnet-5',
      system: 'SYS',
      mensagens,
      ferramentas,
      maxTokens: 100,
    });
    const p = anthropicCreate.mock.calls[0][0];
    const bps = breakpoints(p);
    expect(bps).toEqual(['tool:b', 'system:0', 'msg:2:0:tool_result']);
    expect(bps.length).toBeLessThanOrEqual(4);
    expect(r.usage).toEqual({ entrada: 15, saida: 1, cacheLeitura: 5 });
  });

  it('não altera o histórico recebido (o breakpoint só vai no request)', async () => {
    const copia = JSON.parse(JSON.stringify(mensagens));
    await getProvider('anthropic').completeWithTools({
      apiKey: 'k',
      model: 'm',
      system: 'S',
      mensagens,
      ferramentas: [],
      maxTokens: 10,
    });
    expect(mensagens).toEqual(copia);
    const p = anthropicCreate.mock.calls[0][0];
    expect(p.tools).toBeUndefined();
    expect(breakpoints(p)).toEqual(['system:0', 'msg:2:0:tool_result']);
  });

  it('busca na web também cacheia o system', async () => {
    await getProvider('anthropic').completeWeb!({ apiKey: 'k', model: 'm', system: 'S', user: 'u', maxTokens: 10 });
    expect(anthropicCreate.mock.calls[0][0].system[0].cache_control).toEqual({ type: 'ephemeral' });
  });
});

describe('OpenAI: chave de cache', () => {
  it('manda prompt_cache_key derivado do system (hash, sem texto legível)', async () => {
    const r = await getProvider('openai').complete({
      apiKey: 'k',
      model: 'gpt-4o',
      system: 'SYSTEM SECRETO',
      user: 'u',
      maxTokens: 10,
    });
    const chave = openaiCreate.mock.calls[0][0].prompt_cache_key as string;
    expect(chave).toMatch(/^oracle-[0-9a-f]{32}$/);
    expect(chave).not.toContain('SECRETO');
    expect(r.usage).toEqual({ entrada: 10, saida: 1, cacheLeitura: 4 });
    await getProvider('openai').complete({ apiKey: 'k', model: 'gpt-4o', system: 'SYSTEM SECRETO', user: 'outra', maxTokens: 10 });
    expect(openaiCreate.mock.calls[1][0].prompt_cache_key).toBe(chave);
  });

  it('OpenRouter não manda a chave (campo não documentado lá)', () => {
    const or = getProvider('openrouter') as unknown as { chaveCache: (s: string) => Record<string, unknown> };
    expect(or.chaveCache('x')).toEqual({});
  });
});
