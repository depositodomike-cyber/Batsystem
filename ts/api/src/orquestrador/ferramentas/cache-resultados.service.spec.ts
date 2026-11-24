import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { CacheResultadosService, haQuantoTempo } from './cache-resultados.service';
import { ExecutorService, LIMITES_PADRAO } from '../executor.service';
import { PoliticaExecucaoService } from '../politica.service';

const escopo = { empresaId: 'e1', usuarioId: 'u1', organizacaoId: 'o1', repositorioId: 'r1' };
const r = (conteudo: string) => ({ conteudo, fontes: ['F'], obtidoEm: 0, etapa: 't1.1' });

function relogio() {
  const c = new CacheResultadosService();
  let t = 1_000_000;
  c.agora = () => t;
  return { c, avancar: (ms: number) => (t += ms) };
}

describe('CacheResultadosService', () => {
  it('mesma execução reaproveita sempre; outra execução só com prazo declarado', () => {
    const { c } = relogio();
    c.guardar(escopo, 'buscar_memoria', { consulta: 'a' }, r('A'), { execucaoId: 'x1' });
    expect(c.obter(escopo, 'buscar_memoria', { consulta: 'a' }, { execucaoId: 'x1' })).toMatchObject({ conteudo: 'A', escopo: 'execucao' });
    expect(c.obter(escopo, 'buscar_memoria', { consulta: 'a' }, { execucaoId: 'x2' })).toBeUndefined();
    c.guardar(escopo, 'buscar_web', { consulta: 'b' }, r('B'), { execucaoId: 'x1', ttlMs: 60_000 });
    expect(c.obter(escopo, 'buscar_web', { consulta: 'b' }, { execucaoId: 'x2', ttlMs: 60_000 })).toMatchObject({ conteudo: 'B', escopo: 'prazo' });
  });

  it('a entrada é comparada sem depender da ordem das chaves', () => {
    const { c } = relogio();
    c.guardar(escopo, 'f', { a: 1, b: 2 }, r('X'), { execucaoId: 'x1' });
    expect(c.obter(escopo, 'f', { b: 2, a: 1 }, { execucaoId: 'x1' })?.conteudo).toBe('X');
    expect(c.obter(escopo, 'f', { a: 1, b: 3 }, { execucaoId: 'x1' })).toBeUndefined();
  });

  it('expira no prazo (nada desatualizado volta como atual)', () => {
    const { c, avancar } = relogio();
    c.guardar(escopo, 'ler_emails', {}, r('E'), { execucaoId: 'x1', ttlMs: 60_000 });
    avancar(59_000);
    expect(c.obter(escopo, 'ler_emails', {}, { execucaoId: 'x2', ttlMs: 60_000 })).toBeDefined();
    avancar(2_000);
    expect(c.obter(escopo, 'ler_emails', {}, { execucaoId: 'x2', ttlMs: 60_000 })).toBeUndefined();
  });

  it('isola usuário, empresa, organização e repositório', () => {
    const { c } = relogio();
    c.guardar(escopo, 'buscar_web', { q: 1 }, r('S'), { execucaoId: 'x1', ttlMs: 60_000 });
    const p = { execucaoId: 'x9', ttlMs: 60_000 };
    expect(c.obter({ ...escopo, usuarioId: 'u2' }, 'buscar_web', { q: 1 }, p)).toBeUndefined();
    expect(c.obter({ ...escopo, empresaId: 'e2' }, 'buscar_web', { q: 1 }, p)).toBeUndefined();
    expect(c.obter({ ...escopo, organizacaoId: 'o2' }, 'buscar_web', { q: 1 }, p)).toBeUndefined();
    expect(c.obter({ ...escopo, repositorioId: null }, 'buscar_web', { q: 1 }, p)).toBeUndefined();
    expect(c.obter(escopo, 'buscar_web', { q: 1 }, p)).toBeDefined();
  });

  it('escrita invalida o escopo entre execuções do usuário (e só dele)', () => {
    const { c } = relogio();
    c.guardar(escopo, 'buscar_memoria', { q: 1 }, r('M'), { execucaoId: 'x1', ttlMs: 60_000 });
    c.guardar({ ...escopo, usuarioId: 'u2' }, 'buscar_memoria', { q: 1 }, r('N'), { execucaoId: 'x1', ttlMs: 60_000 });
    expect(c.invalidarUsuario(escopo)).toBe(1);
    expect(c.obter(escopo, 'buscar_memoria', { q: 1 }, { execucaoId: 'x2', ttlMs: 60_000 })).toBeUndefined();
    expect(c.obter({ ...escopo, usuarioId: 'u2' }, 'buscar_memoria', { q: 1 }, { execucaoId: 'x2', ttlMs: 60_000 })).toBeDefined();
  });

  it('idade relativa, sem fuso', () => {
    expect(haQuantoTempo(0, 30_000)).toBe('há menos de 1 min');
    expect(haQuantoTempo(0, 5 * 60_000)).toBe('há 5 min');
    expect(haQuantoTempo(0, 2 * 3_600_000)).toBe('há 2 h');
  });
});

