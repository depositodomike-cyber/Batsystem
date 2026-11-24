import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { definicaoCarregar, selecionarFerramentas, type Classificacao } from './ferramentas-progressivas';
import { ExecutorService, LIMITES_PADRAO } from './executor.service';
import { PoliticaExecucaoService } from './politica.service';

const CLASSE: Record<string, Classificacao> = {
  buscar_memoria: { categoria: 'memoria', nivel: 'essencial' },
  buscar_web: { categoria: 'web', nivel: 'contextual' },
  abrir_pagina: { categoria: 'web', nivel: 'contextual' },
  ler_emails: { categoria: 'conectores', nivel: 'contextual' },
  enviar_email: { categoria: 'acoes', nivel: 'especializada' },
};
const classificar = (n: string) => CLASSE[n];

describe('seleção progressiva', () => {
  it('essenciais + plano + histórico + categorias carregadas; o resto fica escondido por categoria', () => {
    const r = selecionarFerramentas({
      permitidas: Object.keys(CLASSE),
      classificar,
      doPlano: ['ler_emails'],
      noHistorico: new Set(['enviar_email']),
      carregadas: [],
    });
    expect(r.visiveis).toEqual(['buscar_memoria', 'ler_emails', 'enviar_email']);
    expect([...r.escondidas.entries()]).toEqual([['web', ['buscar_web', 'abrir_pagina']]]);
    const r2 = selecionarFerramentas({
      permitidas: Object.keys(CLASSE),
      classificar,
      doPlano: [],
      noHistorico: new Set(),
      carregadas: ['web'],
    });
    expect(r2.visiveis).toEqual(['buscar_memoria', 'buscar_web', 'abrir_pagina']);
  });

  it('só considera o que já é permitido (nunca expõe ferramenta sem permissão)', () => {
    const r = selecionarFerramentas({
      permitidas: ['buscar_memoria'],
      classificar,
      doPlano: ['enviar_email'],
      noHistorico: new Set(),
      carregadas: ['acoes'],
    });
    expect(r.visiveis).toEqual(['buscar_memoria']);
    expect(r.escondidas.size).toBe(0);
  });

  it('a meta-ferramenta lista só as categorias escondidas', () => {
    const d = definicaoCarregar(new Map([['web', ['buscar_web']], ['acoes', ['enviar_email']]]));
    expect(d.nome).toBe('carregar_ferramentas');
    expect((d.parametros.properties as { categoria: { enum: string[] } }).categoria.enum).toEqual(['acoes', 'web']);
  });
});

describe('executor com descoberta progressiva', () => {
  function montar(progressivas: boolean) {
    const ai = { completarComFerramentas: jest.fn() };
    const chamada = (id: string, nome: string, entrada: object) => ({
      texto: '',
      chamadas: [{ id, nome, entrada }],
      parada: 'ferramenta',
      usage: { entrada: 1, saida: 1 },
      mensagem: { papel: 'assistant', blocos: [{ tipo: 'chamada', id, nome, entrada }] },
    });
    ai.completarComFerramentas
      .mockResolvedValueOnce(chamada('c1', 'carregar_ferramentas', { categoria: 'web' }))
      .mockResolvedValueOnce(chamada('c2', 'buscar_web', { consulta: 'x' }))
      .mockResolvedValueOnce({ texto: 'fim', chamadas: [], parada: 'fim', usage: { entrada: 1, saida: 1 }, mensagem: { papel: 'assistant', blocos: [{ tipo: 'texto', texto: 'fim' }] } });
    const perfis = Object.keys(CLASSE).map((nome) => ({
      nome,
      risco: 'leitura',
      permissao: nome === 'enviar_email' ? 'conectores.agir' : 'ia.usar',
    }));
    const registro = {
      avaliar: jest.fn(async () => null),
      redigir: jest.fn((_n: string, e: unknown) => e),
      redigirSaida: jest.fn((_n: string, c: string) => c),
      definicoes: jest.fn((nomes: string[]) => nomes.map((nome) => ({ nome, descricao: 'd', parametros: { type: 'object' } }))),
      perfis: jest.fn(() => perfis),
      perfil: jest.fn((n: string) => perfis.find((p) => p.nome === n)),
      classificacao: jest.fn(classificar),
      executar: jest.fn(async () => ({ ok: true, conteudo: 'ok', fontes: [] })),
    };
    let n = 0;
    const prisma = {
      etapaExecucao: { create: jest.fn(async ({ data }: { data: object }) => ({ id: `et${++n}`, ...data })), update: jest.fn() },
    };
    const politica = new PoliticaExecucaoService({
      contextoDeAutorizacao: jest.fn().mockResolvedValue({ convidado: false, permissoes: ['ia.usar'] }),
    } as never);
    const executor = new ExecutorService(ai as never, prisma as never, registro as never, { registrar: jest.fn() } as never, politica, {} as never);
    const rodar = () =>
      executor.executar({
        execucaoId: 'x',
        pedido: 'p',
        ctx: { user: { id: 'u', empresaId: 'e' } as AuthenticatedUser, organizacaoId: null, repositorioId: null },
        plano: 'Objetivo',
        mensagens: [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'p' }] }],
        aoEtapa: () => undefined,
        limites: { ...LIMITES_PADRAO, ferramentasProgressivas: progressivas },
        ferramentasDoPlano: ['ler_emails'],
      });
    const nomes = (i: number) =>
      ai.completarComFerramentas.mock.calls[i][2].ferramentas.map((f: { nome: string }) => f.nome);
    return { rodar, nomes, registro };
  }

  it('ligada: começa enxuta, carrega a categoria pedida e segue', async () => {
    const m = montar(true);
    const r = await m.rodar();
    expect(r.tipo).toBe('resposta');
    // enviar_email nunca aparece: o usuário não tem a permissão.
    expect(m.nomes(0)).toEqual(['buscar_memoria', 'ler_emails', 'carregar_ferramentas']);
    expect(m.nomes(1)).toEqual(['buscar_memoria', 'buscar_web', 'abrir_pagina', 'ler_emails']);
    expect(m.registro.executar).toHaveBeenCalledTimes(1);
  });

  it('desligada: o conjunto completo de sempre', async () => {
    const m = montar(false);
    await m.rodar();
    expect(m.nomes(0)).toEqual(['buscar_memoria', 'buscar_web', 'abrir_pagina', 'ler_emails']);
  });
});
