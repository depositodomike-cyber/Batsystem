// Leitura do consumo reportado pelos provedores: `entrada` continua sendo o
// total e os detalhes (cache, raciocínio) só aparecem quando informados.
import { somarUsage, usageAnthropic, usageOpenAiChat, usageOpenAiResponses } from './uso-llm';

describe('usageAnthropic', () => {
  it('soma o cache na entrada total e separa leitura e gravação', () => {
    expect(
      usageAnthropic({
        input_tokens: 100,
        output_tokens: 50,
        cache_read_input_tokens: 900,
        cache_creation_input_tokens: 200,
      }),
    ).toEqual({ entrada: 1200, saida: 50, cacheLeitura: 900, cacheEscrita: 200 });
  });

  it('cache não informado fica ausente (não vira zero)', () => {
    expect(usageAnthropic({ input_tokens: 10, output_tokens: 2 })).toEqual({ entrada: 10, saida: 2 });
    expect(
      usageAnthropic({ input_tokens: 10, output_tokens: 2, cache_read_input_tokens: null }),
    ).toEqual({ entrada: 10, saida: 2 });
  });

  it('sem usage → undefined', () => {
    expect(usageAnthropic(undefined)).toBeUndefined();
  });
});

describe('usageOpenAiChat', () => {
  it('prompt_tokens já inclui o cache; lê cached_tokens e reasoning_tokens', () => {
    expect(
      usageOpenAiChat({
        prompt_tokens: 1000,
        completion_tokens: 300,
        prompt_tokens_details: { cached_tokens: 768 },
        completion_tokens_details: { reasoning_tokens: 120 },
      }),
    ).toEqual({ entrada: 1000, saida: 300, cacheLeitura: 768, raciocinio: 120 });
  });

  it('sem detalhes: só entrada e saída (OpenRouter costuma não mandar)', () => {
    expect(usageOpenAiChat({ prompt_tokens: 5, completion_tokens: 1 })).toEqual({ entrada: 5, saida: 1 });
  });
});

describe('usageOpenAiResponses', () => {
  it('lê os detalhes da API Responses', () => {
    expect(
      usageOpenAiResponses({
        input_tokens: 400,
        output_tokens: 80,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 10 },
      }),
    ).toEqual({ entrada: 400, saida: 80, cacheLeitura: 0, raciocinio: 10 });
  });
});

describe('somarUsage', () => {
  it('soma detalhes e mantém "não informado" quando ninguém informou', () => {
    const a = { entrada: 10, saida: 1 };
    somarUsage(a, { entrada: 5, saida: 2 });
    expect(a).toEqual({ entrada: 15, saida: 3 });
    somarUsage(a, { entrada: 100, saida: 0, cacheLeitura: 90 });
    expect(a).toEqual({ entrada: 115, saida: 3, cacheLeitura: 90 });
    somarUsage(a, undefined);
    expect(a.entrada).toBe(115);
  });
});
