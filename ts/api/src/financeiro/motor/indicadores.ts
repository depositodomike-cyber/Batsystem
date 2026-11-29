// Indicadores financeiros determinísticos. Observado = somado do extrato;
// estimado = média/razão calculada. Transferência interna e pagamento de
// fatura ficam fora de receita e despesa.
import type { TransacaoMotor } from '../tipos';
import type { Recorrencia } from './recorrencia';
import { FUSO_PADRAO, mesAnterior, mesLocal } from './comum';

export interface ResumoMes {
  mes: string;
  /** Centavos, só confirmadas. */
  receitas: number;
  despesas: number;
  resultado: number;
  pendentes: { receitas: number; despesas: number };
  quantidade: number;
  porCategoria: { categoriaId: string | null; total: number; quantidade: number }[];
}

export function resumoDoMes(transacoes: readonly TransacaoMotor[], mes: string, fuso = FUSO_PADRAO): ResumoMes {
  let receitas = 0;
  let despesas = 0;
  let pendRec = 0;
  let pendDesp = 0;
  let quantidade = 0;
  const cats = new Map<string | null, { total: number; quantidade: number }>();
  for (const t of transacoes) {
    if (t.status === 'removida' || mesLocal(t.data, fuso) !== mes) continue;
    if (t.tipo !== 'receita' && t.tipo !== 'despesa') continue;
    if (t.status === 'pendente') {
      if (t.tipo === 'receita') pendRec += t.valorCentavos;
      else pendDesp -= t.valorCentavos;
      continue;
    }
    quantidade++;
    if (t.tipo === 'receita') receitas += t.valorCentavos;
    else {
      despesas -= t.valorCentavos;
      const c = cats.get(t.categoriaId) ?? { total: 0, quantidade: 0 };
      c.total -= t.valorCentavos;
      c.quantidade++;
      cats.set(t.categoriaId, c);
    }
  }
  return {
    mes,
    receitas,
    despesas,
    resultado: receitas - despesas,
    pendentes: { receitas: pendRec, despesas: pendDesp },
    quantidade,
    porCategoria: [...cats.entries()]
      .map(([categoriaId, v]) => ({ categoriaId, ...v }))
      .sort((a, b) => b.total - a.total),
  };
}

/** Os `n` meses até `ate` (inclusive), do mais antigo ao mais recente. */
export function serieMensal(transacoes: readonly TransacaoMotor[], ate: string, n: number, fuso = FUSO_PADRAO): ResumoMes[] {
  return Array.from({ length: n }, (_, i) => resumoDoMes(transacoes, mesAnterior(ate, n - 1 - i), fuso));
}

/** Gasto mensal equivalente de uma recorrência (centavos, positivo = saída). */
export function mensalEquivalente(r: Pick<Recorrencia, 'valorMedioCentavos' | 'periodicidadeDias'>): number {
  return Math.round((-r.valorMedioCentavos * 30) / r.periodicidadeDias);
}

export interface Posicao {
  /** Soma das contas que não são cartão (centavos). */
  saldoContas: number;
  /** Faturas em aberto dos cartões (centavos, positivo = devido). */
  obrigacoes: number;
  investimentos: number;
}

export interface Indicadores {
  mesAtual: ResumoMes;
  /** Último mês fechado e o anterior a ele. */
  mesFechado: ResumoMes;
  mesFechadoAnterior: ResumoMes;
  saldoConsolidado: number;
  obrigacoes: number;
  investimentos: number;
  patrimonio: number;
  /** Estimados. */
  despesasRecorrentesMensais: number;
  receitaMedia3m: number;
  /** 0..n (null sem receita). */
  comprometimentoRenda: number | null;
  capacidadeEconomiaMensal: number;
  /** Variação das despesas do último mês fechado vs o anterior (fração; null sem base). */
  evolucaoDespesas: number | null;
  /** Meses com algum movimento (base das médias). */
  mesesComHistorico: number;
}

export function calcularIndicadores(
  transacoes: readonly TransacaoMotor[],
  recorrencias: readonly Recorrencia[],
  posicao: Posicao,
  hoje: Date,
  fuso = FUSO_PADRAO,
): Indicadores {
  const atual = mesLocal(hoje, fuso);
  const ultimos = serieMensal(transacoes, mesAnterior(atual), 3, fuso);
  const comMovimento = ultimos.filter((m) => m.quantidade > 0);
  const base = comMovimento.length || 1;
  const receitaMedia = Math.round(comMovimento.reduce((a, m) => a + m.receitas, 0) / base);
  const resultadoMedio = Math.round(comMovimento.reduce((a, m) => a + m.resultado, 0) / base);
  const recorrentes = recorrencias
    .filter((r) => r.valorMedioCentavos < 0)
    .reduce((a, r) => a + mensalEquivalente(r), 0);
  const fechado = ultimos[2];
  const anterior = ultimos[1];
  return {
    mesAtual: resumoDoMes(transacoes, atual, fuso),
    mesFechado: fechado,
    mesFechadoAnterior: anterior,
    saldoConsolidado: posicao.saldoContas,
    obrigacoes: posicao.obrigacoes,
    investimentos: posicao.investimentos,
    patrimonio: posicao.saldoContas + posicao.investimentos - posicao.obrigacoes,
    despesasRecorrentesMensais: recorrentes,
    receitaMedia3m: receitaMedia,
    comprometimentoRenda: receitaMedia > 0 ? Math.round((recorrentes / receitaMedia) * 1000) / 1000 : null,
    capacidadeEconomiaMensal: resultadoMedio,
    evolucaoDespesas:
      anterior.despesas > 0 ? Math.round(((fechado.despesas - anterior.despesas) / anterior.despesas) * 1000) / 1000 : null,
    mesesComHistorico: comMovimento.length,
  };
}
