import { DescobertaOpenRouter, interpretarCatalogoOpenRouter } from './openrouter-descoberta';

const resposta = {
  data: [
    { id: 'meta/llama:free', name: 'Llama', context_length: 128000, pricing: { prompt: '0', completion: '0', request: '0', image: '0' }, supported_parameters: ['tools', 'temperature'] },
    { id: 'gratis-sem-sufixo', pricing: { prompt: '0', completion: '0' } },
    { id: 'falso:free', pricing: { prompt: '0', completion: '0.000001' } },
    { id: 'pedido:free', pricing: { prompt: '0', completion: '0', request: '0.01' } },
    { id: 'sem-preco:free' },
    { id: 'texto:free', pricing: { prompt: 'zero', completion: '0' } },
    { id: 'qwen:free', pricing: { prompt: 0, completion: 0 }, supported_parameters: ['temperature'] },
  ],
};

describe('interpretarCatalogoOpenRouter', () => {
  it('só marca gratuito com ":free" E todos os preços zero', () => {
    const r = interpretarCatalogoOpenRouter(resposta, '2026-11-22');
    expect(r.map((m) => m.model)).toEqual(['meta/llama:free', 'qwen:free']);
    expect(r.every((m) => m.gratuito === 'verificado')).toBe(true);
  });

  it('guarda fonte e data do "preço" zero, e o suporte a ferramentas', () => {
    const [llama, qwen] = interpretarCatalogoOpenRouter(resposta, '2026-11-22');
    expect(llama.preco).toMatchObject({ fonte: 'https://openrouter.ai/api/v1/models', consultadoEm: '2026-11-22' });
    expect(llama.ferramentas).toBe(true);
    expect(qwen.ferramentas).toBe(false);
    expect(llama.web).toBe(false);
  });

  it('resposta inválida = lista vazia', () => {
    expect(interpretarCatalogoOpenRouter(null, 'x')).toEqual([]);
    expect(interpretarCatalogoOpenRouter({ data: 'x' }, 'x')).toEqual([]);
  });
});

describe('DescobertaOpenRouter', () => {
  it('cacheia, e a trava só aceita o que foi verificado', async () => {
    const buscar = jest.fn().mockResolvedValue({ ok: true, json: async () => resposta });
    const d = new DescobertaOpenRouter(buscar as never, () => 1_000);
    expect(d.ehGratuitoVerificado('meta/llama:free')).toBe(false); // sem lista = nega
    await d.gratuitos('k');
    await d.gratuitos('k');
    expect(buscar).toHaveBeenCalledTimes(1);
    expect(d.ehGratuitoVerificado('meta/llama:free')).toBe(true);
    expect(d.ehGratuitoVerificado('falso:free')).toBe(false);
    expect(d.ehGratuitoVerificado('openai/gpt-4o')).toBe(false);
  });

  it('falha de rede não lança e devolve vazio', async () => {
    const d = new DescobertaOpenRouter(jest.fn().mockRejectedValue(new Error('rede')) as never);
    await expect(d.gratuitos('k')).resolves.toEqual([]);
  });
});
