import clsx from "clsx";
import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { Squares2X2Icon } from "@heroicons/react/24/outline";

import { Button } from "@/components/ui";
import { LISTA_DEFINICOES } from "./definicoes";
import type { TipoWidget } from "./tipos";

/**
 * "Adicionar widget" do Grafo: seletor compacto com o catálogo. Cada clique
 * põe uma instância nova na área do grafo (pode repetir o mesmo tipo).
 */
export function AdicionarWidget({
  onAdicionar,
  emUso,
}: {
  onAdicionar: (tipo: TipoWidget) => void;
  /** Quantas instâncias de cada tipo já estão na tela. */
  emUso: Partial<Record<TipoWidget, number>>;
}) {
  return (
    <Popover className="relative flex">
      <PopoverButton
        as={Button}
        variant="outlined"
        className="dark:bg-dark-800/70 h-8 gap-1.5 bg-white/70 px-3 text-xs backdrop-blur-sm"
        title="Adicionar widget ao Grafo"
      >
        <Squares2X2Icon className="size-4" />
        <span className="hidden sm:inline">Adicionar widget</span>
      </PopoverButton>
      <PopoverPanel
        anchor={{ to: "bottom end", gap: 6 }}
        className="shadow-soft dark:border-dark-500 dark:bg-dark-750/90 z-[70] w-72 rounded-sm border border-gray-200 bg-white/90 p-1 backdrop-blur-md outline-hidden dark:shadow-none"
      >
        {({ close }) => (
          <>
            <p className="dark:text-dark-300 text-tiny px-2 pt-1.5 pb-1 font-semibold tracking-wider text-gray-500 uppercase">
              Widgets do Grafo
            </p>
            <ul>
              {LISTA_DEFINICOES.map(({ tipo, titulo, descricao, Icone }) => {
                const n = emUso[tipo] ?? 0;
                return (
                  <li key={tipo}>
                    <button
                      type="button"
                      onClick={() => {
                        onAdicionar(tipo);
                        close();
                      }}
                      className={clsx(
                        "flex w-full items-start gap-2.5 rounded-sm px-2 py-1.5 text-start outline-hidden transition-colors",
                        "dark:hover:bg-dark-600/70 dark:focus-visible:bg-dark-600/70 hover:bg-gray-100 focus-visible:bg-gray-100",
                      )}
                    >
                      <Icone className="text-primary-600 dark:text-primary-400 mt-0.5 size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="dark:text-dark-100 block text-xs font-medium text-gray-800">
                          {titulo}
                        </span>
                        <span className="dark:text-dark-300 text-tiny block text-gray-500">
                          {descricao}
                        </span>
                      </span>
                      {n > 0 && (
                        <span className="dark:text-dark-300 text-tiny mt-0.5 shrink-0 tabular-nums text-gray-400">
                          {n} na tela
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </PopoverPanel>
    </Popover>
  );
}
