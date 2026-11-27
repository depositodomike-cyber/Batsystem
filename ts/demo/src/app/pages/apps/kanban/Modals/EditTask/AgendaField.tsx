// Import Dependencies
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  Combobox,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
} from "@headlessui/react";
import {
  ArrowTopRightOnSquareIcon,
  CalendarDaysIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

// Local Imports
import {
  getProductCodeFromPath,
  userSettingsPath,
} from "@/app/navigation/ceoOs";
import type { AgendaEvento } from "@/services/api/googleConectores";
import type { TarefaAgenda } from "../../data";
import {
  eventoParaTarefa,
  rotuloEvento,
  useEventosAgenda,
} from "../../agendaTarefa";

// ----------------------------------------------------------------------
// Evento do Google Calendar ligado à tarefa. Com evento ligado, o prazo da
// tarefa passa a ser o fim do evento (quem aplica é o formulário).
// ----------------------------------------------------------------------

export function AgendaField({
  value,
  onChange,
}: {
  value?: TarefaAgenda;
  onChange: (v: TarefaAgenda | undefined) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const estado = useEventosAgenda(aberto || !value);
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");

  const eventos = useMemo(() => {
    if (estado.tipo !== "ok") return [];
    const t = query.trim().toLowerCase();
    return t
      ? estado.eventos.filter((e) => e.titulo.toLowerCase().includes(t))
      : estado.eventos;
  }, [estado, query]);

  return (
    <div>
      <span>Agenda:</span>

      {value ? (
        <div className="dark:border-dark-450 mt-1.5 flex items-center gap-3 rounded-lg border border-gray-300 px-3 py-2">
          <CalendarDaysIcon className="text-primary-600 dark:text-primary-400 size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="dark:text-dark-100 truncate text-sm font-medium text-gray-800">
              {value.titulo}
            </p>
            <p className="dark:text-dark-300 text-xs text-gray-400">
              {rotuloEvento(value)}
            </p>
          </div>
          {value.link && (
            <a
              href={value.link}
              target="_blank"
              rel="noreferrer"
              className="dark:hover:bg-dark-600 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              aria-label="Abrir no Google Calendar"
              title="Abrir no Google Calendar"
            >
              <ArrowTopRightOnSquareIcon className="size-4" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="dark:hover:bg-dark-600 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            aria-label="Desvincular evento"
            title="Desvincular"
          >
            <XMarkIcon className="size-4" />
          </button>
        </div>
      ) : estado.tipo === "nao-conectado" ? (
        <p className="dark:border-dark-450 dark:text-dark-300 mt-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs text-gray-500">
          Conecte o Google Calendar em{" "}
          <Link
            to={userSettingsPath(getProductCodeFromPath(pathname), "conectores")}
            className="text-primary-600 dark:text-primary-400 font-medium hover:underline"
          >
            Conectores
          </Link>{" "}
          para ligar tarefas a eventos.
        </p>
      ) : (
        <Combobox
          value={null as AgendaEvento | null}
          onChange={(e: AgendaEvento | null) => {
            if (e) onChange(eventoParaTarefa(e));
            setQuery("");
          }}
          onClose={() => {
            setQuery("");
            setAberto(false);
          }}
          immediate
        >
          <div className="relative mt-1.5">
            <ComboboxInput
              className="form-input dark:border-dark-450 dark:text-dark-100 dark:placeholder:text-dark-300 dark:hover:border-dark-400 focus:border-primary-600 dark:focus:border-primary-500 w-full rounded-lg border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 hover:border-gray-400"
              placeholder="Ligar a um evento da agenda…"
              autoComplete="off"
              onFocus={() => setAberto(true)}
              onChange={(e) => setQuery(e.target.value)}
              value={query}
            />
            <ComboboxOptions className="dark:border-dark-500 dark:bg-dark-700 absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-300 bg-white py-1 shadow-lg shadow-gray-200/50 outline-hidden dark:shadow-none">
              {estado.tipo === "carregando" ? (
                <p className="dark:text-dark-300 px-4 py-2 text-sm text-gray-400">
                  Lendo a agenda…
                </p>
              ) : estado.tipo === "erro" ? (
                <p className="text-error px-4 py-2 text-sm">{estado.mensagem}</p>
              ) : eventos.length === 0 ? (
                <p className="dark:text-dark-300 px-4 py-2 text-sm text-gray-400">
                  Nenhum evento nos próximos 30 dias
                  {query ? ` com “${query}”` : ""}.
                </p>
              ) : (
                eventos.map((e) => (
                  <ComboboxOption
                    key={`${e.calendarioId ?? ""}-${e.id}`}
                    value={e}
                    className={({ active }) =>
                      clsx(
                        "cursor-pointer px-4 py-2 outline-hidden select-none",
                        active && "dark:bg-dark-600 bg-gray-100",
                      )
                    }
                  >
                    <p className="dark:text-dark-100 truncate text-sm text-gray-800">
                      {e.titulo}
                    </p>
                    <p className="dark:text-dark-300 text-xs text-gray-400">
                      {rotuloEvento(e)}
                    </p>
                  </ComboboxOption>
                ))
              )}
            </ComboboxOptions>
          </div>
        </Combobox>
      )}
    </div>
  );
}
