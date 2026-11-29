// Motor financeiro determinístico: dinheiro, normalização, categorização,
// transferências, recorrências, indicadores, projeção e alertas.
import type { TransacaoMotor } from '../tipos';
import {
  centavosParaDecimal,
  chaveDescricao,
  diaLocal,
  mesAnterior,
  normalizarDescricao,
  paraCentavos,
} from './comum';
import { aplicarPiso, CATEGORIA, categorizar } from './categorizacao';
import { classificarTipo, detectarTransferencias } from './transferencias';
import { detectarRecorrencias, ocorrenciasNaJanela } from './recorrencia';
import { calcularIndicadores, resumoDoMes } from './indicadores';
import { projetar } from './projecao';
import { calcularAlertas, recorrenciasNovasParaAlerta } from './alertas';

const DIA = 86_400_000;
let seq = 0;
function tx(p: Partial<Omit<TransacaoMotor, 'data'>> & { valor: number; data: string }): TransacaoMotor {
  const { valor, data, ...resto } = p;
  return {
    id: `t${++seq}`,
    contaId: 'c1',
    tipoConta: 'corrente',
    descricaoNormalizada: 'compra qualquer',
    valorCentavos: valor,
    data: new Date(data),
    status: 'confirmada',
    tipo: valor >= 0 ? 'receita' : 'despesa',
    categoriaId: null,
    totalParcelas: null,
    parcela: null,
    ...resto,
  };
}

describe('dinheiro em centavos', () => {
  it('converte sem erro de float', () => {
    expect(paraCentavos('0.1')).toBe(10);
    expect(paraCentavos(0.1 + 0.2)).toBe(30);
    expect(paraCentavos('-1234.567')).toBe(-123457);
    expect(paraCentavos({ toString: () => '19.90' })).toBe(1990);
    expect(paraCentavos(null)).toBe(0);
    expect(centavosParaDecimal(-5)).toBe('-0.05');
    expect(centavosParaDecimal(123456)).toBe('1234.56');
  });

  it('datas no fuso do titular (meia-noite UTC ainda é o dia anterior em SP)', () => {
    expect(diaLocal(new Date('2026-03-01T02:00:00Z'))).toBe('2026-02-28');
    expect(mesAnterior('2026-01')).toBe('2025-12');
    expect(mesAnterior('2026-03', 3)).toBe('2025-12');
  });
});

describe('normalização', () => {
  it('remove acento, números e palavras genéricas de extrato', () => {
    const n = normalizarDescricao('PIX ENVIADO 12/03 Padaria São João');
    expect(n).toBe('pix enviado padaria sao joao');
    expect(chaveDescricao(n)).toBe('padaria joao');
    expect(chaveDescricao(normalizarDescricao('NETFLIX.COM 0800'))).toBe('netflix');
  });
});

describe('categorização', () => {
  const sem = new Map<string, string>();
  it('regra aprendida vence tudo', () => {
    const r = categorizar('compra padaria joao', 'despesa', -1000, null, new Map([['padaria joao', 'cat_x']]));
    expect(r).toMatchObject({ categoriaId: 'cat_x', origem: 'regra' });
  });
  it('MCC e palavra-chave', () => {
    expect(categorizar('compra loja xyz', 'despesa', -1000, '5411', sem).categoriaId).toBe(CATEGORIA.alimentacao);
    expect(categorizar('netflix com', 'despesa', -3990, null, sem).categoriaId).toBe(CATEGORIA.assinaturas);
    expect(categorizar('uber trip', 'despesa', -2000, null, sem).categoriaId).toBe(CATEGORIA.transporte);
  });
  it('incerto fica sem categoria (não chuta)', () => {
    const r = aplicarPiso(categorizar('jose da silva', 'despesa', -5000, null, sem));
    expect(r.categoriaId).toBeNull();
    expect(r.origem).toBe('nenhuma');
  });
  it('transferência própria não vira receita nem despesa', () => {
    expect(categorizar('ted mesma titularidade', 'transferencia_interna', 10000, null, sem).categoriaId).toBe(CATEGORIA.transferencias);
    expect(categorizar('salario empresa', 'receita', 500000, null, sem)).toMatchObject({ categoriaId: CATEGORIA.receitas, confianca: 0.9 });
  });
});

