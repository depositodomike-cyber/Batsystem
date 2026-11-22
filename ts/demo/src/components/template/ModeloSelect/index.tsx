// Import Dependencies
import {
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Transition,
} from "@headlessui/react";
import { CheckIcon, ChevronDownIcon } from "@heroicons/react/20/solid";
import { CpuChipIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";
import { Fragment, useCallback, useEffect, useState } from "react";

// Local Imports
import {
  definirModoIa,
  nomeDoModelo,
  obterModoIa,
  type ModoIa,
  type OpcoesModelo,
  type PoliticaSensiveis,
} from "@/services/api/aiModo";
import { PROVEDORES_PADRAO } from "@/services/api/aiCredential";

// ----------------------------------------------------------------------
// Seletor de modelo do Topbar, à esquerda da barra de pesquisa. Junta os
// modos automáticos (Alfred e Alfred Free) com os modelos cadastrados em
// Configurações → IA. A escolha é do usuário e fica no servidor: vale para
// o chat e para tudo que usa IA de texto.
//
// Visual: o mesmo da barra de prompt ao lado (trilha cinza, borda, raio) e
// as mesmas opções do Listbox do template — nada de estilo novo.
// ----------------------------------------------------------------------

/** Política do Alfred Free para perguntas com dado sensível. */
const POLITICAS: { id: PoliticaSensiveis; rotulo: string; explicacao: string }[] = [
  {
    id: "perguntar",
    rotulo: "Perguntar",
    explicacao: "Pergunta antes de enviar dados sensíveis a um modelo gratuito.",
  },
  {
    id: "bloquear",
    rotulo: "Bloquear",
    explicacao: "Nunca envia dados sensíveis aos modelos gratuitos.",
  },
  {
    id: "livre",
    rotulo: "Livre",
    explicacao:
      "Sem checagem: notas, e-mails, anexos e dados pessoais podem ir aos modelos gratuitos, que podem registrar o conteúdo.",
  },
];

interface Opcao {
  chave: string;
  modo: ModoIa;
  connectionId?: string;
  rotulo: string;
  detalhe: string;
  desabilitada?: boolean;
}

function nomeDoProvedor(provider: string): string {
  return PROVEDORES_PADRAO.find((p) => p.id === provider)?.name ?? provider;
}

function montarOpcoes(o: OpcoesModelo): { automaticas: Opcao[]; cadastrados: Opcao[] } {
  return {
    automaticas: [
      {
        chave: "fila",
        modo: "fila",
        rotulo: "Fila de prioridade",
        detalhe: "A ordem de Configurações → IA",
      },
      {
        chave: "alfred",
        modo: "alfred",
        rotulo: "Alfred",
        detalhe: "O modelo pago mais barato que resolve a tarefa",
      },
      {
        chave: "alfred_free",
        modo: "alfred_free",
        rotulo: "Alfred Free",
        detalhe: o.alfredFreeDisponivel
          ? "Só modelos gratuitos; nunca usa um pago"
          : "Cadastre uma chave OpenRouter em Configurações → IA",
        desabilitada: !o.alfredFreeDisponivel,
      },
    ],
    cadastrados: o.conexoes.map((c) => ({
      chave: `manual:${c.id}`,
      modo: "manual" as const,
      connectionId: c.id,
      rotulo: nomeDoModelo(c.provider, c.model),
      detalhe: c.nome ? `${nomeDoProvedor(c.provider)} · ${c.nome}` : nomeDoProvedor(c.provider),
    })),
  };
}

function chaveAtual(o: OpcoesModelo): string {
  return o.modo === "manual" && o.connectionId ? `manual:${o.connectionId}` : o.modo;
}

export function ModeloSelect() {
  const [opcoes, setOpcoes] = useState<OpcoesModelo | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    obterModoIa()
      .then(setOpcoes)
      .catch(() => {
        /* API sem o seletor (ou offline): o componente some até a próxima tentativa */
      });
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (!opcoes) return null;

  const { automaticas, cadastrados } = montarOpcoes(opcoes);
  const todas = [...automaticas, ...cadastrados];
  const atual = todas.find((x) => x.chave === chaveAtual(opcoes)) ?? automaticas[0];
  const rotuloBotao = atual.modo === "fila" ? "Fila" : atual.rotulo;

  const escolher = (chave: string) => {
    const alvo = todas.find((x) => x.chave === chave);
    if (!alvo || alvo.desabilitada || chave === atual.chave) return;
    setSalvando(true);
    setErro(null);
    definirModoIa(alvo.modo, alvo.connectionId)
      .then(setOpcoes)
      .catch(() => setErro("Não foi possível trocar o modelo."))
      .finally(() => setSalvando(false));
  };

  const trocarPolitica = (politica: PoliticaSensiveis) => {
    if (politica === opcoes.freeSensiveis) return;
    setSalvando(true);
    setErro(null);
    definirModoIa(opcoes.modo, opcoes.connectionId, politica)
      .then(setOpcoes)
      .catch(() => setErro("Não foi possível trocar a política."))
      .finally(() => setSalvando(false));
  };
  const politicaAtual = POLITICAS.find((p) => p.id === opcoes.freeSensiveis) ?? POLITICAS[0];

  const item = (x: Opcao) => (
    <ListboxOption
      key={x.chave}
      value={x.chave}
      disabled={x.desabilitada}
      className={({ selected, focus }: { selected: boolean; focus: boolean }) =>
        clsx(
          "relative cursor-pointer py-2 pr-10 pl-4 outline-hidden transition-colors select-none rtl:pr-4 rtl:pl-10",
          x.desabilitada && "cursor-not-allowed opacity-50",
          focus && !selected && "dark:bg-dark-600 bg-gray-100",
          selected
            ? "bg-primary-500/15 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400"
            : "dark:text-dark-100 text-gray-800",
        )
      }
    >
      {({ selected }: { selected: boolean }) => (
        <>
          <span className="block truncate text-sm">{x.rotulo}</span>
          <span className="dark:text-dark-300 block truncate text-xs text-gray-400">
            {x.detalhe}
          </span>
          {selected && (
            <span className="absolute inset-y-0 flex items-center ltr:right-0 ltr:pr-3 rtl:left-0 rtl:pl-3">
              <CheckIcon className="size-5" aria-hidden="true" />
            </span>
          )}
        </>
      )}
    </ListboxOption>
  );

  return (
    <Listbox value={atual.chave} onChange={escolher} disabled={salvando}>
      {({ open }: { open: boolean }) => (
        <div className="relative shrink-0">
          <ListboxButton
            onClick={() => {
              // Reabre com a lista atual (um modelo pode ter sido cadastrado).
              if (!open) carregar();
            }}
            title={erro ?? `Modelo de IA: ${atual.rotulo}`}
            aria-label={`Modelo de IA: ${atual.rotulo}`}
            className={clsx(
              "dark:border-dark-500 dark:bg-dark-700 dark:text-dark-100 flex h-9 max-w-44 items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-100/70 pr-1.5 pl-2.5 text-sm text-gray-800 outline-hidden transition-colors",
              "focus-visible:border-primary-500/60",
              erro && "border-error/60",
              salvando && "opacity-60",
            )}
          >
            <CpuChipIcon className="dark:text-dark-300 size-4 shrink-0 text-gray-500" />
            <span className="truncate">{rotuloBotao}</span>
            <ChevronDownIcon
              className={clsx(
                "dark:text-dark-300 size-4 shrink-0 text-gray-400 transition-transform",
                open && "rotate-180",
              )}
            />
          </ListboxButton>
          <Transition
            as={Fragment}
            enter="transition ease-out"
            enterFrom="opacity-0 translate-y-2"
            enterTo="opacity-100 translate-y-0"
            leave="transition ease-in"
            leaveFrom="opacity-100 translate-y-0"
            leaveTo="opacity-0 translate-y-2"
          >
            <ListboxOptions
              anchor={{ to: "bottom start", gap: 8 }}
              className="dark:border-dark-500 dark:bg-dark-750 absolute z-100 max-h-96 w-72 overflow-auto rounded-lg border border-gray-300 bg-white py-1 shadow-lg shadow-gray-200/50 outline-hidden focus-visible:outline-hidden dark:shadow-none"
            >
              {automaticas.map(item)}
              {opcoes.alfredFreeDisponivel && (
                <div
                  role="group"
                  aria-label="Dados sensíveis no Alfred Free"
                  className="px-4 pt-1 pb-2"
                >
                  <p className="dark:text-dark-300 text-xs text-gray-400">
                    Dados sensíveis no Alfred Free
                  </p>
                  <div className="dark:bg-dark-800 mt-1 flex w-fit gap-1 rounded-lg bg-gray-100 p-1">
                    {POLITICAS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={salvando}
                        aria-pressed={opcoes.freeSensiveis === p.id}
                        onClick={() => trocarPolitica(p.id)}
                        className={clsx(
                          "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          opcoes.freeSensiveis === p.id
                            ? "bg-primary-500/15 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400"
                            : "dark:text-dark-300 text-gray-500",
                        )}
                      >
                        {p.rotulo}
                      </button>
                    ))}
                  </div>
                  <p
                    className={clsx(
                      "mt-1 text-xs whitespace-normal",
                      politicaAtual.id === "livre"
                        ? "text-warning"
                        : "dark:text-dark-300 text-gray-400",
                    )}
                  >
                    {politicaAtual.explicacao}
                  </p>
                </div>
              )}
              <div
                role="presentation"
                className="dark:border-dark-500 dark:text-dark-300 mt-1 border-t border-gray-200 px-4 pt-2 pb-1 text-xs font-medium tracking-wide text-gray-400 uppercase"
              >
                Modelos cadastrados
              </div>
              {cadastrados.length ? (
                cadastrados.map(item)
              ) : (
                <div className="dark:text-dark-300 px-4 py-2 text-xs text-gray-400">
                  Nenhum modelo cadastrado em Configurações → IA.
                </div>
              )}
            </ListboxOptions>
          </Transition>
        </div>
      )}
    </Listbox>
  );
}
