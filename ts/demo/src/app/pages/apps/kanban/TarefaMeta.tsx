// ----------------------------------------------------------------------
// Indicadores de uma tarefa — prazo, recorrência e evento ligado. Os mesmos
// no cartão do Kanban e na visão Lista.
// ----------------------------------------------------------------------

import clsx from "clsx";
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  ClockIcon,
} from "@heroicons/react/24/outline";

import type { Task } from "./data";
import { estaVencida, RECORRENCIA_ROTULO, rotuloPrazo } from "./prazos";

export function TarefaMeta({
  task,
  concluida = false,
  className,
}: {
  task: Task;
  /** Na etapa Concluído o prazo não fica vermelho. */
  concluida?: boolean;
  className?: string;
}) {
  const vencida = !concluida && estaVencida(task.dueDate);
  const prazo = rotuloPrazo(task.dueDate);
  if (!prazo && !task.recorrencia && !task.agenda) return null;

  return (
    <span
      className={clsx(
        "text-tiny-plus flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
        className,
      )}
    >
      {prazo && (
        <span
          className={clsx(
            "flex items-center gap-1 font-medium",
            vencida
              ? "text-error dark:text-error-light"
              : "dark:text-dark-300 text-gray-500",
          )}
          title={vencida ? "Prazo encerrado" : "Prazo"}
        >
          <ClockIcon className="size-3.5" />
          {prazo}
        </span>
      )}
      {task.recorrencia && (
        <span
          className="dark:text-dark-300 flex items-center gap-1 text-gray-500"
          title={`Repete: ${RECORRENCIA_ROTULO[task.recorrencia]}`}
        >
          <ArrowPathIcon className="size-3.5" />
          {RECORRENCIA_ROTULO[task.recorrencia]}
        </span>
      )}
      {task.agenda && (
        <span
          className="text-primary-600 dark:text-primary-400 flex min-w-0 items-center gap-1"
          title={`Evento: ${task.agenda.titulo}`}
        >
          <CalendarDaysIcon className="size-3.5 shrink-0" />
          <span className="truncate">{task.agenda.titulo}</span>
        </span>
      )}
    </span>
  );
}
