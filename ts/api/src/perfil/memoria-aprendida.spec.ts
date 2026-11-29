// Memória que aprende: filtro antes da chamada, validação do que o modelo
// devolve, e a decisão guardar sozinho (dito com clareza) × pedir confirmação
// (deduzido ou contradição), com substituir, desfazer e descartar.
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { chaveFato, ehSensivel, filtrarFatos, guardaSozinho, valeAprender } from './memoria-aprendida';
import { MemoriaAprendidaService } from './memoria-aprendida.service';

const user = { id: 'u1', empresaId: 'e1' } as AuthenticatedUser;

describe('valeAprender', () => {
  it('ignora falas curtas ou impessoais', () => {
    expect(valeAprender('oi')).toBe(false);
    expect(valeAprender('qual a cotação do dólar hoje?')).toBe(false);
  });
  it('aceita falas sobre o usuário ou o trabalho dele', () => {
    expect(valeAprender('Prefiro respostas curtas, sem introdução')).toBe(true);
    expect(valeAprender('A Ana é minha sócia e cuida do financeiro')).toBe(true);
  });
});

describe('filtrarFatos', () => {
  it('aceita só o formato esperado, até 3 itens', () => {
    const r = filtrarFatos(
      {
        fatos: [
          { tipo: 'preferencia', texto: 'Prefere respostas curtas.', certeza: 'dito' },
          { tipo: 'outro', texto: 'tipo inválido aqui' },
          { tipo: 'fato', texto: 'curto' },
          { tipo: 'fato', texto: 'A sócia Ana cuida do financeiro.', certeza: 'deduzido' },
          { tipo: 'fato', texto: 'Trabalha com consultoria tributária.' },
          { tipo: 'fato', texto: 'Mora em Curitiba há dez anos.' },
        ],
      },
      [],
    );
    expect(r).toEqual([
      { tipo: 'preferencia', texto: 'Prefere respostas curtas.', certeza: 'dito' },
      { tipo: 'fato', texto: 'A sócia Ana cuida do financeiro.', certeza: 'deduzido' },
      // Sem certeza marcada vira dúvida: pergunta em vez de guardar.
      { tipo: 'fato', texto: 'Trabalha com consultoria tributária.', certeza: 'deduzido' },
    ]);
  });

  it('não repete o que já se sabe, ignorando acento e pontuação', () => {
    const r = filtrarFatos(
      { fatos: [{ tipo: 'fato', texto: 'A socia Ana cuida do financeiro', certeza: 'dito' }] },
      ['A sócia Ana cuida do financeiro.'],
    );
    expect(r).toEqual([]);
  });

  it('substitui só vale para item que está no perfil (com o texto de lá)', () => {
    const bruto = {
      fatos: [
        { tipo: 'preferencia', texto: 'Prefere respostas curtas.', certeza: 'dito', substitui: 'prefere respostas LONGAS' },
        { tipo: 'fato', texto: 'Mora em Curitiba desde 2020.', certeza: 'dito', substitui: 'algo que não existe' },
      ],
    };
    const r = filtrarFatos(bruto, ['Prefere respostas longas.'], ['Prefere respostas longas.']);
    expect(r[0].substitui).toBe('Prefere respostas longas.');
    expect(r[1].substitui).toBeUndefined();
  });

  it('descarta dados sensíveis', () => {
    expect(ehSensivel('A senha do banco é 1234')).toBe(true);
    expect(ehSensivel('CPF 123.456.789-09')).toBe(true);
    expect(ehSensivel('Toma remédio para pressão')).toBe(true);
    expect(ehSensivel('Prefere respostas em tópicos')).toBe(false);
    const r = filtrarFatos({ fatos: [{ tipo: 'fato', texto: 'Cartão 4111 1111 1111 1111 é o da empresa', certeza: 'dito' }] }, []);
    expect(r).toEqual([]);
  });

  it('resposta fora do formato vira lista vazia', () => {
    expect(filtrarFatos(null, [])).toEqual([]);
    expect(filtrarFatos({ fatos: 'x' }, [])).toEqual([]);
  });

  it('chaveFato normaliza', () => {
    expect(chaveFato('  Olá,   Mundo! ')).toBe('ola mundo');
  });
});

describe('guardaSozinho', () => {
  it('só o que foi dito com clareza e não mexe em nada guardado', () => {
    expect(guardaSozinho({ tipo: 'fato', texto: 'x', certeza: 'dito' })).toBe(true);
    expect(guardaSozinho({ tipo: 'fato', texto: 'x', certeza: 'deduzido' })).toBe(false);
    expect(guardaSozinho({ tipo: 'fato', texto: 'x', certeza: 'dito', substitui: 'y' })).toBe(false);
  });
});

