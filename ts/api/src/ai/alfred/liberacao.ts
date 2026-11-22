// Liberação de dados sensíveis POR PERGUNTA (política "perguntar" do Alfred
// Free). O usuário confirma na interface; o controller roda o pedido dentro
// deste contexto, e todas as chamadas de IA daquele pedido (inclusive as que
// rodam em segundo plano a partir dele, como o título da conversa) enxergam a
// liberação. Fora do contexto, nada é liberado.

import { AsyncLocalStorage } from 'node:async_hooks';

interface Liberacao {
  sensivel: boolean;
}

const armazenamento = new AsyncLocalStorage<Liberacao>();

/** Roda `fn` com (ou sem) a liberação de dados sensíveis deste pedido. */
export function comLiberacao<T>(sensivel: boolean, fn: () => T): T {
  return armazenamento.run({ sensivel }, fn);
}

/** O pedido atual foi liberado pelo usuário para dados sensíveis? */
export function sensivelLiberado(): boolean {
  return armazenamento.getStore()?.sensivel === true;
}
