// ----------------------------------------------------------------------
// Prazos das tarefas — funções puras (sem React, sem storage), para que o
// quadro, os avisos e o Resumo Matinal calculem tudo do mesmo jeito.
//
// Regras do produto:
//   • tarefa criada sem prazo vence às 23:00 do dia em que foi criada;
//   • tarefa ligada a um evento da agenda vence quando o evento termina;
//   • recorrência gera a próxima ocorrência a partir do prazo anterior.
//
// `dueDate` volta do localStorage como texto (JSON), por isso tudo aqui
// passa por `comoData`.
// ----------------------------------------------------------------------

export type Recorrencia = "diaria" | "dias-uteis" | "semanal" | "mensal";

export const RECORRENCIA_OPCOES: { label: string; value: Recorrencia }[] = [
  { label: "Diária", value: "diaria" },
  { label: "Dias úteis", value: "dias-uteis" },
  { label: "Semanal", value: "semanal" },
  { label: "Mensal", value: "mensal" },
];

export const RECORRENCIA_ROTULO: Record<Recorrencia, string> = {
  diaria: "Diária",
  "dias-uteis": "Dias úteis",
  semanal: "Semanal",
  mensal: "Mensal",
};

/** Hora do prazo padrão (e do prazo quando só o dia é escolhido). */
export const HORA_PADRAO = 23;

/** Converte Date | string | número em Date válida, ou null. */
export function comoData(v: unknown): Date | null {
  if (v == null || v === "") return null;
  const d = v instanceof Date ? new Date(v.getTime()) : new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 23:00 do mesmo dia de `agora`. */
export function prazoPadrao(agora: Date = new Date()): Date {
  const d = new Date(agora.getTime());
  d.setHours(HORA_PADRAO, 0, 0, 0);
  return d;
}

/** Próximo prazo de uma tarefa recorrente, a partir do prazo anterior. */
export function proximoPrazo(prazo: Date, recorrencia: Recorrencia): Date {
  const d = new Date(prazo.getTime());
  switch (recorrencia) {
    case "diaria":
      d.setDate(d.getDate() + 1);
      break;
    case "dias-uteis":
      do {
        d.setDate(d.getDate() + 1);
      } while (d.getDay() === 0 || d.getDay() === 6);
      break;
    case "semanal":
      d.setDate(d.getDate() + 7);
      break;
    case "mensal": {
      // 31/jan → 28 ou 29/fev, não 3/mar.
      const dia = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(dia, ultimo));
      break;
    }
  }
  return d;
}

/**
 * Próximo prazo que ainda não passou. Se a tarefa recorrente foi concluída
 * com atraso, a cópia não deve nascer já vencida.
 */
export function proximoPrazoFuturo(
  prazo: Date,
  recorrencia: Recorrencia,
  agora: Date = new Date(),
): Date {
  let d = proximoPrazo(prazo, recorrencia);
  for (let i = 0; i < 400 && d.getTime() <= agora.getTime(); i++) {
    d = proximoPrazo(d, recorrencia);
  }
  return d;
}

/** Dados mínimos de um evento para virar prazo. */
export interface EventoPrazo {
  fim: string;
  diaInteiro?: boolean;
}

/**
 * Prazo vindo de um evento: o fim do evento. No Google, evento de dia
 * inteiro termina às 00:00 do dia SEGUINTE — vira 23:00 do último dia.
 */
export function prazoDoEvento(evento: EventoPrazo): Date | null {
  const fim = comoData(evento.fim);
  if (!fim) return null;
  if (!evento.diaInteiro) return fim;
  const d = new Date(fim.getTime());
  d.setDate(d.getDate() - 1);
  d.setHours(HORA_PADRAO, 0, 0, 0);
  return d;
}

/** Quando o usuário escolhe só o dia (hora 00:00), o prazo vai para 23:00. */
export function ajustarHoraPadrao(d: Date): Date {
  if (d.getHours() !== 0 || d.getMinutes() !== 0) return d;
  const r = new Date(d.getTime());
  r.setHours(HORA_PADRAO, 0, 0, 0);
  return r;
}

export function estaVencida(
  dueDate: unknown,
  agora: Date = new Date(),
): boolean {
  const d = comoData(dueDate);
  return !!d && d.getTime() <= agora.getTime();
}

function mesmoDia(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const MESES = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

/** "hoje 23:00", "amanhã 18:30", "ontem 23:00" ou "27 nov 23:00". */
export function rotuloPrazo(dueDate: unknown, agora: Date = new Date()): string {
  const d = comoData(dueDate);
  if (!d) return "";
  const hora = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const amanha = new Date(agora.getTime());
  amanha.setDate(amanha.getDate() + 1);
  const ontem = new Date(agora.getTime());
  ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, agora)) return `hoje ${hora}`;
  if (mesmoDia(d, amanha)) return `amanhã ${hora}`;
  if (mesmoDia(d, ontem)) return `ontem ${hora}`;
  const ano = d.getFullYear() !== agora.getFullYear() ? ` ${d.getFullYear()}` : "";
  return `${d.getDate()} ${MESES[d.getMonth()]}${ano} ${hora}`;
}

/** Vence hoje (ainda não venceu) — para o Resumo Matinal. */
export function venceHoje(dueDate: unknown, agora: Date = new Date()): boolean {
  const d = comoData(dueDate);
  return !!d && mesmoDia(d, agora) && d.getTime() > agora.getTime();
}