describe('MemoriaAprendidaService', () => {
  type Item = { id: string; tipo: string; texto: string };
  function montar(opts: { pendentes?: number; resposta?: string; aprendido?: Item[]; salvarFalha?: boolean } = {}) {
    const rows: Record<string, unknown>[] = [];
    const prisma = {
      fatoSugerido: {
        count: jest.fn().mockResolvedValue(opts.pendentes ?? 0),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `s${rows.length + 1}`, ...data };
          rows.push(row);
          return row;
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const ai = {
      completar: jest.fn().mockResolvedValue({
        text: opts.resposta ?? '{"fatos":[{"tipo":"preferencia","texto":"Prefere respostas curtas.","certeza":"dito"}]}',
        truncated: false,
      }),
    };
    const perfil = {
      obter: jest.fn().mockResolvedValue({ dados: { aprendido: { itens: opts.aprendido ?? [] } }, atualizadoEm: null }),
      salvarCategoria: jest.fn(async (_e: string, _u: string, _c: string, valor: unknown) => {
        if (opts.salvarFalha) throw new Error('db');
        return { dados: { aprendido: valor } };
      }),
    };
    const s = new MemoriaAprendidaService(prisma as never, ai as never, perfil as never);
    const itensSalvos = (i = 0) => (perfil.salvarCategoria.mock.calls[i][3] as { itens: Item[] }).itens;
    return { s, prisma, ai, perfil, rows, itensSalvos };
  }

  it('o que foi dito com clareza vai sozinho para o perfil, sem clique', async () => {
    const { s, rows, ai, itensSalvos } = montar({ aprendido: [{ id: 'velho', tipo: 'fato', texto: 'Fato antigo.' }] });
    const r = await s.extrair(user, 'c1', 'Prefiro respostas curtas, por favor', 'Ok!');
    expect(r).toEqual({ guardados: 1, pendentes: 0 });
    expect(rows[0]).toMatchObject({ conversaId: 'c1', status: 'aceito', automatico: true });
    expect(itensSalvos().map((x) => x.texto)).toEqual(['Prefere respostas curtas.', 'Fato antigo.']);
    expect(itensSalvos()[0].id).toBe('fato-s1');
    // Passo interno: sem diretrizes, com orçamento pequeno.
    expect(ai.completar.mock.calls[0][4]).toBe(300);
    expect(ai.completar.mock.calls[0][6]).toEqual({ semDiretrizes: true });
  });

  it('deduzido ou contradição espera confirmação e não mexe no perfil', async () => {
    const { s, rows, perfil } = montar({
      aprendido: [{ id: 'a', tipo: 'preferencia', texto: 'Prefere respostas longas.' }],
      resposta: JSON.stringify({
        fatos: [
          { tipo: 'fato', texto: 'Parece trabalhar com tributos.', certeza: 'deduzido' },
          { tipo: 'preferencia', texto: 'Prefere respostas curtas.', certeza: 'dito', substitui: 'Prefere respostas longas.' },
        ],
      }),
    });
    expect(await s.extrair(user, null, 'Agora prefiro respostas curtas, por favor', 'Ok')).toEqual({ guardados: 0, pendentes: 2 });
    expect(rows.map((r) => r.status)).toEqual(['pendente', 'pendente']);
    expect(rows[1].substitui).toBe('Prefere respostas longas.');
    expect(perfil.salvarCategoria).not.toHaveBeenCalled();
  });

  it('se não conseguir gravar no perfil, o automático vira pergunta', async () => {
    const { s, prisma } = montar({ salvarFalha: true });
    expect(await s.extrair(user, null, 'Prefiro respostas curtas, por favor', 'Ok')).toEqual({ guardados: 0, pendentes: 1 });
    expect(prisma.fatoSugerido.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1'] } },
      data: { status: 'pendente', automatico: false },
    });
  });

  it('com sugestões demais esperando, nem chama a IA', async () => {
    const { s, ai } = montar({ pendentes: 15 });
    expect(await s.extrair(user, null, 'Prefiro respostas curtas, por favor', 'Ok')).toEqual({ guardados: 0, pendentes: 0 });
    expect(ai.completar).not.toHaveBeenCalled();
  });

  it('não guarda de novo o que já está no perfil', async () => {
    const { s, prisma } = montar({ aprendido: [{ id: 'a', tipo: 'preferencia', texto: 'Prefere respostas curtas.' }] });
    expect(await s.extrair(user, null, 'Prefiro respostas curtas, por favor', 'Ok')).toEqual({ guardados: 0, pendentes: 0 });
    expect(prisma.fatoSugerido.create).not.toHaveBeenCalled();
  });

  it('aceitar uma contradição substitui o item antigo em vez de duplicar', async () => {
    const { s, prisma, itensSalvos } = montar({
      aprendido: [
        { id: 'a', tipo: 'preferencia', texto: 'Prefere respostas longas.' },
        { id: 'b', tipo: 'fato', texto: 'Mora em Curitiba.' },
      ],
    });
    prisma.fatoSugerido.findFirst.mockResolvedValue({ id: 's9', tipo: 'preferencia', texto: 'Prefere respostas curtas.', substitui: 'Prefere respostas longas.' });
    await s.aceitar(user, 's9');
    expect(itensSalvos().map((x) => x.texto)).toEqual(['Prefere respostas curtas.', 'Mora em Curitiba.']);
  });

  it('aceitar com edição grava o texto editado', async () => {
    const { s, prisma, itensSalvos } = montar();
    prisma.fatoSugerido.findFirst.mockResolvedValue({ id: 's1', tipo: 'fato', texto: 'Original.', substitui: null });
    await s.aceitar(user, 's1', { texto: 'Editado pelo usuário.' });
    expect(itensSalvos()[0]).toEqual({ id: 'fato-s1', tipo: 'fato', texto: 'Editado pelo usuário.' });
    expect(prisma.fatoSugerido.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { status: 'aceito', texto: 'Editado pelo usuário.', tipo: 'fato' },
    });
  });

  it('desfazer tira do perfil, devolve o substituído e não sugere de novo', async () => {
    const { s, prisma, itensSalvos } = montar({
      aprendido: [
        { id: 'fato-s3', tipo: 'preferencia', texto: 'Prefere respostas curtas.' },
        { id: 'b', tipo: 'fato', texto: 'Mora em Curitiba.' },
      ],
    });
    prisma.fatoSugerido.findFirst.mockResolvedValue({ id: 's3', tipo: 'preferencia', texto: 'Prefere respostas curtas.', substitui: 'Prefere respostas longas.' });
    await s.desfazer(user, 's3');
    expect(itensSalvos().map((x) => x.texto)).toEqual(['Prefere respostas longas.', 'Mora em Curitiba.']);
    expect(prisma.fatoSugerido.update).toHaveBeenCalledWith({ where: { id: 's3' }, data: { status: 'descartado' } });
  });

  it('só o dono decide sobre uma sugestão', async () => {
    const { s, prisma } = montar();
    prisma.fatoSugerido.findFirst.mockResolvedValue(null);
    await expect(s.descartar(user, 'de-outro')).rejects.toThrow('Sugestão não encontrada.');
    expect(prisma.fatoSugerido.findFirst).toHaveBeenCalledWith({
      where: { id: 'de-outro', usuarioId: 'u1', empresaId: 'e1', status: 'pendente' },
    });
    await expect(s.desfazer(user, 'de-outro')).rejects.toThrow('Sugestão não encontrada.');
  });
});

describe('aprendido no PerfilService', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PerfilService } = require('./perfil.service') as typeof import('./perfil.service');
  const dados = {
    aprendido: {
      itens: [
        { id: 'p', tipo: 'preferencia', texto: 'Prefere respostas em tópicos curtos.' },
        { id: 'f', tipo: 'fato', texto: 'A sócia Ana cuida do financeiro' },
      ],
    },
  };
  const montar = () =>
    new PerfilService({ perfilPessoal: { findUnique: jest.fn().mockResolvedValue({ dados }) } } as never);

  it('preferência guardada entra no bloco de toda chamada', async () => {
    const bloco = await montar().blocoPreferencias('u1');
    expect(bloco).toContain('- Prefere respostas em tópicos curtos.');
    expect(bloco).not.toContain('Ana');
  });

  it('fato guardado é recuperado quando a pergunta toca no assunto', async () => {
    const hits = await montar().trechosRelevantes('u1', 'quem resolve o financeiro?');
    expect(hits).toHaveLength(1);
    expect(hits[0].path).toBe('Personal/Profile/learned-from-conversations.md');
    expect(hits[0].conteudo).toContain('A sócia Ana cuida do financeiro.');
  });
});