describe('tipo e transferências', () => {
  it('cartão: compra e estorno são despesa; pagamento é quitação de fatura', () => {
    expect(classificarTipo('cartao_credito', -5000, 'mercado')).toBe('despesa');
    expect(classificarTipo('cartao_credito', 2000, 'estorno mercado')).toBe('despesa');
    expect(classificarTipo('cartao_credito', 50000, 'pagamento recebido')).toBe('pagamento_fatura');
    expect(classificarTipo('corrente', -50000, 'pagamento fatura cartao')).toBe('pagamento_fatura');
    expect(classificarTipo('corrente', -100000, 'aplicacao cdb')).toBe('transferencia_interna');
  });

  it('pareia mesmo valor com sinal oposto entre contas próprias, até 2 dias', () => {
    const s = tx({ valor: -30000, data: '2026-05-10T12:00:00Z', contaId: 'a' });
    const e = tx({ valor: 30000, data: '2026-05-11T12:00:00Z', contaId: 'b' });
    const longe = tx({ valor: 30000, data: '2026-05-20T12:00:00Z', contaId: 'b' });
    const mesmaConta = tx({ valor: 7000, data: '2026-05-10T12:00:00Z', contaId: 'a' });
    const s2 = tx({ valor: -7000, data: '2026-05-10T13:00:00Z', contaId: 'a' });
    const pares = detectarTransferencias([s, e, longe, mesmaConta, s2]);
    expect([...pares].sort()).toEqual([s.id, e.id].sort());
  });
});

describe('recorrências', () => {
  const hoje = new Date('2026-06-15T12:00:00Z');
  const serie = (desc: string, valores: number[], datas: string[], cat: string | null = null) =>
    datas.map((d, i) => tx({ valor: valores[i], data: d, descricaoNormalizada: desc, categoriaId: cat }));

  it('mensal regular com valor estável é recorrência', () => {
    const rs = detectarRecorrencias(
      serie('netflix com', [-3990, -3990, -3990, -3990], ['2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05'], CATEGORIA.assinaturas),
      hoje,
    );
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ tipo: 'assinatura', periodicidadeDias: 30, valorMedioCentavos: -3990, ocorrencias: 4 });
    expect(rs[0].criterios).toMatchObject({ ocorrencias: 4 });
  });

  it('duas ocorrências NÃO bastam (descrição parecida não é recorrência)', () => {
    expect(detectarRecorrencias(serie('netflix com', [-3990, -3990], ['2026-05-05', '2026-06-05']), hoje)).toEqual([]);
  });

  it('intervalo irregular ou valor muito variável não é recorrência', () => {
    expect(
      detectarRecorrencias(serie('mercado bom', [-5000, -5000, -5000, -5000], ['2026-03-01', '2026-03-09', '2026-04-20', '2026-06-01']), hoje),
    ).toEqual([]);
    expect(
      detectarRecorrencias(serie('posto shell', [-5000, -15000, -8000], ['2026-04-05', '2026-05-05', '2026-06-05']), hoje),
    ).toEqual([]);
  });

  it('série que parou não conta', () => {
    expect(
      detectarRecorrencias(serie('academia fit', [-9900, -9900, -9900], ['2025-10-05', '2025-11-05', '2025-12-05']), hoje),
    ).toEqual([]);
  });

  it('parcelas vêm do banco e param na última', () => {
    const p = tx({ valor: -25000, data: '2026-06-02', descricaoNormalizada: 'loja tv', parcela: 3, totalParcelas: 10 });
    const fim = tx({ valor: -10000, data: '2026-06-02', descricaoNormalizada: 'loja sofa', parcela: 6, totalParcelas: 6 });
    const rs = detectarRecorrencias([p, fim], hoje);
    expect(rs).toHaveLength(1);
    expect(rs[0]).toMatchObject({ tipo: 'parcela', criterios: { restantes: 7 } });
    const datas = ocorrenciasNaJanela(rs[0], hoje, new Date(hoje.getTime() + 400 * DIA));
    expect(datas).toHaveLength(7);
  });
});

