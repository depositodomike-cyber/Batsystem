// Visão Programação: os eventos da janela agrupados por dia, em lista.

import clsx from "clsx";

import type { AgendaEvento } from "@/services/api/googleConectores";
import { fmtHora, inicioDoDia, mesmoDia, nomeDiaCurto } from "./datas";
import { corDoEvento } from "./cores";

export function ListaAgenda({
  eventos,
  onAbrirEvento,
}: {
  eventos: AgendaEvento[];
  onAbrirEvento: (e: AgendaEvento, alvo: HTMLElement) => void;
}) {
  const grupos = new Map<number, AgendaEvento[]>();
  for (const e of eventos) {
    const k = inicioDoDia(new Date(e.inicio)).getTime();
    grupos.set(k, [...(grupos.get(k) ?? []), e]);
  }
  const hoje = new Date();

  if (grupos.size === 0) {
    return (
      <p className="dark:text-dark-300 py-16 text-center text-sm text-gray-500">
        Nenhum evento nos próximos 30 dias.
      </p>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-2 py-2 sm:px-4">
      {[...grupos.entries()].map(([k, lista]) => {
        const dia = new Date(k);
        const ehHoje = mesmoDia(dia, hoje);
        return (
          <div key={k} className="dark:border-dark-600 flex gap-4 border-b border-gray-100 py-2">
            <div className="flex w-24 shrink-0 items-start gap-2 pt-1">
              <span
                className={clsx(
                  "flex size-8 items-center justify-center rounded-full text-lg",
                  ehHoje ? "bg-primary-600 dark:bg-primary-500 text-white" : "dark:text-dark-100 text-gray-800",
                )}
              >
                {dia.getDate()}
              </span>
              <span
                className={clsx(
                  "pt-2 text-[11px] font-medium",
                  ehHoje ? "text-primary-600 dark:text-primary-400" : "dark:text-dark-300 text-gray-500",
                )}
              >
                {dia.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "").toUpperCase()}, {nomeDiaCurto(dia)}
              </span>
            </div>
            <ul className="min-w-0 flex-1">
              {lista.map((e) => (
                <li key={`${e.calendarioId}-${e.id}`}>
                  <button
                    type="button"
                    onClick={(ev) => onAbrirEvento(e, ev.currentTarget)}
                    className="dark:hover:bg-dark-600 flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-gray-100"
                  >
                    <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: corDoEvento(e) }} />
                    <span className="dark:text-dark-200 w-32 shrink-0 text-gray-600 tabular-nums">
                      {e.diaInteiro ? "Dia inteiro" : `${fmtHora(e.inicio)} – ${fmtHora(e.fim)}`}
                    </span>
                    <span
                      className={clsx(
                        "dark:text-dark-50 truncate font-medium text-gray-800",
                        e.minhaResposta === "declined" && "line-through opacity-60",
                      )}
                    >
                      {e.titulo}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
