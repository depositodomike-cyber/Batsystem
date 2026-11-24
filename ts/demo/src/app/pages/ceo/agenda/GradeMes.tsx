// Visão Mês: 6 semanas × 7 dias, até 3 eventos por dia e "+N mais".

import clsx from "clsx";

import type { AgendaEvento } from "@/services/api/googleConectores";
import { eventoNoDia, fmtHora, mesmoDia, nomeDiaCurto } from "./datas";
import { corDoEvento, estiloBloco } from "./cores";

const VISIVEIS = 3;

export function GradeMes({
  dias,
  mes,
  eventos,
  podeCriar,
  onAbrirEvento,
  onCriar,
  onIrParaDia,
}: {
  dias: Date[];
  mes: number;
  eventos: AgendaEvento[];
  podeCriar: boolean;
  onAbrirEvento: (e: AgendaEvento, alvo: HTMLElement) => void;
  onCriar: (inicio: Date, fim: Date, diaInteiro?: boolean) => void;
  onIrParaDia: (d: Date) => void;
}) {
  const hoje = new Date();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="dark:border-dark-500 grid shrink-0 grid-cols-7 border-b border-gray-200">
        {dias.slice(0, 7).map((d) => (
          <div key={d.getDay()} className="dark:text-dark-300 py-2 text-center text-[11px] font-medium text-gray-500">
            {nomeDiaCurto(d)}.
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {dias.map((d) => {
          // Dia inteiro primeiro, como no Google Agenda.
          const doDia = eventos
            .filter((e) => eventoNoDia(e, d))
            .sort((a, b) => Number(b.diaInteiro) - Number(a.diaInteiro));
          const fora = d.getMonth() !== mes;
          return (
            <div
              key={d.toISOString()}
              className={clsx(
                "dark:border-dark-500 flex min-h-0 flex-col overflow-hidden border-r border-b border-gray-200 p-1",
                podeCriar && "cursor-pointer",
              )}
              onClick={(ev) => {
                if (ev.target !== ev.currentTarget || !podeCriar) return;
                const ini = new Date(d);
                ini.setHours(9, 0, 0, 0);
                onCriar(ini, new Date(ini.getTime() + 3600_000));
              }}
            >
              <button
                type="button"
                onClick={() => onIrParaDia(d)}
                className={clsx(
                  "mx-auto mb-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs",
                  mesmoDia(d, hoje)
                    ? "bg-primary-600 dark:bg-primary-500 text-white"
                    : fora
                      ? "dark:text-dark-400 text-gray-400"
                      : "dark:text-dark-100 dark:hover:bg-dark-600 text-gray-700 hover:bg-gray-100",
                )}
              >
                {d.getDate() === 1
                  ? `${d.getDate()} ${d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}`
                  : d.getDate()}
              </button>
              <div className="min-h-0 space-y-0.5">
                {doDia.slice(0, VISIVEIS).map((e) => {
                  const cor = corDoEvento(e);
                  const blocoCheio = e.diaInteiro;
                  return (
                    <button
                      key={`${e.calendarioId}-${e.id}`}
                      type="button"
                      onClick={(ev) => onAbrirEvento(e, ev.currentTarget)}
                      className="dark:hover:bg-dark-600 flex w-full items-center gap-1 truncate rounded px-1 py-px text-left text-[11px] hover:bg-gray-100"
                      style={blocoCheio ? estiloBloco(cor, e.minhaResposta) : undefined}
                    >
                      {!blocoCheio && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: cor }} />}
                      {!blocoCheio && (
                        <span className="dark:text-dark-300 shrink-0 text-gray-500">{fmtHora(e.inicio)}</span>
                      )}
                      <span className={clsx("truncate", !blocoCheio && "dark:text-dark-100 text-gray-800")}>
                        {e.titulo}
                      </span>
                    </button>
                  );
                })}
                {doDia.length > VISIVEIS && (
                  <button
                    type="button"
                    onClick={() => onIrParaDia(d)}
                    className="dark:text-dark-200 dark:hover:bg-dark-600 w-full rounded px-1 text-left text-[11px] font-medium text-gray-600 hover:bg-gray-100"
                  >
                    +{doDia.length - VISIVEIS} mais
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
