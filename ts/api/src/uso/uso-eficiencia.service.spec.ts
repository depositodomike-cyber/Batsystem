import { NotFoundException } from '@nestjs/common';
import { agregar, economiaCacheUsd, taxaCache, UsoEficienciaService } from './uso-eficiencia.service';

type Linha = Parameters<typeof agregar>[0][number];

const linha = (o: Partial<Linha> = {}): Linha => ({
  execucaoId: 'x1',
  fonte: 'orquestrador',
  provider: 'anthropic',
  model: 'claude-haiku-4-5',
  status: 'ok',
  tokensEntrada: 1000,
  tokensSaida: 100,
  tokensCacheLeitura: null,
  tokensCacheEscrita: null,
  tokensRaciocinio: null,
  latenciaMs: 200,
  custoEstimadoUsd: 0.001,
  etapa: null,
  agente: null,
  agentePai: null,
  chamadasFerramenta: null,
  gratuito: false,
  ...o,
});

describe('agregados de consumo', () => {
  it('soma ok, conta falhas, separa preço desconhecido e mantém cache não informado como nulo', () => {
    const a = agregar([
      linha(),
      linha({ custoEstimadoUsd: null }),
      linha({ status: 'falhou', tokensEntrada: 0, tokensSaida: 0, latenciaMs: 1000 }),
    ]);
    expect(a).toMatchObject({
      chamadas: 2,
      falhas: 1,
      tokensEntrada: 2000,
      tokensSaida: 200,
      tokensCacheLeitura: null,
      custoEstimadoUsd: 0.001,
      semPreco: 1,
      latenciaMediaMs: Math.round(1400 / 3),
    });
  });

  it('taxa de cache só sobre as chamadas que informaram', () => {
    expect(taxaCache([linha()])).toBeNull();
    expect(taxaCache([linha({ tokensCacheLeitura: 500 }), linha()])).toBe(0.5);
  });

  it('economia do cache desconta o sobrepreço da gravação', () => {
    // Haiku: entrada US$1, leitura US$0,10, gravação US$1,25 por MTok.
    const usd = economiaCacheUsd([
      linha({ tokensCacheLeitura: 1_000_000, tokensCacheEscrita: 1_000_000 }),
    ]);
    expect(usd).toBeCloseTo(0.9 - 0.25, 6);
    expect(
      economiaCacheUsd([linha({ provider: 'openai', model: 'gpt-4o', tokensCacheLeitura: 10 })]),
    ).toBe(0);
  });
});

describe('UsoEficienciaService.custosExecucao', () => {
  it('só o dono vê; compõe por fonte/agente/etapa e conta repetidas e reaproveitadas', async () => {
    const prisma = {
      execucao: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: 'x1',
            status: 'concluida',
            tokensEntrada: 10,
            tokensSaida: 1,
            chamadasIa: 3,
            custoEstimadoUsd: null,
            criadoEm: new Date(1000),
            concluidaEm: new Date(3000),
          }),
      },
      decisaoModeloIa: {
        findMany: jest.fn().mockResolvedValue([
          linha(),
          linha({ fonte: 'agente', agente: 'ag1', etapa: 't1.1' }),
          linha({ fonte: 'revisor-acao', etapa: 't1.2' }),
        ]),
      },
      etapaExecucao: {
        findMany: jest.fn().mockResolvedValue([
          { ferramenta: 'buscar_memoria', entrada: { consulta: 'a' }, status: 'concluida', reaproveitada: false },
          { ferramenta: 'buscar_memoria', entrada: { consulta: 'a' }, status: 'concluida', reaproveitada: true },
          { ferramenta: 'consultar_agente', entrada: { agenteId: 'ag1' }, status: 'concluida', reaproveitada: false },
        ]),
      },
      registroAuditoria: {
        findMany: jest.fn().mockResolvedValue([
          { evento: 'execucao.concluida', detalhes: { diagnostico: [{ tipo: 'x' }], extensoesDeLimite: 1 } },
          { evento: 'execucao.estimada', detalhes: { chamadasPrevistas: 3, custoPrevistoUsd: 0.002 } },
        ]),
      },
    };
    const s = new UsoEficienciaService(prisma as never);
    await expect(s.custosExecucao('e1', 'u1', 'x1')).rejects.toBeInstanceOf(NotFoundException);
    const r = await s.custosExecucao('e1', 'u1', 'x1');
    expect(prisma.decisaoModeloIa.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { execucaoId: 'x1', empresaId: 'e1', usuarioId: 'u1' } }),
    );
    expect(r.origemCusto).toBe('estimado');
    expect(r.total.chamadas).toBe(3);
    expect(Object.keys(r.porFonte).sort()).toEqual(['agente', 'orquestrador', 'revisor-acao']);
    expect(Object.keys(r.porAgente)).toEqual(['ag1']);
    expect(Object.keys(r.porEtapa).sort()).toEqual(['t1.1', 't1.2']);
    expect(r.ferramentas).toEqual({ chamadas: 3, falhas: 0, reaproveitadas: 1, repetidas: 1, delegacoes: 1 });
    expect(r.duracaoMs).toBe(2000);
    expect(r.diagnostico).toEqual([{ tipo: 'x' }]);
    expect(r.extensoesDeLimite).toBe(1);
    expect(r.estimativa).toEqual({ chamadasPrevistas: 3, custoPrevistoUsd: 0.002 });
  });
});
