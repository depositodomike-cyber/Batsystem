// Barra lateral da Agenda: "Criar", minicalendário do mês e as agendas da
// pessoa ("Minhas agendas" e "Outras agendas"), com a caixa de visibilidade
// na cor de cada uma e o menu ⋮ com o que a conexão permite.

import { useState } from "react";
import { Link } from "react-router";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@heroicons/react/20/solid";
import { EllipsisVerticalIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

import type { AgendaCalendario, CapacidadesAgenda } from "@/services/api/googleConectores";
import { diasDoMes, mesmoDia } from "./datas";

const ITEM_MENU =
  "dark:text-dark-100 data-focus:bg-gray-100 dark:data-focus:bg-dark-600 flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-gray-700";
const PAINEL_MENU =
  "shadow-soft dark:border-dark-500 dark:bg-dark-700 z-70 min-w-48 rounded-xl border border-gray-200 bg-white p-1 outline-hidden";

function MiniCalendario({ selecionado, onEscolher }: { selecionado: Date; onEscolher: (d: Date) => void }) {
  const [mes, setMes] = useState(() => new Date(selecionado.getFullYear(), selecionado.getMonth(), 1));
  const hoje = new Date();
  const titulo = mes.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  return (
    <div className="px-1">
      <div className="flex items-center justify-between pb-1 pl-2">
        <span className="dark:text-dark-100 text-sm font-medium text-gray-800 first-letter:uppercase">{titulo}</span>
        <div className="flex">
          <button type="button" aria-label="Mês anterior" className="dark:hover:bg-dark-600 rounded-full p-1 hover:bg-gray-100" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))}>
            <ChevronLeftIcon className="dark:text-dark-200 size-4 text-gray-600" />
          </button>
          <button type="button" aria-label="Próximo mês" className="dark:hover:bg-dark-600 rounded-full p-1 hover:bg-gray-100" onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))}>
            <ChevronRightIcon className="dark:text-dark-200 size-4 text-gray-600" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center">
        {["D", "S", "T", "Q", "Q", "S", "S"].map((l, i) => (
          <span key={i} className="dark:text-dark-300 py-1 text-[10px] font-medium text-gray-500">
            {l}
          </span>
        ))}
        {diasDoMes(mes).map((d) => {
          const ehHoje = mesmoDia(d, hoje);
          const ehSel = mesmoDia(d, selecionado);
          return (
            <button
              key={d.toISOString()}
              type="button"
              onClick={() => onEscolher(d)}
              className={clsx(
                "mx-auto flex size-7 items-center justify-center rounded-full text-[11px]",
                ehHoje
                  ? "bg-primary-600 dark:bg-primary-500 text-white"
                  : ehSel
                    ? "bg-primary-100 text-primary-700 dark:bg-primary-500/25 dark:text-primary-200"
                    : d.getMonth() !== mes.getMonth()
                      ? "dark:text-dark-400 dark:hover:bg-dark-600 text-gray-400 hover:bg-gray-100"
                      : "dark:text-dark-100 dark:hover:bg-dark-600 text-gray-700 hover:bg-gray-100",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ItemAgenda({
  agenda,
  visivel,
  capacidades,
  onAlternar,
  onSoEsta,
  onConfigurar,
  onOcultar,
}: {
  agenda: AgendaCalendario;
  visivel: boolean;
  capacidades: CapacidadesAgenda;
  onAlternar: () => void;
  onSoEsta: () => void;
  onConfigurar: () => void;
  onOcultar: () => void;
}) {
  const configuravel = capacidades.lista || (capacidades.criarAgendas && agenda.criadaPeloOracle);
  return (
    <li className="group dark:hover:bg-dark-600 flex items-center gap-2 rounded-lg py-1 pr-1 pl-2 hover:bg-gray-100">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
        <input type="checkbox" className="sr-only" checked={visivel} onChange={onAlternar} />
        <span
          aria-hidden
          className="flex size-4.5 shrink-0 items-center justify-center rounded-[4px] border-2"
          style={{ borderColor: agenda.cor, backgroundColor: visivel ? agenda.cor : "transparent" }}
        >
          {visivel && (
            <svg viewBox="0 0 16 16" className="size-3 text-white" fill="none" stroke="currentColor" strokeWidth={2.5}>
              <path d="M3 8.5l3 3 7-7" />
            </svg>
          )}
        </span>
        <span className="dark:text-dark-100 truncate text-sm text-gray-700" title={agenda.nome}>
          {agenda.nome}
        </span>
      </label>
      <Menu>
        <MenuButton
          aria-label={`Opções de ${agenda.nome}`}
          className="dark:hover:bg-dark-500 rounded-full p-1 opacity-0 group-hover:opacity-100 hover:bg-gray-200 focus:opacity-100 data-open:opacity-100"
        >
          <EllipsisVerticalIcon className="dark:text-dark-200 size-4 text-gray-600" />
        </MenuButton>
        <MenuItems anchor="bottom start" className={PAINEL_MENU}>
          <MenuItem>
            <button type="button" className={ITEM_MENU} onClick={onSoEsta}>
              Exibir somente esta
            </button>
          </MenuItem>
          {configuravel && (
            <MenuItem>
              <button type="button" className={ITEM_MENU} onClick={onConfigurar}>
                Configurações e cor
              </button>
            </MenuItem>
          )}
          {capacidades.lista && !agenda.primaria && (
            <MenuItem>
              <button type="button" className={ITEM_MENU} onClick={onOcultar}>
                Ocultar da lista
              </button>
            </MenuItem>
          )}
        </MenuItems>
      </Menu>
    </li>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const [aberta, setAberta] = useState(true);
  return (
    <div>
      <button
        type="button"
        onClick={() => setAberta(!aberta)}
        className="dark:text-dark-100 dark:hover:bg-dark-600 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-100"
      >
        {titulo}
        <ChevronDownIcon className={clsx("size-4 transition-transform", !aberta && "-rotate-90")} />
      </button>
      {aberta && <ul className="mt-0.5">{children}</ul>}
    </div>
  );
}

export function AgendaLateral({
  data,
  calendarios,
  ocultas,
  capacidades,
  conectoresPath,
  onEscolherDia,
  onCriarEvento,
  onCriarAgenda,
  onAlternar,
  onSoEsta,
  onConfigurar,
  onOcultar,
}: {
  data: Date;
  calendarios: AgendaCalendario[];
  ocultas: Set<string>;
  capacidades: CapacidadesAgenda;
  conectoresPath: string;
  onEscolherDia: (d: Date) => void;
  onCriarEvento: () => void;
  onCriarAgenda: () => void;
  onAlternar: (id: string) => void;
  onSoEsta: (id: string) => void;
  onConfigurar: (a: AgendaCalendario) => void;
  onOcultar: (a: AgendaCalendario) => void;
}) {
  const minhas = calendarios.filter((c) => c.acesso === "owner");
  const outras = calendarios.filter((c) => c.acesso !== "owner");
  const faltaEscopo = !capacidades.eventos || !capacidades.criarAgendas || !capacidades.lista;
  const podeCriarAlgo = capacidades.eventos || capacidades.criarAgendas;

  const item = (a: AgendaCalendario) => (
    <ItemAgenda
      key={a.id}
      agenda={a}
      visivel={!ocultas.has(a.id)}
      capacidades={capacidades}
      onAlternar={() => onAlternar(a.id)}
      onSoEsta={() => onSoEsta(a.id)}
      onConfigurar={() => onConfigurar(a)}
      onOcultar={() => onOcultar(a)}
    />
  );

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-3 pt-1 pb-4">
      {podeCriarAlgo && (
        <Menu>
          <MenuButton className="shadow-soft dark:bg-dark-600 dark:text-dark-50 dark:hover:bg-dark-500 flex w-fit items-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-sm font-medium text-gray-800 ring-1 ring-gray-200 hover:bg-gray-50 dark:ring-0">
            <PlusIcon className="size-6" />
            Criar
            <ChevronDownIcon className="size-4" />
          </MenuButton>
          <MenuItems anchor="bottom start" className={PAINEL_MENU}>
            {capacidades.eventos && (
              <MenuItem>
                <button type="button" className={ITEM_MENU} onClick={onCriarEvento}>
                  Evento
                </button>
              </MenuItem>
            )}
            {capacidades.criarAgendas && (
              <MenuItem>
                <button type="button" className={ITEM_MENU} onClick={onCriarAgenda}>
                  Agenda
                </button>
              </MenuItem>
            )}
          </MenuItems>
        </Menu>
      )}

      {/* key: acompanha o mês da grade principal ao navegar. */}
      <MiniCalendario key={`${data.getFullYear()}-${data.getMonth()}`} selecionado={data} onEscolher={onEscolherDia} />

      {faltaEscopo && (
        <div className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <ExclamationTriangleIcon className="size-4 shrink-0" />
          <p>
            {!capacidades.eventos
              ? "Sua conexão só permite ver a agenda."
              : "Criar agendas e mudar cores precisa de uma permissão nova."}{" "}
            <Link to={conectoresPath} className="font-medium underline">
              Reconecte o Google Calendar
            </Link>{" "}
            para liberar.
          </p>
        </div>
      )}

      {minhas.length > 0 && <Secao titulo="Minhas agendas">{minhas.map(item)}</Secao>}
      {outras.length > 0 && <Secao titulo="Outras agendas">{outras.map(item)}</Secao>}
    </div>
  );
}
