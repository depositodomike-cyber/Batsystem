// Grade de horários (visões Dia e Semana): cabeçalho com o dia da semana e o
// número (hoje em destaque), faixa de eventos de dia inteiro, uma linha por
// hora, a linha vermelha do "agora" e os eventos posicionados pelo horário.
// Clicar num horário vazio abre a criação já com aquele intervalo.

import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";

import type { AgendaEvento } from "@/services/api/googleConectores";
import {
  ehFaixaDoTopo,
  eventoNoDia,
  fmtHora,
  mesmoDia,
  nomeDiaCurto,
  posicionarNoDia,
} from "./datas";
import { corDoEvento, estiloBloco } from "./cores";

const ALTURA_HORA = 48;
const HORAS = Array.from({ length: 24 }, (_, i) => i);

function rotuloHora(h: number): string {
  return h === 0 ? "" : `${String(h).padStart(2, "0")}:00`;
}

export function GradeHorarios({
  dias,
  eventos,
  podeCriar,
  onAbrirEvento,
  onCriar,
  onIrParaDia,
}: {
  dias: Date[];
  eventos: AgendaEvento[];
  podeCriar: boolean;
  onAbrirEvento: (e: AgendaEvento, alvo: HTMLElement) => void;
  onCriar: (inicio: Date, fim: Date, diaInteiro?: boolean) => void;
  onIrParaDia: (d: Date) => void;
}) {
  const rolagem = useRef<HTMLDivElement>(null);
  const [agora, setAgora] = useState(() => new Date());

  // A linha do agora anda a cada minuto.
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Abre rolado perto das 7h (ou uma hora antes do agora, se hoje está na tela).
  useEffect(() => {
    const el = rolagem.current;
    if (!el) return;
    const hoje = dias.some((d) => mesmoDia(d, new Date()));
    const hora = hoje ? Math.max(0, new Date().getHours() - 1) : 7;
    el.scrollTop = hora * ALTURA_HORA;
    // Só ao trocar de período.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dias[0]?.getTime(), dias.length]);

  const topo = useMemo(
    () => dias.map((d) => eventos.filter((e) => ehFaixaDoTopo(e) && eventoNoDia(e, d))),
    [dias, eventos],
  );
  const porDia = useMemo(
    () =>
      dias.map((d) =>
        posicionarNoDia(
          eventos.filter((e) => !ehFaixaDoTopo(e) && eventoNoDia(e, d)),
          d,
        ),
      ),
    [dias, eventos],
  );
  const temTopo = topo.some((t) => t.length > 0);
  const colunas = `56px repeat(${dias.length}, minmax(0, 1fr))`;

  const criarNoHorario = (dia: Date, ev: React.MouseEvent<HTMLDivElement>) => {
    if (!podeCriar) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const minutos = Math.floor(((ev.clientY - rect.top) / ALTURA_HORA) * 2) * 30;
    const inicio = new Date(dia);
    inicio.setHours(0, minutos, 0, 0);
    onCriar(inicio, new Date(inicio.getTime() + 60 * 60000));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Cabeçalho dos dias */}
      <div className="dark:border-dark-500 grid shrink-0 border-b border-gray-200 pr-2" style={{ gridTemplateColumns: colunas }}>
        <div className="dark:text-dark-300 flex items-end justify-end pr-2 pb-1 text-[10px] text-gray-400">
          GMT{-new Date().getTimezoneOffset() / 60 >= 0 ? "+" : ""}
          {-new Date().getTimezoneOffset() / 60}
        </div>
        {dias.map((d, i) => {
          const hoje = mesmoDia(d, agora);
          return (
            <div key={i} className="flex flex-col items-center py-2">
              <span
                className={clsx(
                  "text-[11px] font-medium tracking-wide",
                  hoje ? "text-primary-600 dark:text-primary-400" : "dark:text-dark-300 text-gray-500",
                )}
              >
                {nomeDiaCurto(d)}.
              </span>
              <button
                type="button"
                onClick={() => onIrParaDia(d)}
                className={clsx(
                  "mt-0.5 flex size-11 items-center justify-center rounded-full text-2xl transition-colors",
                  hoje
                    ? "bg-primary-600 dark:bg-primary-500 text-white"
                    : "dark:text-dark-100 dark:hover:bg-dark-600 text-gray-800 hover:bg-gray-100",
                )}
                aria-label={d.toLocaleDateString("pt-BR", { dateStyle: "full" })}
              >
                {d.getDate()}
              </button>
            </div>
          );
        })}
      </div>

      {/* Dia inteiro / vários dias */}
      {temTopo && (
        <div className="dark:border-dark-500 grid shrink-0 border-b border-gray-200 pr-2" style={{ gridTemplateColumns: colunas }}>
          <div />
          {topo.map((lista, i) => (
            <div
              key={i}
              className="dark:border-dark-500 min-h-7 space-y-0.5 border-l border-gray-200 p-0.5"
              onDoubleClick={() => podeCriar && onCriar(dias[i], dias[i], true)}
            >
              {lista.map((e) => (
                <button
                  key={`${e.calendarioId}-${e.id}`}
                  type="button"
                  onClick={(ev) => onAbrirEvento(e, ev.currentTarget)}
                  className="block w-full truncate rounded px-1.5 py-0.5 text-left text-xs font-medium"
                  style={estiloBloco(corDoEvento(e), e.minhaResposta)}
                >
                  {e.titulo}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Horas */}
      <div ref={rolagem} className="min-h-0 flex-1 overflow-y-auto">
        <div className="relative grid" style={{ gridTemplateColumns: colunas, height: 24 * ALTURA_HORA }}>
          <div className="relative">
            {HORAS.map((h) => (
              <div
                key={h}
                className="dark:text-dark-300 absolute right-2 -translate-y-1/2 text-[10px] text-gray-400"
                style={{ top: h * ALTURA_HORA }}
              >
                {rotuloHora(h)}
              </div>
            ))}
          </div>
          {dias.map((d, i) => (
            <div
              key={i}
              className={clsx(
                "dark:border-dark-500 relative border-l border-gray-200",
                podeCriar && "cursor-pointer",
              )}
              onClick={(ev) => {
                if (ev.target === ev.currentTarget) criarNoHorario(d, ev);
              }}
            >
              {HORAS.map((h) => (
                <div
                  key={h}
                  className="dark:border-dark-600 pointer-events-none absolute inset-x-0 border-t border-gray-100"
                  style={{ top: h * ALTURA_HORA }}
                />
              ))}

              {porDia[i].map((p) => {
                const cor = corDoEvento(p.evento);
                const altura = ((p.fimMin - p.inicioMin) / 60) * ALTURA_HORA;
                const curto = altura < 36;
                return (
                  <button
                    key={`${p.evento.calendarioId}-${p.evento.id}`}
                    type="button"
                    onClick={(ev) => onAbrirEvento(p.evento, ev.currentTarget)}
                    className="absolute overflow-hidden rounded-md px-1.5 py-0.5 text-left text-xs leading-tight shadow-xs ring-1 ring-white/70 hover:z-10 hover:shadow-md dark:ring-black/30"
                    style={{
                      top: (p.inicioMin / 60) * ALTURA_HORA,
                      height: altura - 2,
                      left: `calc(${(p.coluna / p.colunas) * 100}% + 2px)`,
                      width: `calc(${100 / p.colunas}% - 4px)`,
                      ...estiloBloco(cor, p.evento.minhaResposta),
                    }}
                  >
                    {curto ? (
                      <span className="block truncate">
                        <span className="font-medium">{p.evento.titulo}</span>, {fmtHora(p.evento.inicio)}
                      </span>
                    ) : (
                      <>
                        <span className="block truncate font-medium">{p.evento.titulo}</span>
                        <span className="block truncate opacity-90">
                          {fmtHora(p.evento.inicio)} – {fmtHora(p.evento.fim)}
                        </span>
                        {p.evento.local && altura > 60 && (
                          <span className="block truncate opacity-80">{p.evento.local}</span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}

              {mesmoDia(d, agora) && (
                <div
                  className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                  style={{ top: (agora.getHours() * 60 + agora.getMinutes()) * (ALTURA_HORA / 60) }}
                >
                  <span className="-ml-1.5 size-3 rounded-full bg-red-500" />
                  <span className="h-0.5 flex-1 bg-red-500" />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
