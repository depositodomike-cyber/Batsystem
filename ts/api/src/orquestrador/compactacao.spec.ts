import type { MensagemComFerramentas } from '@/ai/tool-use';
import { compactarResultados, MARCA_COMPACTADO, relerResultado } from './compactacao';
import { embrulharResultado, ExecutorService, LIMITES_PADRAO } from './executor.service';
import { mensagensIniciais } from './orquestrador.service';
import { PoliticaExecucaoService } from './politica.service';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';

const grande = (n: number, marca: string) => `${marca} ` + 'conteudo '.repeat(n);

function historico(): MensagemComFerramentas[] {
  const msgs: MensagemComFerramentas[] = [
    { papel: 'user', blocos: [{ tipo: 'texto', texto: 'OBJETIVO: levantar tudo sobre a moto' }] },
  ];
  for (let t = 1; t <= 4; t++) {
    msgs.push({
      papel: 'assistant',
      blocos: [
        { tipo: 'texto', texto: `Decisão do turno ${t}` },
        { tipo: 'chamada', id: `c${t}`, nome: 'buscar_memoria', entrada: { consulta: `q${t}` } },
      ],
    });
    msgs.push({
      papel: 'user',
      blocos: [
        { tipo: 'resultado', idChamada: `c${t}`, conteudo: embrulharResultado('buscar_memoria', grande(4000, `R${t}`)) },
      ],
    });
  }
  return msgs;
}

describe('compactação recuperável', () => {
  it('abaixo do limiar não mexe em nada', () => {
    const e = { mensagens: historico() };
    const antes = JSON.stringify(e.mensagens);
    expect(compactarResultados(e, 1_000_000)).toBe(0);
    expect(JSON.stringify(e.mensagens)).toBe(antes);
  });

  it('compacta só os resultados antigos e preserva objetivo, decisões, chamadas e os recentes', () => {
    const e = {
      mensagens: historico(),
      etapaPorChamada: { c1: 't1.1', c2: 't2.1', c3: 't3.1', c4: 't4.1' },
    };
    const originais = e.mensagens.map((m) => JSON.stringify(m));
    expect(compactarResultados(e, 1000)).toBe(2);

    // Objetivo e todo o texto/chamadas do modelo intactos.
    expect(JSON.stringify(e.mensagens[0])).toBe(originais[0]);
    for (const i of [1, 3, 5, 7]) expect(JSON.stringify(e.mensagens[i])).toBe(originais[i]);
    // Os 2 resultados mais recentes inteiros.
    expect(JSON.stringify(e.mensagens[6])).toBe(originais[6]);
    expect(JSON.stringify(e.mensagens[8])).toBe(originais[8]);
    // Os antigos viraram prévia com a referência da etapa, ainda como DADO.
    const r1 = e.mensagens[2].blocos[0] as { conteudo: string };
    expect(r1.conteudo).toContain(MARCA_COMPACTADO);
    expect(r1.conteudo).toContain('etapa t1.1');
    expect(r1.conteudo).toContain('R1 ');
    expect(r1.conteudo.startsWith('<resultado ferramenta="buscar_memoria">')).toBe(true);
    expect(r1.conteudo.endsWith('</resultado>')).toBe(true);
    expect(r1.conteudo.length).toBeLessThan(2500);
    // Nada se perde: o original volta inteiro.
    const original = (JSON.parse(originais[2]) as MensagemComFerramentas).blocos[0] as { conteudo: string };
    expect(relerResultado(e, 't1.1')).toBe(original.conteudo);
    expect(relerResultado(e, ' t2.1 ')).toBeDefined();
    expect(relerResultado(e, 't9.9')).toBeUndefined();
  });

  it('não compacta duas vezes o mesmo resultado nem resultados de erro', () => {
    const e = { mensagens: historico() };
    (e.mensagens[2].blocos[0] as { erro?: boolean }).erro = true;
    expect(compactarResultados(e, 1000)).toBe(1);
    expect(compactarResultados(e, 1000)).toBe(0);
    // Sem mapa de etapas, a referência é o id da chamada.
    expect(relerResultado(e, 'c2')).toBeDefined();
  });
});

