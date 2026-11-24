// Custo estimado com o preço de cache do provedor.
import { custoEstimado, metaDoModelo, temPrecoCache } from './catalogo-modelos';
import { DESCONHECIDO } from './tipos';

describe('custoEstimado com cache', () => {
  const haiku = metaDoModelo('anthropic', 'claude-haiku-4-5'); // US$1 / US$5 por MTok

  it('sem detalhes de cache: igual ao cálculo antigo', () => {
    expect(custoEstimado(haiku, 1_000_000, 0)).toBe(1);
  });

  it('leitura de cache a 0,1× e gravação a 1,25× da entrada', () => {
    // 1M de entrada: 800k lidos do cache, 100k gravados, 100k normais.
    const c = custoEstimado(haiku, 1_000_000, 0, { cacheLeitura: 800_000, cacheEscrita: 100_000 });
    expect(c).toBeCloseTo(0.1 + 0.08 + 0.125, 6);
  });

  it('modelo sem preço de cache documentado cobra o cache pelo preço normal', () => {
    const gpt = metaDoModelo('openai', 'gpt-4o-mini');
    expect(temPrecoCache(gpt)).toBe(false);
    expect(custoEstimado(gpt, 1_000_000, 0, { cacheLeitura: 900_000 })).toBeCloseTo(0.15, 6);
  });

  it('modelo desconhecido continua desconhecido', () => {
    expect(custoEstimado(metaDoModelo('openai', 'x'), 10, 10, { cacheLeitura: 5 })).toBe(DESCONHECIDO);
  });

  it('os Anthropic pagos têm preço de cache', () => {
    for (const m of ['claude-opus-5', 'claude-sonnet-5', 'claude-haiku-4-5']) {
      expect(temPrecoCache(metaDoModelo('anthropic', m))).toBe(true);
    }
  });
});
