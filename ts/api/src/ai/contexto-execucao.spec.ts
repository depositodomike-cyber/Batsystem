// Atribuição das chamadas de IA à execução, etapa e agente (AsyncLocalStorage),
// com cache/latência no log de decisões — sem mudar a assinatura de quem chama.
import { AiService } from './ai.service';
import { getProvider } from './providers';
import { comDetalheExecucao, comExecucao, execucaoAtual } from './contexto-execucao';

jest.mock('./providers', () => {
  const real = jest.requireActual('./providers');
  const provedor = { complete: jest.fn() };
  return { ...real, getProvider: jest.fn(() => provedor) };
});

const complete = getProvider('anthropic').complete as jest.Mock;

function montar() {
  const connections = {
    listDecrypted: jest
      .fn()
      .mockResolvedValue([{ id: 'k1', provider: 'anthropic', model: 'claude-haiku-4-5', apiKey: 'a' }]),
    marcarInvalida: jest.fn(),
  };
  const uso = { registrar: jest.fn() };
  const decisoes = { registrar: jest.fn() };
  const service = new AiService(
    { get: jest.fn() } as never,
    {} as never,
    connections as never,
    uso as never,
    {} as never,
    { blocoSystem: jest.fn().mockResolvedValue('') } as never,
    { blocoPreferencias: jest.fn().mockResolvedValue('') } as never,
    undefined,
    decisoes as never,
  );
  return { service, decisoes, uso };
}

beforeEach(() => {
  complete.mockReset();
  complete.mockResolvedValue({
    text: 'ok',
    truncated: false,
    usage: { entrada: 1000, saida: 10, cacheLeitura: 800, cacheEscrita: 100 },
  });
});

describe('contexto da execução', () => {
  it('fora de uma execução não há contexto, e estender não cria um', () => {
    expect(execucaoAtual()).toBeUndefined();
    comDetalheExecucao({ agente: 'a' }, () => expect(execucaoAtual()).toBeUndefined());
  });

  it('estende sem vazar para fora do bloco', async () => {
    await comExecucao({ execucaoId: 'x1' }, async () => {
      await comDetalheExecucao({ etapa: 't1.1' }, async () => {
        expect(execucaoAtual()).toEqual({ execucaoId: 'x1', etapa: 't1.1' });
      });
      expect(execucaoAtual()).toEqual({ execucaoId: 'x1' });
    });
    expect(execucaoAtual()).toBeUndefined();
  });

  it('chamada aninhada (agente numa etapa) herda execução, etapa e agente', async () => {
    const { service, decisoes } = montar();
    await comExecucao({ execucaoId: 'x1', agentePai: 'orquestrador' }, () =>
      comDetalheExecucao({ etapa: 't2.1' }, () =>
        comDetalheExecucao({ agente: 'ag-9' }, () =>
          service.completar('e1', 'u1', 'S', 'U', 100, 'agente'),
        ),
      ),
    );
    const r = decisoes.registrar.mock.calls[0][0];
    expect(r).toMatchObject({
      execucaoId: 'x1',
      etapa: 't2.1',
      agente: 'ag-9',
      agentePai: 'orquestrador',
      tokensEntrada: 1000,
      tokensCacheLeitura: 800,
      tokensCacheEscrita: 100,
      status: 'ok',
    });
    expect(typeof r.latenciaMs).toBe('number');
    // Haiku 4.5: 100 normais + 800 a 0,1× + 100 a 1,25× (US$1/MTok) + 10 de saída a US$5.
    expect(r.custoEstimadoUsd).toBeCloseTo((100 + 80 + 125 + 50) / 1e6, 9);
  });

  it('cada chamada é registrada uma única vez (sem contagem dupla)', async () => {
    const { service, decisoes, uso } = montar();
    await comExecucao({ execucaoId: 'x1' }, async () => {
      await service.completar('e1', 'u1', 'S', 'U', 100, 'revisor-acao');
      await service.completar('e1', 'u1', 'S', 'U', 100, 'agente');
    });
    expect(decisoes.registrar).toHaveBeenCalledTimes(2);
    expect(uso.registrar).toHaveBeenCalledTimes(2);
    expect(decisoes.registrar.mock.calls.map((c) => c[0].execucaoId)).toEqual(['x1', 'x1']);
  });

  it('fora de uma execução a chamada fica sem execucaoId', async () => {
    const { service, decisoes } = montar();
    await service.completar('e1', 'u1', 'S', 'U');
    expect(decisoes.registrar.mock.calls[0][0].execucaoId).toBeUndefined();
  });
});

describe('folga de saída para modelos que raciocinam', () => {
  it('passo curto vai ao provedor com o piso; a análise do Alfred usa o teto pedido', async () => {
    const { service, decisoes } = montar();
    await service.completar('e1', 'u1', 'S', 'U', 8, 'completar', { semDiretrizes: true });
    expect(complete.mock.calls[0][0].maxTokens).toBe(1024);
    const analise = decisoes.registrar.mock.calls[0][0].analise;
    expect(analise.complexidade).toBe(1);
    expect(analise.saidaEstimada).toBe(8);
  });

  it('tetos maiores que o piso não mudam', async () => {
    const { service } = montar();
    await service.completar('e1', 'u1', 'S', 'U', 16000, 'analise');
    expect(complete.mock.calls[0][0].maxTokens).toBe(16000);
  });
});
