import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { ExecutorService, LIMITES_PADRAO, type Limites } from './executor.service';
import { PoliticaExecucaoService } from './politica.service';
import { limitesEfetivos, podeEstender, registrarProgresso } from './progresso';

describe('progresso e extensões', () => {
  it('+50% por extensão', () => {
    expect(limitesEfetivos(LIMITES_PADRAO, 0)).toMatchObject({ maxTurnos: 6, maxChamadas: 12, orcamentoTokens: 120_000 });
    expect(limitesEfetivos(LIMITES_PADRAO, 1)).toMatchObject({ maxTurnos: 9, maxChamadas: 18, orcamentoTokens: 180_000 });
    expect(limitesEfetivos(LIMITES_PADRAO, 2)).toMatchObject({ maxTurnos: 12, maxChamadas: 24 });
  });

  it('estende só com progresso nos dois últimos turnos e no máximo 2 vezes', () => {
    const e: { extensoes?: number; progresso?: boolean[] } = {};
    registrarProgresso(e, true);
    expect(podeEstender(e)).toBe(false);
    registrarProgresso(e, true);
    expect(podeEstender(e)).toBe(true);
    registrarProgresso(e, false);
    expect(podeEstender(e)).toBe(false);
    expect(podeEstender({ extensoes: 2, progresso: [true, true] })).toBe(false);
  });
});

function montar(roteiro: { nome: string; entrada: object }[][], executar?: jest.Mock) {
  const ai = { completarComFerramentas: jest.fn() };
  let id = 0;
  for (const turno of roteiro) {
    const chamadas = turno.map((c) => ({ id: `c${++id}`, ...c }));
    ai.completarComFerramentas.mockResolvedValueOnce({
      texto: '',
      chamadas,
      parada: 'ferramenta',
      usage: { entrada: 1, saida: 1 },
      mensagem: { papel: 'assistant', blocos: chamadas.map((c) => ({ tipo: 'chamada', ...c })) },
    });
  }
  ai.completarComFerramentas.mockResolvedValue({
    texto: 'fim',
    chamadas: [],
    parada: 'fim',
    usage: { entrada: 1, saida: 1 },
    mensagem: { papel: 'assistant', blocos: [{ tipo: 'texto', texto: 'fim' }] },
  });
  const perfis = [{ nome: 'buscar_memoria', risco: 'leitura', permissao: 'ia.usar' }];
  const registro = {
    avaliar: jest.fn(async () => null),
    redigir: jest.fn((_n: string, e: unknown) => e),
    redigirSaida: jest.fn((_n: string, c: string) => c),
    definicoes: jest.fn(() => []),
    perfis: jest.fn(() => perfis),
    perfil: jest.fn(() => perfis[0]),
    executar:
      executar ??
      jest.fn(async (_n: string, e: { consulta: string }) => ({ ok: true, conteudo: `sobre ${e.consulta}`, fontes: [`Nota ${e.consulta}`] })),
  };
  let n = 0;
  const prisma = {
    etapaExecucao: { create: jest.fn(async ({ data }: { data: object }) => ({ id: `et${++n}`, ...data })), update: jest.fn() },
  };
  const politica = new PoliticaExecucaoService({
    contextoDeAutorizacao: jest.fn().mockResolvedValue({ convidado: false, permissoes: ['ia.usar'] }),
  } as never);
  const executor = new ExecutorService(ai as never, prisma as never, registro as never, { registrar: jest.fn() } as never, politica, {} as never);
  const rodar = (limites: Limites = LIMITES_PADRAO) =>
    executor.executar({
      execucaoId: 'x',
      pedido: 'p',
      ctx: { user: { id: 'u', empresaId: 'e' } as AuthenticatedUser, organizacaoId: null, repositorioId: null },
      plano: '',
      mensagens: [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'p' }] }],
      aoEtapa: () => undefined,
      limites,
    });
  const ultimoResultado = (i: number) => {
    const msgs = ai.completarComFerramentas.mock.calls[i][2].mensagens as { papel: string; blocos: { conteudo?: string }[] }[];
    // (sem plano, o array enviado é o próprio estado: pega a mensagem de resultados do turno anterior)
    const users = msgs.filter((m) => m.papel === 'user');
    return users[i]?.blocos.at(-1)?.conteudo ?? '';
  };
  return { rodar, ai, registro, ultimoResultado };
}

const busca = (consulta: string) => ({ nome: 'buscar_memoria', entrada: { consulta } });

describe('executor: repetição, falhas e limites adaptativos', () => {
  it('chamada que falhou não roda de novo igual (o modelo recebe o motivo)', async () => {
    const executar = jest.fn().mockResolvedValue({ ok: false, erro: 'Fonte fora do ar.' });
    const m = montar([[busca('a')], [busca('a')]], executar);
    await m.rodar();
    expect(executar).toHaveBeenCalledTimes(1);
    expect(m.ultimoResultado(2)).toContain('já falhou nesta execução: Fonte fora do ar.');
  });

  it('a partir da 3ª chamada idêntica, o resultado leva uma nota (sem interromper)', async () => {
    const m = montar([[busca('a')], [busca('a')], [busca('a')]]);
    const r = await m.rodar();
    expect(r.tipo).toBe('resposta');
    expect(m.ultimoResultado(3)).toContain('3ª chamada idêntica');
  });

  it('turno sem nada novo recebe a nota de reavaliar o plano', async () => {
    const m = montar([[busca('a')], [busca('a')]]);
    await m.rodar();
    expect(m.ultimoResultado(1)).not.toContain('não trouxe informação nova');
    expect(m.ultimoResultado(2)).toContain('não trouxe informação nova');
  });

  it('investigação progredindo ganha extensão de limite e conclui', async () => {
    const m = montar([[busca('a')], [busca('b')], [busca('c')], [busca('d')]]);
    const r = await m.rodar({ ...LIMITES_PADRAO, maxTurnos: 3 });
    expect(r.tipo).toBe('resposta');
    if (r.tipo !== 'resposta') return;
    expect(r.limiteAtingido).toBeUndefined();
    expect(r.extensoes).toBeGreaterThanOrEqual(1);
    expect(m.registro.executar).toHaveBeenCalledTimes(4);
  });

  it('sem progresso, o limite vale como antes (turno só de resposta)', async () => {
    const m = montar([[busca('a')], [busca('a')], [busca('a')], [busca('a')]]);
    const r = await m.rodar({ ...LIMITES_PADRAO, maxTurnos: 3 });
    if (r.tipo !== 'resposta') throw new Error('esperava resposta');
    expect(r.limiteAtingido).toBe('turnos');
    expect(r.extensoes).toBeUndefined();
    const escolhas = m.ai.completarComFerramentas.mock.calls.map((c) => c[2].escolha);
    expect(escolhas.at(-1)).toBe('nenhuma');
  });
});