describe('indicadores e projeção', () => {
  const hoje = new Date('2026-06-15T15:00:00Z');
  const base = [
    tx({ valor: 1_000_000, data: '2026-05-05T15:00:00Z', descricaoNormalizada: 'salario' }),
    tx({ valor: -200_000, data: '2026-05-10T15:00:00Z', categoriaId: CATEGORIA.moradia }),
    tx({ valor: -50_000, data: '2026-05-12T15:00:00Z', categoriaId: CATEGORIA.alimentacao }),
    tx({ valor: -30_000, data: '2026-05-13T15:00:00Z', tipo: 'transferencia_interna' }),
    tx({ valor: -9_999, data: '2026-05-14T15:00:00Z', status: 'pendente' }),
    tx({ valor: -1_000, data: '2026-05-15T15:00:00Z', status: 'removida' }),
  ];

  it('resumo do mês ignora transferências, removidas e separa pendentes', () => {
    const r = resumoDoMes(base, '2026-05');
    expect(r.receitas).toBe(1_000_000);
    expect(r.despesas).toBe(250_000);
    expect(r.resultado).toBe(750_000);
    expect(r.pendentes.despesas).toBe(9_999);
    expect(r.porCategoria[0]).toMatchObject({ categoriaId: CATEGORIA.moradia, total: 200_000 });
  });

  it('indicadores diferenciam observado de estimado e patrimônio desconta fatura', () => {
    const ind = calcularIndicadores(base, [], { saldoContas: 500_000, obrigacoes: 120_000, investimentos: 1_000_000 }, hoje);
    expect(ind.patrimonio).toBe(1_380_000);
    expect(ind.mesFechado.mes).toBe('2026-05');
    expect(ind.receitaMedia3m).toBe(1_000_000);
    expect(ind.comprometimentoRenda).toBe(0);
    expect(ind.mesesComHistorico).toBe(1);
  });

  it('projeção soma recorrências na janela, desconta gasto variável e fatura que vence', () => {
    const rec = detectarRecorrencias(
      ['2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05'].map((d) =>
        tx({ valor: -10_000, data: `${d}T15:00:00Z`, descricaoNormalizada: 'spotify' }),
      ),
      hoje,
    );
    const p = projetar(100_000, base, rec, hoje, 30, [{ vencimento: new Date('2026-06-20'), totalCentavos: 40_000 }]);
    expect(p.saidasRecorrentes).toBe(10_000);
    expect(p.faturasAVencer).toBe(40_000);
    expect(p.saldoProjetado).toBe(100_000 - 10_000 - p.saidasVariaveis - 40_000);
    expect(p.premissas.length).toBeGreaterThan(2);
    expect(p.confianca).toBeGreaterThan(0);
    expect(p.confianca).toBeLessThanOrEqual(0.9);
  });
});

describe('alertas', () => {
  const hoje = new Date('2026-06-15T12:00:00Z');
  const vazio = {
    hoje,
    conexoes: [],
    faturas: [],
    projecoes: [],
    limiteSaldoCentavos: 0,
    mesAtual: null,
    mediaCategorias: new Map(),
    nomesCategorias: new Map(),
    recorrenciasNovas: [],
  };

  it('fatura vencendo, saldo projetado baixo e conexão expirada', () => {
    const a = calcularAlertas({
      ...vazio,
      conexoes: [{ id: 'x', nome: 'Banco X', status: 'expirada', consentimentoExpiraEm: null, ultimaSincronizacao: hoje }],
      faturas: [{ contaId: 'c', conta: 'Cartão', vencimento: new Date(hoje.getTime() + 2 * DIA), totalCentavos: 50_000 }],
      projecoes: [
        { horizonteDias: 7, saldoInicial: 0, saldoProjetado: -1000, entradasPrevistas: 0, saidasRecorrentes: 0, saidasVariaveis: 0, faturasAVencer: 0, confianca: 0.5, premissas: [] },
      ],
    });
    expect(a.map((x) => x.tipo).sort()).toEqual(['conexao_com_problema', 'fatura_vencendo', 'saldo_projetado_baixo']);
    expect(a.find((x) => x.tipo === 'saldo_projetado_baixo')?.natureza).toBe('estimado');
  });

  it('sem nada relevante, sem alerta', () => {
    expect(calcularAlertas(vazio)).toEqual([]);
  });

  // RG-01: recorrências da primeira análise apareciam todas como "nova cobrança".
  it('RG-01: só é "nova" a recorrência detectada depois do lote inicial', () => {
    const lote = new Date('2026-11-28T10:00:00Z');
    const candidatas = [
      { chave: 'saida:netflix', descricao: 'netflix', valorCentavos: -5590, criadoEm: lote },
      { chave: 'saida:aluguel', descricao: 'aluguel', valorCentavos: -280000, criadoEm: new Date(lote.getTime() + 60_000) },
      { chave: 'entrada:salario', descricao: 'salario', valorCentavos: 950000, criadoEm: new Date(lote.getTime() + 3 * DIA) },
      { chave: 'saida:academia', descricao: 'academia', valorCentavos: -9900, criadoEm: new Date(lote.getTime() + 3 * DIA) },
    ];
    expect(recorrenciasNovasParaAlerta(candidatas, lote.getTime()).map((r) => r.chave)).toEqual(['saida:academia']);
  });
});