describe('executor com cache de resultados', () => {
  function montar(cache = new CacheResultadosService()) {
    const ai = { completarComFerramentas: jest.fn() };
    const pede = (id: string, nome: string, entrada: object) => ({
      texto: '',
      chamadas: [{ id, nome, entrada }],
      parada: 'ferramenta',
      usage: { entrada: 1, saida: 1 },
      mensagem: { papel: 'assistant', blocos: [{ tipo: 'chamada', id, nome, entrada }] },
    });
    const fim = { texto: 'fim', chamadas: [], parada: 'fim', usage: { entrada: 1, saida: 1 }, mensagem: { papel: 'assistant', blocos: [{ tipo: 'texto', texto: 'fim' }] } };
    const perfis: Record<string, { nome: string; risco: string; permissao: string }> = {
      buscar_memoria: { nome: 'buscar_memoria', risco: 'leitura', permissao: 'ia.usar' },
      desktop_listar_janelas: { nome: 'desktop_listar_janelas', risco: 'leitura', permissao: 'ia.usar' },
    };
    const registro = {
      avaliar: jest.fn(async () => null),
      redigir: jest.fn((_n: string, e: unknown) => e),
      redigirSaida: jest.fn((_n: string, c: string) => c),
      definicoes: jest.fn(() => []),
      perfis: jest.fn(() => Object.values(perfis)),
      perfil: jest.fn((n: string) => perfis[n]),
      politicaCache: jest.fn((n: string) =>
        n === 'buscar_memoria' ? { reaproveitavel: true, ttlMs: 120_000 } : { reaproveitavel: false },
      ),
      executar: jest.fn(async (n: string) => ({ ok: true, conteudo: `dados de ${n}`, fontes: ['Nota'] })),
    };
    let k = 0;
    const prisma = {
      etapaExecucao: { create: jest.fn(async ({ data }: { data: object }) => ({ id: `et${++k}`, ...data })), update: jest.fn() },
    };
    const auditoria = { registrar: jest.fn() };
    const politica = new PoliticaExecucaoService({
      contextoDeAutorizacao: jest.fn().mockResolvedValue({ convidado: false, permissoes: ['ia.usar'] }),
    } as never);
    const executor = new ExecutorService(ai as never, prisma as never, registro as never, auditoria as never, politica, {} as never, undefined, cache);
    const rodar = (execucaoId: string, chamadas: [string, object][]) => {
      chamadas.forEach(([n, e], i) => ai.completarComFerramentas.mockResolvedValueOnce(pede(`c${i}`, n, e)));
      ai.completarComFerramentas.mockResolvedValueOnce(fim);
      return executor.executar({
        execucaoId,
        pedido: 'p',
        ctx: { user: { id: 'u1', empresaId: 'e1' } as AuthenticatedUser, organizacaoId: 'o1', repositorioId: 'r1' },
        plano: '',
        mensagens: [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'p' }] }],
        aoEtapa: () => undefined,
        limites: LIMITES_PADRAO,
      });
    };
    return { rodar, registro, prisma, auditoria, ai };
  }

  it('chamada idêntica na mesma execução não roda de novo e vai marcada como reaproveitada', async () => {
    const m = montar();
    const r = await m.rodar('x1', [
      ['buscar_memoria', { consulta: 'metas' }],
      ['buscar_memoria', { consulta: 'metas' }],
    ]);
    expect(r.tipo).toBe('resposta');
    expect(m.registro.executar).toHaveBeenCalledTimes(1);
    const updates = m.prisma.etapaExecucao.update.mock.calls.map((c) => c[0].data);
    expect(updates[1]).toMatchObject({ reaproveitada: true, status: 'concluida' });
    expect(m.auditoria.registrar.mock.calls.map((c) => c[0].evento)).toContain('ferramenta.reaproveitada');
    const enviado = JSON.stringify(m.ai.completarComFerramentas.mock.calls[2][2].mensagens);
    expect(enviado).toContain('Resultado reaproveitado da etapa t1.1');
  });

  it('entre execuções só dentro do prazo, e nunca para o computador', async () => {
    const cache = new CacheResultadosService();
    const m1 = montar(cache);
    await m1.rodar('x1', [['buscar_memoria', { consulta: 'metas' }], ['desktop_listar_janelas', {}]]);
    const m2 = montar(cache);
    await m2.rodar('x2', [['buscar_memoria', { consulta: 'metas' }], ['desktop_listar_janelas', {}]]);
    expect(m2.registro.executar.mock.calls.map((c) => c[0])).toEqual(['desktop_listar_janelas']);
  });
});
