// Barra superior da Agenda: ☰, "Hoje", ‹ ›, título do período, busca,
// atualizar e o seletor Dia / Semana / Mês / Programação.

import { useState } from "react";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/20/solid";
import { ArrowPathIcon, Bars3Icon, MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

import { Button, Spinner } from "@/components/ui";
import { VISOES, type Visao } from "./datas";

export function AgendaBarra({
  titulo,
  visao,
  conta,
  busca,
  carregando,
  onMenu,
  onHoje,
  onAnterior,
  onProximo,
  onVisao,
  onBusca,
  onAtualizar,
}: {
  titulo: string;
  visao: Visao;
  conta: string | null;
  busca: string;
  carregando: boolean;
  onMenu: () => void;
  onHoje: () => void;
  onAnterior: () => void;
  onProximo: () => void;
  onVisao: (v: Visao) => void;
  onBusca: (t: string) => void;
  onAtualizar: () => void;
}) {
  const [buscando, setBuscando] = useState(!!busca);
  const rotuloVisao = VISOES.find((v) => v.id === visao)!.rotulo;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5 sm:px-4">
      <Button variant="flat" isIcon className="size-10 rounded-full" aria-label="Menu principal da agenda" onClick={onMenu}>
        <Bars3Icon className="size-5.5" />
      </Button>
      <div className="mr-2 hidden items-center gap-2 sm:flex">
        <span className="bg-primary-600 dark:bg-primary-500 flex size-8 items-center justify-center rounded-lg text-sm font-semibold text-white">
          {new Date().getDate()}
        </span>
        <span className="dark:text-dark-50 text-xl text-gray-800">Agenda</span>
      </div>

      <Button variant="outlined" className="h-9 rounded-full px-4 text-sm" onClick={onHoje}>
        Hoje
      </Button>
      <div className="flex">
        <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Período anterior" onClick={onAnterior}>
          <ChevronLeftIcon className="size-5" />
        </Button>
        <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Próximo período" onClick={onProximo}>
          <ChevronRightIcon className="size-5" />
        </Button>
      </div>
      <h2 className="dark:text-dark-50 min-w-0 truncate text-lg text-gray-800 sm:text-xl">{titulo}</h2>
      {carregando && <Spinner color="primary" className="size-4" />}

      <div className="ml-auto flex items-center gap-1">
        {conta && (
          <span className="dark:text-dark-300 mr-2 hidden max-w-56 truncate text-xs text-gray-500 xl:inline" title={conta}>
            {conta}
          </span>
        )}
        {buscando ? (
          <div className="dark:border-dark-450 dark:bg-dark-700 flex h-9 items-center gap-1 rounded-full border border-gray-300 bg-white pr-1 pl-3">
            <MagnifyingGlassIcon className="dark:text-dark-300 size-4 text-gray-500" />
            <input
              autoFocus
              value={busca}
              onChange={(e) => onBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  onBusca("");
                  setBuscando(false);
                }
              }}
              placeholder="Pesquisar eventos"
              className="dark:text-dark-100 w-36 bg-transparent text-sm outline-none sm:w-48"
            />
            <button
              type="button"
              aria-label="Fechar pesquisa"
              className="dark:hover:bg-dark-600 rounded-full p-1 hover:bg-gray-100"
              onClick={() => {
                onBusca("");
                setBuscando(false);
              }}
            >
              <XMarkIcon className="size-4" />
            </button>
          </div>
        ) : (
          <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Pesquisar" title="Pesquisar" onClick={() => setBuscando(true)}>
            <MagnifyingGlassIcon className="size-5" />
          </Button>
        )}
        <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Atualizar" title="Atualizar" onClick={onAtualizar}>
          <ArrowPathIcon className="size-5" />
        </Button>

        <Menu>
          <MenuButton className="dark:border-dark-450 dark:text-dark-100 dark:hover:bg-dark-600 ml-1 flex h-9 items-center gap-2 rounded-full border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {rotuloVisao}
            <ChevronDownIcon className="size-4" />
          </MenuButton>
          <MenuItems
            anchor="bottom end"
            className="shadow-soft dark:border-dark-500 dark:bg-dark-700 z-70 mt-1 min-w-44 rounded-xl border border-gray-200 bg-white p-1 outline-hidden"
          >
            {VISOES.map((v) => (
              <MenuItem key={v.id}>
                <button
                  type="button"
                  onClick={() => onVisao(v.id)}
                  className={clsx(
                    "data-focus:bg-gray-100 dark:data-focus:bg-dark-600 flex w-full items-center justify-between rounded-md px-3 py-2 text-sm",
                    v.id === visao ? "text-primary-600 dark:text-primary-400 font-medium" : "dark:text-dark-100 text-gray-700",
                  )}
                >
                  {v.rotulo}
                  <span className="dark:text-dark-300 text-xs text-gray-400">{v.atalho}</span>
                </button>
              </MenuItem>
            ))}
          </MenuItems>
        </Menu>
      </div>
    </div>
  );
}
