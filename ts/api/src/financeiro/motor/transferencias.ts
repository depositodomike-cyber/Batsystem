// Tipo da movimentação e transferências entre contas próprias. Transferência
// interna e pagamento de fatura NÃO são receita nem despesa: contá-los
// dobraria os gastos (a compra no cartão já é a despesa).
import type { TipoConta, TipoTransacao, TransacaoMotor } from '../tipos';
import { DIA_MS } from './comum';

const PAGAMENTO_FATURA_BANCO = /\b(pagamento|pagto|pgto|pag)\b.*\b(fatura|cartao)\b|\bfatura cartao\b|\bpag fat\b/;
const PAGAMENTO_NO_CARTAO = /\b(pagamento|pagto|pgto|pag)\b/;
const INVESTIMENTO = /\b(aplicacao|aplic|resgate|cdb|lci|lca|tesouro|poupanca|invest)\w*/;

/** Tipo inicial de uma transação, só com o que ela mesma diz. */
export function classificarTipo(tipoConta: TipoConta, valorCentavos: number, normalizada: string): TipoTransacao {
  if (tipoConta === 'cartao_credito') {
    // No cartão, crédito com "pagamento" é a quitação da fatura; o resto
    // (inclusive estorno, positivo) é despesa — o estorno abate o gasto.
    return valorCentavos > 0 && PAGAMENTO_NO_CARTAO.test(normalizada) ? 'pagamento_fatura' : 'despesa';
  }
  if (valorCentavos < 0 && PAGAMENTO_FATURA_BANCO.test(normalizada)) return 'pagamento_fatura';
  if (INVESTIMENTO.test(normalizada)) return 'transferencia_interna';
  return valorCentavos >= 0 ? 'receita' : 'despesa';
}

/**
 * Pares de mesmo valor e sinal oposto entre DUAS contas próprias (não
 * cartão), com até 2 dias de diferença: é dinheiro mudando de bolso. Devolve
 * os ids que viram `transferencia_interna`. Cada transação entra em um par só.
 */
export function detectarTransferencias(transacoes: readonly TransacaoMotor[], janelaDias = 2): Set<string> {
  const candidatas = transacoes
    .filter(
      (t) =>
        t.status !== 'removida' &&
        t.tipoConta !== 'cartao_credito' &&
        (t.tipo === 'receita' || t.tipo === 'despesa') &&
        t.valorCentavos !== 0,
    )
    .sort((a, b) => a.data.getTime() - b.data.getTime());
  const saidas = candidatas.filter((t) => t.valorCentavos < 0);
  const entradas = candidatas.filter((t) => t.valorCentavos > 0);
  const usadas = new Set<string>();
  for (const s of saidas) {
    let melhor: TransacaoMotor | undefined;
    let menorDist = Infinity;
    for (const e of entradas) {
      if (usadas.has(e.id) || e.contaId === s.contaId || e.valorCentavos !== -s.valorCentavos) continue;
      const dist = Math.abs(e.data.getTime() - s.data.getTime());
      if (dist <= janelaDias * DIA_MS && dist < menorDist) {
        melhor = e;
        menorDist = dist;
      }
    }
    if (melhor) {
      usadas.add(melhor.id);
      usadas.add(s.id);
    }
  }
  return usadas;
}
