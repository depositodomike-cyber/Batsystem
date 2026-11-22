// A trava do provedor OpenRouter: nenhum request sai para um modelo que não
// seja gratuito verificado, e todo request leva `max_price` zerado.
const criar = jest.fn();
const construtor = jest.fn();

jest.mock('openai', () => {
  class OpenAI {
    static APIError = class extends Error {};
    chat = { completions: { create: criar } };
    constructor(opts: unknown) {
      construtor(opts);
    }
  }
  return { __esModule: true, default: OpenAI };
});

import { getProvider, ModeloNaoGratuitoError, URL_OPENROUTER } from '../providers';
import { descobertaOpenRouter } from './openrouter-descoberta';
import { DESCONHECIDO } from './tipos';

const resposta = {
  choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 3, completion_tokens: 1 },
};

const params = (model: string) => ({ apiKey: 'k', model, system: 's', user: 'u', maxTokens: 10 });

beforeEach(() => {
  criar.mockReset().mockResolvedValue(resposta);
  construtor.mockReset();
  descobertaOpenRouter.definirCache([
    {
      provider: 'openrouter',
      model: 'meta/llama:free',
      nome: 'Llama',
      nivel: DESCONHECIDO,
      contextoTokens: 1000,
      ferramentas: true,
      web: false,
      preco: { entradaPorMTok: 0, saidaPorMTok: 0, moeda: 'USD', fonte: 'x', consultadoEm: '2026-11-22' },
      gratuito: 'verificado',
    },
  ]);
});

afterAll(() => descobertaOpenRouter.limparCache());

describe('OpenRouterProvider', () => {
  const or = getProvider('openrouter');

  it('gratuito verificado: chama o OpenRouter com max_price zerado', async () => {
    const r = await or.complete(params('meta/llama:free'));
    expect(r.text).toBe('ok');
    expect(construtor).toHaveBeenCalledWith(expect.objectContaining({ baseURL: URL_OPENROUTER }));
    expect(criar).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'meta/llama:free',
        provider: { max_price: { prompt: 0, completion: 0, request: 0, image: 0 } },
      }),
    );
  });

  it.each(['openai/gpt-4o', 'anthropic/claude-opus-5', 'outro:free'])(
    '%s: bloqueado antes de qualquer request',
    async (model) => {
      await expect(or.complete(params(model))).rejects.toBeInstanceOf(ModeloNaoGratuitoError);
      await expect(
        or.completeWithTools({ apiKey: 'k', model, system: 's', mensagens: [], ferramentas: [], maxTokens: 5 }),
      ).rejects.toBeInstanceOf(ModeloNaoGratuitoError);
      expect(criar).not.toHaveBeenCalled();
    },
  );

  it('sem catálogo verificado carregado, até um ":free" é bloqueado', async () => {
    descobertaOpenRouter.limparCache();
    await expect(or.complete(params('meta/llama:free'))).rejects.toBeInstanceOf(ModeloNaoGratuitoError);
    expect(criar).not.toHaveBeenCalled();
  });

  it('busca na web não existe no OpenRouter', async () => {
    await expect(or.completeWeb!(params('meta/llama:free'))).rejects.toThrow(/web/);
    expect(criar).not.toHaveBeenCalled();
  });

  it('a OpenAI continua sem campos extras no corpo', async () => {
    await getProvider('openai').complete(params('gpt-4o-mini'));
    expect(criar.mock.calls[0][0]).not.toHaveProperty('provider');
  });
});
