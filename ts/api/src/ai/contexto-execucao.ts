// Contexto da EXECUÇÃO do orquestrador, propagado por AsyncLocalStorage (mesmo
// padrão de alfred/liberacao.ts).
//
// Uma execução faz chamadas de IA em vários lugares: roteador, planejador,
// turnos do executor, revisor de segurança e as chamadas internas das
// ferramentas (consultar_agente, buscar_web, geradores). Antes, só os turnos do
// executor levavam o `execucaoId`, e o resto do custo ficava solto. Com este
// contexto, o AiService atribui toda chamada feita "de dentro" de uma execução
// a ela — e ao agente/etapa que a originou — sem mudar a assinatura de nenhum
// chamador. Cada chamada é registrada uma única vez, na origem: os totais da
// execução são a soma desses registros, sem contagem dupla.

import { AsyncLocalStorage } from 'node:async_hooks';

export interface ContextoExecucao {
  execucaoId: string;
  /** Chave da etapa (ex.: `t2.1`) cuja ferramenta fez a chamada. */
  etapa?: string;
  /** Agente que está respondendo (id do agente consultado). */
  agente?: string;
  /** Quem delegou ao agente (o orquestrador, por padrão). */
  agentePai?: string;
}

const armazenamento = new AsyncLocalStorage<ContextoExecucao>();

/** Roda `fn` dentro do contexto de uma execução. */
export function comExecucao<T>(ctx: ContextoExecucao, fn: () => T): T {
  return armazenamento.run(ctx, fn);
}

/**
 * Roda `fn` com o contexto atual estendido (etapa, agente). Fora de uma
 * execução não há o que estender: `fn` roda como está.
 */
export function comDetalheExecucao<T>(
  extra: Omit<Partial<ContextoExecucao>, 'execucaoId'>,
  fn: () => T,
): T {
  const atual = armazenamento.getStore();
  if (!atual) return fn();
  return armazenamento.run({ ...atual, ...extra }, fn);
}

/** Contexto da execução em curso, se houver. */
export function execucaoAtual(): ContextoExecucao | undefined {
  return armazenamento.getStore();
}
