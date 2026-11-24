import { analisarTarefa } from './analisador';
import { MAX_GRATUITOS, ordenarGratuitos, ordenarPagos } from './avaliador';
import { custoEstimado, metaDoModelo } from './catalogo-modelos';
import { DESCONHECIDO, type MetaModelo } from './tipos';

const analise = (fonte: string, extra: Partial<Parameters<typeof analisarTarefa>[0]> = {}) =>
  analisarTarefa({
    fonte,
    system: 's',
    textos: ['pergunta'],
    maxTokens: 4000,
    diretrizesAplicadas: false,
    ferramentas: [],
    resultadosDeFerramentas: [],
    precisaWeb: false,
    ...extra,
  });

const item = (provider: 'anthropic' | 'openai', model: string, posicao: number) => ({
  item: `${provider}/${model}`,
  meta: metaDoModelo(provider, model),
  posicao,
});

const gratis = (model: string, extra: Partial<MetaModelo> = {}): MetaModelo => ({
  provider: 'openrouter',
  model,
  nome: model,
  nivel: DESCONHECIDO,
  contextoTokens: 32_000,
  ferramentas: true,
  web: false,
  preco: { entradaPorMTok: 0, saidaPorMTok: 0, moeda: 'USD', fonte: 'x', consultadoEm: '2026-11-22' },
  gratuito: 'verificado',
  ...extra,
});

describe('catálogo central', () => {
  it('modelo fora da tabela volta com tudo desconhecido (sem palpite)', () => {
    const m = metaDoModelo('openai', 'gpt-inexistente');
    expect(m.preco).toBe(DESCONHECIDO);
    expect(m.nivel).toBe(DESCONHECIDO);
    expect(m.contextoTokens).toBe(DESCONHECIDO);
    expect(m.gratuito).toBe('nao');
  });

  it('todo preço local tem fonte (URL) e data', () => {
    const m = metaDoModelo('anthropic', 'claude-haiku-4-5');
    expect(m.preco).toMatchObject({ fonte: expect.stringMatching(/^https:\/\//), consultadoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('custo estimado: preço × tokens; desconhecido sem preço', () => {
    expect(custoEstimado(metaDoModelo('anthropic', 'claude-haiku-4-5'), 1_000_000, 0)).toBe(1);
    expect(custoEstimado(metaDoModelo('openai', 'x'), 1000, 1000)).toBe(DESCONHECIDO);
  });
});

describe('ordenarPagos (Alfred)', () => {
  const fila = [
    item('anthropic', 'claude-opus-5', 0),
    item('anthropic', 'claude-sonnet-5', 1),
    item('openai', 'gpt-4o-mini', 2),
    item('anthropic', 'claude-haiku-4-5', 3),
  ];

  it('tarefa simples: o mais barato adequado primeiro', () => {
    const r = ordenarPagos(analise('chat'), fila);
    expect(r.incluidos[0]).toBe('openai/gpt-4o-mini');
    expect(r.incluidos).toContain('anthropic/claude-opus-5');
  });

  it('tarefa nível 3 exclui modelos de capacidade menor, com motivo', () => {
    const r = ordenarPagos(analise('briefing'), fila);
    expect(r.incluidos).toEqual(['anthropic/claude-sonnet-5', 'anthropic/claude-opus-5']);
    const fora = r.avaliados.find((a) => a.model === 'gpt-4o-mini');
    expect(fora).toMatchObject({ incluido: false, motivo: expect.stringContaining('capacidade') });
  });

  it('preço desconhecido vai depois dos conhecidos, na ordem da fila', () => {
    const r = ordenarPagos(analise('chat'), [item('openai', 'gpt-misterio', 0), ...fila.slice(2)]);
    expect(r.incluidos[r.incluidos.length - 1]).toBe('openai/gpt-misterio');
  });

  it('modelo do OpenRouter nunca entra no Alfred pago', () => {
    const r = ordenarPagos(analise('chat'), [
      { item: 'or', meta: gratis('a:free'), posicao: 0 },
      ...fila,
    ]);
    expect(r.incluidos).not.toContain('or');
  });
});

describe('ordenarGratuitos (Alfred Free)', () => {
  it('só gratuitos verificados; corta em MAX_GRATUITOS', () => {
    const lista = [
      gratis('a:free'),
      gratis('b:free'),
      gratis('pago', { gratuito: 'nao' }),
      gratis('c:free'),
      gratis('d:free'),
      gratis('e:free'),
    ];
    const r = ordenarGratuitos(analise('chat'), lista);
    expect(r.incluidos).toHaveLength(MAX_GRATUITOS);
    expect(r.incluidos.every((m) => m.model.endsWith(':free'))).toBe(true);
    expect(r.avaliados.find((a) => a.model === 'pago')?.incluido).toBe(false);
  });

  it('com ferramentas, exige suporte declarado', () => {
    const r = ordenarGratuitos(analise('orquestrador', { ferramentas: ['buscar_web'] }), [
      gratis('sem:free', { ferramentas: DESCONHECIDO }),
      gratis('com:free'),
    ]);
    expect(r.incluidos.map((m) => m.model)).toEqual(['com:free']);
  });

  it('um id sem ":free" é recusado mesmo marcado como verificado', () => {
    const r = ordenarGratuitos(analise('chat'), [gratis('modelo-pago', { gratuito: 'verificado' })]);
    expect(r.incluidos).toHaveLength(0);
  });
});

describe('janela de contexto com as definições de ferramentas', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { analisarTarefa } = require('./analisador') as typeof import('./analisador');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { inadequacao } = require('./avaliador') as typeof import('./avaliador');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { metaDoModelo } = require('./catalogo-modelos') as typeof import('./catalogo-modelos');

  it('um modelo de 200k deixa de servir quando as definições estouram a janela', () => {
    const entrada = {
      fonte: 'orquestrador',
      system: 's',
      textos: ['x'.repeat(4 * 197_000)],
      maxTokens: 3000,
      diretrizesAplicadas: false,
      ferramentas: ['buscar_memoria'],
      resultadosDeFerramentas: [],
      precisaWeb: false,
    };
    // Só a janela importa aqui: um modelo de 200k com nível suficiente.
    const haiku = { ...metaDoModelo('anthropic', 'claude-haiku-4-5'), nivel: 4 as const };
    expect(inadequacao(analisarTarefa(entrada), haiku)).toBeNull();
    expect(inadequacao(analisarTarefa({ ...entrada, tokensFerramentas: 4000 }), haiku)).toMatch(/contexto/i);
  });
});