describe('executor com compactação', () => {
  it('compacta no limiar, oferece reler_resultado e devolve o original ao modelo', async () => {
    const respostas = [
      ...[1, 2, 3, 4].map((t) => ({
        texto: '',
        chamadas: [{ id: `c${t}`, nome: 'buscar_memoria', entrada: { consulta: `q${t}` } }],
        parada: 'ferramenta',
        usage: { entrada: 1, saida: 1 },
        mensagem: {
          papel: 'assistant',
          blocos: [{ tipo: 'chamada', id: `c${t}`, nome: 'buscar_memoria', entrada: { consulta: `q${t}` } }],
        },
      })),
      {
        texto: '',
        chamadas: [{ id: 'r1', nome: 'reler_resultado', entrada: { etapa: 't1.1' } }],
        parada: 'ferramenta',
        usage: { entrada: 1, saida: 1 },
        mensagem: { papel: 'assistant', blocos: [{ tipo: 'chamada', id: 'r1', nome: 'reler_resultado', entrada: { etapa: 't1.1' } }] },
      },
      { texto: 'fim', chamadas: [], parada: 'fim', usage: { entrada: 1, saida: 1 }, mensagem: { papel: 'assistant', blocos: [{ tipo: 'texto', texto: 'fim' }] } },
    ];
    const ai = { completarComFerramentas: jest.fn() };
    respostas.forEach((r) => ai.completarComFerramentas.mockResolvedValueOnce(r));
    const perfis = [{ nome: 'buscar_memoria', risco: 'leitura', permissao: 'ia.usar' }];
    const registro = {
      avaliar: jest.fn(async () => null),
      redigir: jest.fn((_n: string, e: unknown) => e),
      redigirSaida: jest.fn((_n: string, c: string) => c),
      definicoes: jest.fn(() => [{ nome: 'buscar_memoria', descricao: 'd', parametros: { type: 'object' } }]),
      perfis: jest.fn(() => perfis),
      perfil: jest.fn(() => perfis[0]),
      executar: jest.fn(async (_n: string, e: { consulta: string }) => ({
        ok: true,
        conteudo: grande(4000, `R-${e.consulta}`),
        fontes: [`Nota ${e.consulta}`],
      })),
    };
    let n = 0;
    const prisma = {
      etapaExecucao: {
        create: jest.fn(async ({ data }: { data: object }) => ({ id: `et${++n}`, ...data })),
        update: jest.fn(),
      },
    };
    const politica = new PoliticaExecucaoService({
      contextoDeAutorizacao: jest.fn().mockResolvedValue({ convidado: false, permissoes: ['ia.usar'] }),
    } as never);
    const executor = new ExecutorService(
      ai as never,
      prisma as never,
      registro as never,
      { registrar: jest.fn() } as never,
      politica,
      {} as never,
    );
    const r = await executor.executar({
      execucaoId: 'x1',
      pedido: 'p',
      ctx: { user: { id: 'u1', empresaId: 'e1' } as AuthenticatedUser, organizacaoId: null, repositorioId: null },
      plano: '',
      mensagens: [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'pedido' }] }],
      aoEtapa: () => undefined,
      limites: { ...LIMITES_PADRAO, maxTurnos: 10, limiarCompactacao: 15_000 },
    });
    expect(r.tipo).toBe('resposta');
    if (r.tipo !== 'resposta') return;
    // Fontes preservadas mesmo com resultados compactados.
    expect(r.fontes).toEqual(['Nota q1', 'Nota q2', 'Nota q3', 'Nota q4']);
    const chamadas = ai.completarComFerramentas.mock.calls.map((c) => c[2]);
    // Antes de compactar, sem reler_resultado; depois, oferecida.
    expect(chamadas[0].ferramentas.map((f: { nome: string }) => f.nome)).toEqual(['buscar_memoria']);
    expect(chamadas[4].ferramentas.map((f: { nome: string }) => f.nome)).toEqual(['buscar_memoria', 'reler_resultado']);
    expect(JSON.stringify(chamadas[4].mensagens)).toContain(MARCA_COMPACTADO);
    // A releitura devolve o original inteiro, sem etapa nova nem ferramenta executada.
    // (sem plano o array enviado é o próprio estado: pega a última mensagem de resultados)
    const ultimo = [...chamadas[5].mensagens].reverse().find((m: { papel: string }) => m.papel === 'user').blocos[0];
    expect(ultimo.conteudo).toContain('R-q1 ');
    expect(ultimo.conteudo).not.toContain(MARCA_COMPACTADO);
    expect(ultimo.conteudo.length).toBeGreaterThan(30_000);
    expect(registro.executar).toHaveBeenCalledTimes(4);
    expect(prisma.etapaExecucao.create).toHaveBeenCalledTimes(4);
  });
});

describe('histórico em camadas', () => {
  it('os 4 turnos mais recentes vão inteiros; os antigos, resumidos com a pergunta inteira', () => {
    const hist = Array.from({ length: 6 }, (_, i) => ({ pergunta: `P${i}`, resposta: `R${i} ` + 'x'.repeat(3000) }));
    const msgs = mensagensIniciais(hist, 'agora');
    const respostas = msgs.filter((m) => m.papel === 'assistant').map((m) => (m.blocos[0] as { texto: string }).texto);
    expect(respostas[0].endsWith('(resposta resumida)')).toBe(true);
    expect(respostas[0].length).toBeLessThan(900);
    expect(respostas[1].endsWith('(resposta resumida)')).toBe(true);
    for (const r of respostas.slice(2)) expect(r.length).toBe(3003);
    expect((msgs[0].blocos[0] as { texto: string }).texto).toBe('P0');
    expect((msgs.at(-1)!.blocos[0] as { texto: string }).texto).toBe('agora');
  });
});

describe('limiar adaptativo', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const c = require('./compactacao') as typeof import('./compactacao');
  it('sem cache do provedor compacta cedo; com cache, mais tarde; explícito manda', () => {
    expect(c.limiarCompactacao(undefined)).toBe(c.LIMIAR_COMPACTACAO);
    expect(c.limiarCompactacao(0)).toBe(c.LIMIAR_COMPACTACAO);
    expect(c.limiarCompactacao(5000)).toBe(c.LIMIAR_COMPACTACAO_COM_CACHE);
    expect(c.limiarCompactacao(5000, 123)).toBe(123);
  });
});
