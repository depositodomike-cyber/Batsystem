// Progresso de uma execução: o que separa uma investigação legítima e longa de
// um loop que gira em falso.
//
// - Progresso num turno = trouxe uma fonte nova OU fez alguma chamada que ainda
//   não tinha sido feita (mesma ferramenta + mesma entrada).
// - Limites com extensão: ao bater turnos/chamadas/tokens, se os dois últimos
//   turnos tiveram progresso, a execução ganha +50% (no máximo 2 vezes) e a
//   extensão fica registrada. Sem progresso, para como antes (turno só de
//   resposta). O teto de custo do Alfred continua valendo à parte.
// - Repetição sem progresso não interrompe: vira uma nota para o modelo
//   reavaliar o plano.
import type { Limites } from './executor.service';

export const MAX_EXTENSOES = 2;
const FATOR_EXTENSAO = 0.5;
/** A partir de quantas chamadas idênticas o modelo recebe a nota de repetição. */
export const REPETICOES_PARA_NOTA = 3;

export const NOTA_SEM_PROGRESSO =
  '\n\n(Nota do sistema: este passo não trouxe informação nova — as chamadas repetiram buscas já feitas. ' +
  'Reavalie o plano: responda com o que já tem ou mude a abordagem.)';

export function notaRepeticao(vezes: number): string {
  return (
    `\n\n(Nota do sistema: esta é a ${vezes}ª chamada idêntica nesta execução. ` +
    'O resultado não muda; use o que já tem ou mude a consulta.)'
  );
}

export interface EstadoProgresso {
  extensoes?: number;
  /** Progresso dos últimos turnos (true = houve), o mais recente no fim. */
  progresso?: boolean[];
}

/** Limites com as extensões já concedidas. */
export function limitesEfetivos(base: Limites, extensoes = 0): Limites {
  const f = 1 + FATOR_EXTENSAO * extensoes;
  return {
    ...base,
    maxTurnos: Math.round(base.maxTurnos * f),
    maxChamadas: Math.round(base.maxChamadas * f),
    orcamentoTokens: Math.round(base.orcamentoTokens * f),
  };
}

/** Registra o progresso de um turno (guarda só os últimos). */
export function registrarProgresso(e: EstadoProgresso, houve: boolean): void {
  e.progresso = [...(e.progresso ?? []), houve].slice(-3);
}

/** Os dois últimos turnos tiveram progresso e ainda há extensão disponível? */
export function podeEstender(e: EstadoProgresso): boolean {
  const ultimos = (e.progresso ?? []).slice(-2);
  return (e.extensoes ?? 0) < MAX_EXTENSOES && ultimos.length === 2 && ultimos.every(Boolean);
}
