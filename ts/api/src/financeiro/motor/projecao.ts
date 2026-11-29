// Projeção de saldo (7/15/30/90 dias). É uma estimativa com premissas
// explícitas, nunca uma garantia: saldo atual + recorrências previstas na
// janela + gasto variável médio diário. Receitas avulsas não entram
// (premissa conservadora).
import type { TransacaoMotor } from '../tipos';
import { chaveDescricao, DIA_MS } from './comum';
import { ocorrenciasNaJanela, type Recorrencia } from './recorrencia';

export const HORIZONTES = [7, 15, 30, 90] as const;
const JANELA_VARIAVEL_DIAS = 90;

export interface Projecao {
  horizonteDias: number;
  saldoInicial: number;
  saldoProjetado: number;
  entradasPrevistas: number;
  saidasRecorrentes: number;
  saidasVariaveis: number;
  faturasAVencer: number;
  confianca: number;
  premissas: string[];
}

export function projetar(
  saldoInicialCentavos: number,
  transacoes: readonly TransacaoMotor[],
  recorrencias: readonly Recorrencia[],
  hoje: Date,
  horizonteDias: number,
  /** Faturas de cartão em aberto (já gastas, ainda não pagas). */
  faturas: readonly { vencimento: Date; totalCentavos: number }[] = [],
): Projecao {
  const ate = new Date(hoje.getTime() + horizonteDias * DIA_MS);
  let entradas = 0;
  let saidasRec = 0;
  for (const r of recorrencias) {
    const n = ocorrenciasNaJanela(r, hoje, ate).length;
    if (!n) continue;
    if (r.valorMedioCentavos > 0) entradas += r.valorMedioCentavos * n;
    else saidasRec += -r.valorMedioCentavos * n;
  }

  // Gasto variável: despesas confirmadas dos últimos 90 dias fora das séries recorrentes.
  const inicio = hoje.getTime() - JANELA_VARIAVEL_DIAS * DIA_MS;
  const chavesRec = new Set(recorrencias.map((r) => r.chave.split(':')[1]).filter(Boolean));
  const despesas = transacoes.filter(
    (t) => t.tipo === 'despesa' && t.status === 'confirmada' && t.data.getTime() >= inicio && t.data.getTime() <= hoje.getTime(),
  );
  const primeira = despesas.reduce((m, t) => Math.min(m, t.data.getTime()), hoje.getTime());
  const diasObservados = Math.max(1, Math.min(JANELA_VARIAVEL_DIAS, Math.round((hoje.getTime() - primeira) / DIA_MS)));
  const variavel = despesas
    .filter((t) => !t.totalParcelas && !chavesRec.has(chaveDescricao(t.descricaoNormalizada)))
    .reduce((a, t) => a - t.valorCentavos, 0);
  const porDia = Math.max(0, variavel / diasObservados);
  const saidasVar = Math.round(porDia * horizonteDias);
  const faturasNaJanela = faturas
    .filter((f) => f.totalCentavos > 0 && f.vencimento.getTime() <= ate.getTime())
    .reduce((a, f) => a + f.totalCentavos, 0);

  const historico = Math.min(1, diasObservados / JANELA_VARIAVEL_DIAS);
  const regularidade = recorrencias.length
    ? recorrencias.reduce((a, r) => a + r.confianca, 0) / recorrencias.length
    : 0.5;
  const confianca = Math.max(0.1, Math.min(0.9, 0.25 + 0.45 * historico + 0.2 * regularidade - 0.15 * (horizonteDias / 90)));

  return {
    horizonteDias,
    saldoInicial: saldoInicialCentavos,
    saldoProjetado: saldoInicialCentavos + entradas - saidasRec - saidasVar - faturasNaJanela,
    entradasPrevistas: entradas,
    saidasRecorrentes: saidasRec,
    saidasVariaveis: saidasVar,
    faturasAVencer: faturasNaJanela,
    confianca: Math.round(confianca * 100) / 100,
    premissas: [
      'Parte do saldo atual das contas (sem cartões e sem investimentos).',
      `Inclui ${recorrencias.length} recorrência(s) detectada(s) com as datas previstas na janela.`,
      `Gasto variável médio de ${diasObservados} dia(s) observados, fora das recorrências e parcelas.`,
      'Receitas avulsas (não recorrentes) não entram na projeção.',
      'Faturas de cartão em aberto saem do saldo no vencimento; compras futuras no cartão entram no gasto variável.',
    ],
  };
}
