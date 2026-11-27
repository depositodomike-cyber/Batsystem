// Import Dependencies
import { useEffect, useState } from "react";
import {
  Combobox,
  ComboboxButton,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
  Label,
  Transition,
} from "@headlessui/react";
import { CheckIcon, ChevronDownIcon } from "@heroicons/react/20/solid";
import { PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

// Local Imports
import type { ColorType } from "@/constants/app";
import { Input, Tag } from "@/components/ui";
import { ConfirmModal } from "@/components/shared/ConfirmModal";
import { Label as LabelType } from "../../data";
import {
  aoMudarEtiquetas,
  criarEtiqueta,
  excluirEtiqueta,
  listarEtiquetas,
} from "../../etiquetas";
import { useBoardContext } from "../../Board.context";

// ----------------------------------------------------------------------
// Etiquetas da tarefa. A lista é da conta (etiquetas.ts): digitar um nome
// que não existe oferece "Criar etiqueta"; a lixeira de cada item exclui a
// etiqueta da lista e de todas as tarefas.
// ----------------------------------------------------------------------

// Cor da etiqueta nova: rodízio pela paleta, para vizinhas não repetirem.
const PALETA: ColorType[] = [
  "primary",
  "info",
  "success",
  "warning",
  "secondary",
  "error",
];

/** Opção-sentinela "Criar etiqueta" dentro do Combobox. */
const NOVA = "__nova__";

export function LabelsField({
  onChange,
  value,
  name,
}: {
  onChange: (value: LabelType[]) => void;
  value?: LabelType[];
  name: string;
}) {
  const { removeLabel } = useBoardContext();
  const [query, setQuery] = useState("");
  const [etiquetas, setEtiquetas] = useState<LabelType[]>(listarEtiquetas);
  const [aExcluir, setAExcluir] = useState<LabelType | null>(null);

  useEffect(() => aoMudarEtiquetas(() => setEtiquetas(listarEtiquetas())), []);

  const termo = query.trim();
  const normal = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const filteredLabels =
    termo === ""
      ? etiquetas
      : etiquetas.filter((l) => normal(l.text).includes(normal(termo)));
  const podeCriar =
    termo !== "" &&
    !etiquetas.some((l) => l.text.toLowerCase() === termo.toLowerCase());

  const aoEscolher = (lista: LabelType[]) => {
    if (!lista.some((l) => l.id === NOVA)) {
      onChange(lista);
      return;
    }
    const nova = criarEtiqueta(termo, PALETA[etiquetas.length % PALETA.length]);
    setQuery("");
    onChange([...lista.filter((l) => l.id !== NOVA), nova]);
  };

  const removeItem = (id: string) => {
    onChange(value?.filter((item) => item.id !== id) || []);
  };

  const confirmarExclusao = () => {
    if (!aExcluir) return;
    excluirEtiqueta(aExcluir.id);
    removeLabel(aExcluir.id);
    removeItem(aExcluir.id);
    setAExcluir(null);
  };

  return (
    <>
      <Combobox
        value={value || []}
        onChange={aoEscolher}
        name={name}
        by={(a, b) => a?.id === b?.id}
        multiple
        immediate
      >
        {({ open }) => (
          <div className="relative">
            <Label>Etiquetas:</Label>

            <div
              className={clsx(
                "relative mt-1.5 rounded-lg border transition-colors",
                open
                  ? "border-primary-600 dark:border-primary-500"
                  : "dark:border-dark-450 dark:hover:border-dark-400 border-gray-300 hover:border-gray-400",
              )}
            >
              <ul
                className={clsx(
                  "flex flex-wrap gap-1.5 border-b px-3 py-2 transition-colors",
                  open
                    ? "border-primary-600 dark:border-primary-500"
                    : "dark:border-dark-450 border-gray-300",
                )}
              >
                {value && value.length > 0 ? (
                  value.map((label) => (
                    <li key={label.id}>
                      <Tag
                        onClick={() => removeItem(label.id)}
                        component="button"
                        type="button"
                        color={label.color}
                        variant="soft"
                        title="Tirar da tarefa"
                      >
                        {label.text}
                      </Tag>
                    </li>
                  ))
                ) : (
                  <span className="dark:text-dark-300 h-6 text-gray-400 italic">
                    Sem etiquetas
                  </span>
                )}
              </ul>

              <div className="relative w-full cursor-default overflow-hidden px-3 py-2 text-start outline-hidden ltr:pr-9 rtl:pl-9">
                <ComboboxInput
                  as={Input}
                  unstyled
                  classNames={{
                    root: "flex-1",
                    input:
                      "dark:placeholder:text-dark-300 placeholder:text-gray-400",
                  }}
                  displayValue={(label: LabelType) => label.text}
                  autoComplete="off"
                  onChange={(event) => setQuery(event.target.value)}
                  value={query}
                  placeholder="Escolha ou crie etiquetas"
                />
                <ComboboxButton className="absolute inset-y-0 flex items-center ltr:right-0 ltr:pr-2 rtl:left-0 rtl:pl-2">
                  <ChevronDownIcon
                    className={clsx(
                      "dark:text-dark-300 size-5 text-gray-400 transition-transform",
                      open && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </ComboboxButton>
              </div>

              <Transition
                as={ComboboxOptions}
                enter="transition ease-out"
                enterFrom="opacity-0 translate-y-2"
                enterTo="opacity-100 translate-y-0"
                leave="transition ease-in"
                leaveFrom="opacity-100 translate-y-0"
                leaveTo="opacity-0 translate-y-2"
                className="dark:border-dark-500 dark:bg-dark-700 absolute z-10 mt-1 max-h-60 w-full overflow-x-hidden overflow-y-auto rounded-lg border border-gray-300 bg-white py-1 shadow-lg shadow-gray-200/50 outline-hidden focus-visible:outline-hidden dark:shadow-none"
              >
                {podeCriar && (
                  <ComboboxOption
                    value={{ id: NOVA, text: termo, color: "neutral" } as LabelType}
                    className={({ active }) =>
                      clsx(
                        "text-primary-600 dark:text-primary-400 relative flex cursor-pointer items-center gap-2 px-4 py-2 outline-hidden select-none",
                        active && "dark:bg-dark-600 bg-gray-100",
                      )
                    }
                  >
                    <PlusIcon className="size-4" />
                    <span className="truncate">
                      Criar etiqueta “{termo}”
                    </span>
                  </ComboboxOption>
                )}
                {filteredLabels.length === 0 && !podeCriar ? (
                  <div className="dark:text-dark-300 relative cursor-default px-4 py-2 text-gray-400 select-none">
                    Nenhuma etiqueta ainda. Digite um nome para criar.
                  </div>
                ) : (
                  filteredLabels.map((label) => (
                    <ComboboxOption
                      key={label.id}
                      className={({ selected, active }) =>
                        clsx(
                          "group/etq relative cursor-pointer px-4 py-2 outline-hidden transition-colors select-none",
                          (active || selected) &&
                            "dark:text-dark-100 text-gray-800",
                          active && !selected && "dark:bg-dark-600 bg-gray-100",
                          selected && "dark:bg-dark-500 bg-gray-200",
                        )
                      }
                      value={label}
                    >
                      {({ selected }) => (
                        <span className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-3">
                            <span
                              className={clsx(
                                "size-2 shrink-0 rounded-full",
                                label.color === "neutral"
                                  ? "dark:bg-dark-400 bg-gray-200"
                                  : `bg-this this:${label.color}`,
                              )}
                            />
                            <span
                              className={`block truncate ${
                                selected ? "font-medium" : "font-normal"
                              }`}
                            >
                              {label.text}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {selected && <CheckIcon className="size-4.5" />}
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setAExcluir(label);
                              }}
                              className="rounded p-1 text-gray-400 opacity-0 transition-opacity group-hover/etq:opacity-100 hover:bg-rose-50 hover:text-rose-500 focus:opacity-100 dark:hover:bg-rose-500/10"
                              aria-label={`Excluir etiqueta ${label.text}`}
                              title="Excluir etiqueta"
                            >
                              <TrashIcon className="size-3.5" />
                            </button>
                          </span>
                        </span>
                      )}
                    </ComboboxOption>
                  ))
                )}
              </Transition>
            </div>
          </div>
        )}
      </Combobox>

      <ConfirmModal
        show={aExcluir != null}
        onClose={() => setAExcluir(null)}
        onOk={confirmarExclusao}
        state="pending"
        messages={{
          pending: {
            title: "Excluir esta etiqueta?",
            description: `"${aExcluir?.text ?? ""}" sai da lista e de todas as tarefas que a usam.`,
            actionText: "Excluir",
          },
        }}
      />
    </>
  );
}
