// Sincronização: idempotência, escolha manual preservada, pendente que some,
// conexão expirada sem apagar histórico, falha do provedor e isolamento.
import { randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '@/ai/crypto';
import type { PrismaService } from '@/prisma/prisma.service';
import { BancoFalso } from './teste/prisma-falso';
import { hashIdExterno, SincronizacaoFinanceiraService } from './sincronizacao.service';
import { FinanceiroService } from './financeiro.service';
import { ErroProvedor, type ProvedorFinanceiro } from './provedores/provedor-financeiro';
import type { AuditoriaFinanceiraService } from './auditoria-financeira.service';
import type { AnaliseFinanceiraService } from './analise.service';
import type { ConexaoProvedor, TransacaoProvedor } from './tipos';
import { CATEGORIA } from './motor/categorizacao';

const A = { empresaId: 'e1', usuarioId: 'uA' };
const B = { empresaId: 'e1', usuarioId: 'uB' };

const crypto = new CryptoService({ get: () => randomBytes(32).toString('base64') } as unknown as ConfigService);

function provedorFalso(over: Partial<ProvedorFinanceiro> = {}) {
  const estado: ConexaoProvedor = {
    idExterno: 'item-aaaa1111',
    nomeInstituicao: 'Banco Teste',
    status: 'ativa',
    detalhe: 'UPDATED/SUCCESS',
    mensagem: null,
    consentimentoExpiraEm: null,
    atualizadoNoProvedor: new Date(),
    dadosDisponiveis: true,
  };
  let transacoes: TransacaoProvedor[] = [
    { idExterno: 'tx1', descricao: 'IFOOD *Restaurante', valorCentavos: -4590, moeda: 'BRL', data: new Date(), status: 'confirmada', parcela: null, totalParcelas: null, mcc: null, origem: {} },
    { idExterno: 'tx2', descricao: 'Salario Empresa', valorCentavos: 500000, moeda: 'BRL', data: new Date(), status: 'confirmada', parcela: null, totalParcelas: null, mcc: null, origem: {} },
    { idExterno: 'tx3', descricao: 'Pendente Loja', valorCentavos: -1000, moeda: 'BRL', data: new Date(), status: 'pendente', parcela: null, totalParcelas: null, mcc: null, origem: {} },
  ];
  const p: ProvedorFinanceiro & { definirTransacoes(t: TransacaoProvedor[]): void } = {
    id: 'pluggy',
    configurado: () => true,
    autenticar: async () => undefined,
    obterConexao: async () => estado,
    listarContas: async () => [
      { idExterno: 'conta1', nome: 'Conta Corrente', tipo: 'corrente', moeda: 'BRL', saldoCentavos: 123456, numeroMascarado: '9876', dadosCredito: null },
    ],
    listarTransacoes: async () => ({ transacoes, descartadas: 0 }),
    listarInvestimentos: async () => [],
    listarFaturas: async () => [],
    definirTransacoes: (t) => {
      transacoes = t;
    },
    ...over,
  };
  return p;
}

function montar(provedor: ProvedorFinanceiro) {
  const banco = new BancoFalso();
  const auditoria = { registrar: jest.fn(async () => undefined) } as unknown as AuditoriaFinanceiraService;
  const analise = { recalcular: jest.fn(async () => ({ novas: [], projecoes: [] })) } as unknown as AnaliseFinanceiraService;
  const prisma = banco as unknown as PrismaService;
  const sync = new SincronizacaoFinanceiraService(prisma, crypto, auditoria, analise, provedor);
  return { banco, sync, auditoria, analise, prisma };
}

async function criarConexao(banco: BancoFalso, e = A) {
  return banco.conexaoFinanceira.create({
    data: {
      ...e,
      provedor: 'pluggy',
      idExternoCifrado: crypto.encrypt('item-aaaa1111'),
      idExternoHash: hashIdExterno('pluggy', 'item-aaaa1111'),
      status: 'pendente',
      ultimaSincronizacao: null,
    },
  });
}

describe('SincronizacaoFinanceiraService', () => {
  it('grava contas e transações e não duplica ao rodar de novo', async () => {
    const { banco, sync } = montar(provedorFalso());
    const c = await criarConexao(banco);
    const r1 = await sync.sincronizar(A, c.id);
    expect(r1).toMatchObject({ ok: true, status: 'ativa', contas: 1, novas: 3, atualizadas: 0 });
    const r2 = await sync.sincronizar(A, c.id);
    expect(r2).toMatchObject({ ok: true, novas: 0, atualizadas: 3 });
    expect(banco.transacaoFinanceira.linhas).toHaveLength(3);
    expect(banco.contaFinanceira.linhas).toHaveLength(1);
    expect(banco.contaFinanceira.linhas[0]).toMatchObject({ saldo: '1234.56', numeroMascarado: '9876' });
    const conexao = banco.conexaoFinanceira.linhas[0];
    expect(conexao.ultimaSincronizacao).toBeInstanceOf(Date);
    expect(conexao.nomeInstituicao).toBe('Banco Teste');
    // O itemId nunca fica em claro no banco.
    expect(JSON.stringify(conexao)).not.toContain('item-aaaa1111');
  });

  it('categoriza e classifica (salário = receita, ifood = alimentação)', async () => {
    const { banco, sync } = montar(provedorFalso());
    const c = await criarConexao(banco);
    await sync.sincronizar(A, c.id);
    const porId = Object.fromEntries(banco.transacaoFinanceira.linhas.map((t) => [t.idExterno, t]));
    expect(porId.tx1).toMatchObject({ tipo: 'despesa', categoriaId: CATEGORIA.alimentacao, valor: '-45.90' });
    expect(porId.tx2).toMatchObject({ tipo: 'receita', categoriaId: CATEGORIA.receitas });
    expect(porId.tx3.status).toBe('pendente');
  });

  it('categoria escolhida à mão sobrevive à sincronização', async () => {
    const { banco, sync } = montar(provedorFalso());
    const c = await criarConexao(banco);
    await sync.sincronizar(A, c.id);
    const t = banco.transacaoFinanceira.linhas.find((x) => x.idExterno === 'tx1');
    Object.assign(t, { categoriaId: CATEGORIA.lazer, categoriaOrigem: 'manual' });
    await sync.sincronizar(A, c.id);
    expect(banco.transacaoFinanceira.linhas.find((x) => x.idExterno === 'tx1')).toMatchObject({
      categoriaId: CATEGORIA.lazer,
      categoriaOrigem: 'manual',
    });
  });

  it('pendente que some vira "removida" (o registro fica)', async () => {
    const prov = provedorFalso();
    const { banco, sync } = montar(prov);
    const c = await criarConexao(banco);
    await sync.sincronizar(A, c.id);
    prov.definirTransacoes([
      { idExterno: 'tx1', descricao: 'IFOOD *Restaurante', valorCentavos: -4590, moeda: 'BRL', data: new Date(), status: 'confirmada', parcela: null, totalParcelas: null, mcc: null, origem: {} },
      { idExterno: 'tx4', descricao: 'Loja', valorCentavos: -1000, moeda: 'BRL', data: new Date(), status: 'confirmada', parcela: null, totalParcelas: null, mcc: null, origem: {} },
    ]);
    const r = await sync.sincronizar(A, c.id);
    expect(r.removidas).toBe(1);
    expect(banco.transacaoFinanceira.linhas.find((x) => x.idExterno === 'tx3')?.status).toBe('removida');
    expect(banco.transacaoFinanceira.linhas.find((x) => x.idExterno === 'tx2')?.status).toBe('confirmada');
  });

  it('autorização expirada: marca o estado e NÃO apaga o histórico', async () => {
    const prov = provedorFalso();
    const { banco, sync } = montar(prov);
    const c = await criarConexao(banco);
    await sync.sincronizar(A, c.id);
    prov.obterConexao = async () => ({
      idExterno: 'item-aaaa1111',
      nomeInstituicao: 'Banco Teste',
      status: 'expirada',
      detalhe: 'UPDATED/USER_AUTHORIZATION_EXPIRED',
      mensagem: 'A autorização expirou.',
      consentimentoExpiraEm: new Date(Date.now() - 1000),
      atualizadoNoProvedor: null,
      dadosDisponiveis: false,
    });
    prov.definirTransacoes([]);
    const r = await sync.sincronizar(A, c.id);
    expect(r).toMatchObject({ ok: false, status: 'expirada' });
    expect(banco.conexaoFinanceira.linhas[0].status).toBe('expirada');
    expect(banco.transacaoFinanceira.linhas.filter((t) => t.status !== 'removida')).toHaveLength(3);
  });

  it('provedor fora do ar: conexão em erro, dados preservados, resultado sem exceção', async () => {
    const prov = provedorFalso();
    const { banco, sync, auditoria } = montar(prov);
    const c = await criarConexao(banco);
    await sync.sincronizar(A, c.id);
    prov.listarContas = async () => {
      throw new ErroProvedor('indisponivel', 'A Pluggy está indisponível (HTTP 503).', true);
    };
    const r = await sync.sincronizar(A, c.id);
    expect(r).toMatchObject({ ok: false, status: 'erro', mensagem: 'A Pluggy está indisponível (HTTP 503).' });
    expect(banco.transacaoFinanceira.linhas).toHaveLength(3);
    expect(auditoria.registrar).toHaveBeenCalledWith('e1', 'uA', 'sincronizacao_falhou', expect.objectContaining({ codigo: 'indisponivel' }), c.id);
  });

  it('não sincroniza conexão de outro titular', async () => {
    const { banco, sync } = montar(provedorFalso());
    const c = await criarConexao(banco, A);
    const r = await sync.sincronizar(B, c.id);
    expect(r).toMatchObject({ ok: false, mensagem: 'Conexão não encontrada.' });
    expect(banco.transacaoFinanceira.linhas).toHaveLength(0);
  });

  it('duas chamadas simultâneas da mesma conexão rodam uma vez só', async () => {
    const prov = provedorFalso();
    const contas = jest.spyOn(prov, 'listarContas');
    const { banco, sync } = montar(prov);
    const c = await criarConexao(banco);
    const [r1, r2] = await Promise.all([sync.sincronizar(A, c.id), sync.sincronizar(A, c.id)]);
    expect(r1).toBe(r2);
    expect(contas).toHaveBeenCalledTimes(1);
  });
});

describe('FinanceiroService — isolamento e regras', () => {
  function servico(banco: BancoFalso, prov = provedorFalso()) {
    const prisma = banco as unknown as PrismaService;
    const auditoria = { registrar: jest.fn(async () => undefined), listar: jest.fn(async () => []) } as unknown as AuditoriaFinanceiraService;
    const analise = { recalcular: jest.fn(async () => ({ novas: [], projecoes: [] })) } as unknown as AnaliseFinanceiraService;
    const sync = new SincronizacaoFinanceiraService(prisma, crypto, auditoria, analise, prov);
    const config = { get: (k: string) => (k === 'PLUGGY_ITEM_ID' ? 'item-env-0001' : undefined) } as unknown as ConfigService;
    return { fin: new FinanceiroService(prisma, crypto, config, auditoria, analise, sync, prov), sync };
  }

  it('cada titular só vê as próprias movimentações', async () => {
    const banco = new BancoFalso();
    const { fin, sync } = servico(banco);
    const ca = await criarConexao(banco, A);
    await sync.sincronizar(A, ca.id);
    const rA = await fin.transacoes(A, {});
    const rB = await fin.transacoes(B, {});
    expect(rA.total).toBe(3);
    expect(rB.total).toBe(0);
    await expect(fin.alterarCategoria(B, rA.transacoes[0].id, null, false)).rejects.toThrow('Movimentação não encontrada.');
    await expect(fin.removerConexao(B, ca.id)).rejects.toThrow('Conexão não encontrada.');
  });

  it('filtros: texto, tipo e faixa de valor absoluto', async () => {
    const banco = new BancoFalso();
    const { fin, sync } = servico(banco);
    const c = await criarConexao(banco, A);
    await sync.sincronizar(A, c.id);
    expect((await fin.transacoes(A, { busca: 'ifood' })).total).toBe(1);
    expect((await fin.transacoes(A, { tipo: 'receita' })).total).toBe(1);
    expect((await fin.transacoes(A, { valorMin: 40, valorMax: 50 })).transacoes.map((t) => t.valor)).toEqual([-45.9]);
    expect((await fin.transacoes(A, { categoriaId: CATEGORIA.compras })).total).toBe(1);
    expect((await fin.transacoes(A, { categoriaId: 'nenhuma' })).total).toBe(0);
  });

  it('correção manual vira regra e pode corrigir as semelhantes', async () => {
    const banco = new BancoFalso();
    const { fin, sync } = servico(banco);
    banco.categoriaFinanceira.linhas.push({ id: CATEGORIA.lazer, usuarioId: null, nome: 'Lazer' });
    const c = await criarConexao(banco, A);
    await sync.sincronizar(A, c.id);
    const loja = banco.transacaoFinanceira.linhas.find((t) => t.idExterno === 'tx3');
    banco.transacaoFinanceira.linhas.push({ ...loja, id: 'outra', idExterno: 'txX', categoriaOrigem: 'nenhuma', categoriaId: null });
    const r = await fin.alterarCategoria(A, loja.id, CATEGORIA.lazer, true);
    expect(r.semelhantes).toBe(1);
    expect(banco.regraCategoriaFinanceira.linhas[0]).toMatchObject({ usuarioId: 'uA', padrao: 'pendente loja', categoriaId: CATEGORIA.lazer });
    expect(banco.transacaoFinanceira.linhas.find((t) => t.id === loja.id)).toMatchObject({ categoriaOrigem: 'manual', confianca: 1 });
  });

  it('nível de autonomia: só observação/organização são aceitos', async () => {
    const banco = new BancoFalso();
    const { fin } = servico(banco);
    await expect(fin.atualizarPreferencias(A, { nivelAutonomia: 'execucao' })).rejects.toThrow('ainda não está disponível');
    await expect(fin.atualizarPreferencias(A, { nivelAutonomia: 'organizacao' })).resolves.toMatchObject({ nivelAutonomia: 'organizacao' });
  });

  it('PLUGGY_ITEM_ID semeia conexão só para o dono, e só uma vez', async () => {
    const banco = new BancoFalso();
    const { fin } = servico(banco);
    await fin.status(B, 'membro');
    expect(banco.conexaoFinanceira.linhas).toHaveLength(0);
    await fin.status(A, 'owner');
    await fin.status(A, 'owner');
    expect(banco.conexaoFinanceira.linhas).toHaveLength(1);
    expect(crypto.decrypt(banco.conexaoFinanceira.linhas[0].idExternoCifrado)).toBe('item-env-0001');
  });
});
