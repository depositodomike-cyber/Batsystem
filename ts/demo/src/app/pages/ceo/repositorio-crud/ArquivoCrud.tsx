// ----------------------------------------------------------------------
// CRUD de arquivos do Repositório — compartilhado pela Lista e pelo Grafo.
//
//   Criar     → nova nota .md (nome + pasta + texto inicial)
//   Ler/Editar→ o NotaMemoriaModal de sempre (quem usa este módulo abre)
//   Renomear  → troca o nome do arquivo, mantendo pasta e extensão
//   Mover     → leva para outra pasta do Repositório
//   Excluir   → move para `.lixeira/` (recuperável), com confirmação
//
// Tudo grava na pasta local (File System Access API) e, no fim, dispara
// `repositorio:atualizado` — a Lista e o Grafo já escutam e releem a pasta.
// ----------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Menu,
  MenuButton,
  MenuItem,
  MenuItems,
} from "@headlessui/react";
import {
  ArrowRightStartOnRectangleIcon,
  EllipsisHorizontalIcon,
  EyeIcon,
  PencilSquareIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";
import { toast } from "sonner";

import { Button, Spinner } from "@/components/ui";
import {
  caminhoNaPasta,
  caminhoRenomeado,
  enviarParaLixeiraMemoria,
  escreverNotaMemoria,
  listarTodasPastasMemoria,
  moverArquivoMemoria,
  nomeSeguroMemoria,
  renomearArquivoMemoria,
  type FalhaMover,
} from "@/utils/memoriaVault";
import { EVENTO_REPOSITORIO_ATUALIZADO } from "../drive/importacao";

// ----------------------------------------------------------------------

export interface ArquivoAlvo {
  path: string;
  titulo: string;
}

export type AcaoArquivo = "abrir" | "renomear" | "mover" | "lixeira";

type Dialogo =
  | { tipo: "novo" }
  | { tipo: "renomear" | "mover" | "lixeira"; alvo: ArquivoAlvo };

const MSG_FALHA: Record<FalhaMover, string> = {
  "no-folder": "Escolha a pasta do Repositório primeiro.",
  denied: "Sem permissão para gravar na pasta.",
  unsupported:
    "Este navegador não grava na pasta (abra o Oracle Desktop ou o Chrome).",
  "not-found": "O arquivo não foi encontrado — a pasta pode ter mudado.",
  error: "Não foi possível concluir a operação.",
  existe: "Já existe um arquivo com esse nome nesse lugar.",
};

function avisarMudanca() {
  window.dispatchEvent(new CustomEvent(EVENTO_REPOSITORIO_ATUALIZADO));
}

function nomeDoArquivo(path: string): string {
  return path.split("/").pop() ?? path;
}

function pastaDe(path: string): string {
  const seg = path.split("/");
  seg.pop();
  return seg.join("/");
}

/**
 * Estado e ações do CRUD. `onMudou` recebe o novo path (criar, renomear,
 * mover) ou null (lixeira) — para quem estava com o arquivo aberto/selecionado.
 */
export function useArquivoCrud(opts: {
  /** Paths já existentes (para não criar por cima). */
  existentes: Iterable<string>;
  podeGravar: boolean;
  onAbrir: (alvo: ArquivoAlvo) => void;
  onMudou?: (antes: string | null, depois: string | null) => void;
}) {
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  // Cada abertura monta o diálogo do zero (estado limpo, sem effect de reset).
  const [aberturas, setAberturas] = useState(0);
  const { podeGravar, onAbrir } = opts;

  const executar = useCallback(
    (acao: AcaoArquivo | "novo", alvo?: ArquivoAlvo) => {
      if (acao === "abrir") {
        if (alvo) onAbrir(alvo);
        return;
      }
      if (!podeGravar) {
        toast.error("O Repositório está em modo somente leitura.", {
          description: MSG_FALHA.unsupported,
        });
        return;
      }
      if (acao === "novo") setDialogo({ tipo: "novo" });
      else if (alvo) setDialogo({ tipo: acao, alvo });
      else return;
      setAberturas((n) => n + 1);
    },
    [onAbrir, podeGravar],
  );

  const elemento = dialogo ? (
    <ArquivoDialogo
      key={aberturas}
      dialogo={dialogo}
      existentes={opts.existentes}
      fechar={() => setDialogo(null)}
      onMudou={opts.onMudou}
    />
  ) : null;
  return { executar, elemento };
}

// ---- Menu de ações (⋯) ----

const ITENS: { acao: AcaoArquivo; label: string; Icon: typeof EyeIcon }[] = [
  { acao: "abrir", label: "Abrir / editar", Icon: EyeIcon },
  { acao: "renomear", label: "Renomear", Icon: PencilSquareIcon },
  { acao: "mover", label: "Mover para pasta", Icon: ArrowRightStartOnRectangleIcon },
  { acao: "lixeira", label: "Mover para lixeira", Icon: TrashIcon },
];

export function AcoesArquivoMenu({
  alvo,
  onAcao,
  podeGravar,
  className,
}: {
  alvo: ArquivoAlvo;
  onAcao: (acao: AcaoArquivo, alvo: ArquivoAlvo) => void;
  podeGravar: boolean;
  className?: string;
}) {
  return (
    <Menu as="div" className={clsx("relative inline-block text-left", className)}>
      <MenuButton
        as={Button}
        variant="flat"
        isIcon
        aria-label={`Ações de ${alvo.titulo}`}
        className="size-7 rounded-full"
        onClick={(e: MouseEvent) => e.stopPropagation()}
      >
        <EllipsisHorizontalIcon className="size-4.5" />
      </MenuButton>
      <MenuItems
        anchor={{ to: "bottom end", gap: 6 }}
        className="dark:border-dark-500 dark:bg-dark-750 z-100 w-48 rounded-lg border border-gray-300 bg-white py-1 text-sm shadow-lg shadow-gray-200/50 outline-hidden dark:shadow-none"
      >
        {ITENS.map(({ acao, label, Icon }) => {
          const bloqueado = acao !== "abrir" && !podeGravar;
          return (
            <MenuItem key={acao} disabled={bloqueado}>
              {({ focus }) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAcao(acao, alvo);
                  }}
                  className={clsx(
                    "flex h-9 w-full items-center gap-3 px-3 text-start outline-hidden transition-colors",
                    focus && "dark:bg-dark-600 dark:text-dark-100 bg-gray-100 text-gray-800",
                    acao === "lixeira" && "text-error dark:text-error-lighter",
                    bloqueado && "cursor-not-allowed opacity-50",
                  )}
                >
                  <Icon className="size-4.5 stroke-[1.5]" />
                  <span>{label}</span>
                </button>
              )}
            </MenuItem>
          );
        })}
      </MenuItems>
    </Menu>
  );
}

// ---- Diálogo único (novo / renomear / mover / lixeira) ----

const CAMPO =
  "form-input dark:bg-dark-700 dark:border-dark-450 dark:text-dark-100 focus:border-primary-500 h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 focus:ring-0";

function ArquivoDialogo({
  dialogo,
  existentes,
  fechar,
  onMudou,
}: {
  dialogo: Dialogo;
  existentes: Iterable<string>;
  fechar: () => void;
  onMudou?: (antes: string | null, depois: string | null) => void;
}) {
  const [nome, setNome] = useState(() =>
    dialogo.tipo === "novo"
      ? ""
      : nomeDoArquivo(dialogo.alvo.path).replace(/\.[A-Za-z0-9]{1,8}$/, ""),
  );
  const [pasta, setPasta] = useState(() =>
    dialogo.tipo === "novo" ? "" : pastaDe(dialogo.alvo.path),
  );
  const [texto, setTexto] = useState("");
  const [pastas, setPastas] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const ocupados = useMemo(
    () => new Set([...existentes].map((p) => p.toLowerCase())),
    [existentes],
  );

  // "Mover" e "novo" oferecem as pastas existentes.
  const precisaPastas = dialogo.tipo === "novo" || dialogo.tipo === "mover";
  useEffect(() => {
    if (!precisaPastas) return;
    let vivo = true;
    void listarTodasPastasMemoria().then((r) => {
      if (vivo) setPastas(r.ok ? r.pastas : []);
    });
    return () => {
      vivo = false;
    };
  }, [precisaPastas]);

  // Caminho que a ação vai produzir (validação e prévia).
  const destino =
    dialogo.tipo === "novo"
      ? nome.trim()
        ? [pasta, `${nomeSeguroMemoria(nome)}.md`].filter(Boolean).join("/")
        : ""
      : dialogo.tipo === "renomear"
        ? nome.trim()
          ? caminhoRenomeado(dialogo.alvo.path, nome)
          : ""
        : dialogo.tipo === "mover"
          ? caminhoNaPasta(dialogo.alvo.path, pasta)
          : "";
  const origem = dialogo.tipo === "novo" ? null : dialogo.alvo.path;
  const colide =
    !!destino && destino !== origem && ocupados.has(destino.toLowerCase());
  const semMudanca = dialogo.tipo !== "novo" && dialogo.tipo !== "lixeira" && destino === origem;
  const invalido =
    dialogo.tipo !== "lixeira" && (!destino || colide || semMudanca);

  const confirmar = async () => {
    if (invalido || salvando) return;
    setSalvando(true);
    setErro(null);
    let r: { ok: true; path: string } | { ok: false; reason: FalhaMover };
    if (dialogo.tipo === "novo") {
      const titulo = nome.trim();
      const w = await escreverNotaMemoria({
        subpasta: pasta,
        titulo,
        conteudo: texto.trim() || `# ${titulo}\n`,
      });
      r = w.ok
        ? { ok: true, path: [w.pasta, w.arquivo].filter(Boolean).join("/") }
        : { ok: false, reason: w.reason };
    } else if (dialogo.tipo === "renomear") {
      r = await renomearArquivoMemoria(dialogo.alvo.path, nome);
    } else if (dialogo.tipo === "mover") {
      r = await moverArquivoMemoria(dialogo.alvo.path, destino);
    } else {
      r = await enviarParaLixeiraMemoria(dialogo.alvo.path);
    }
    setSalvando(false);
    if (!r.ok) {
      setErro(MSG_FALHA[r.reason] ?? MSG_FALHA.error);
      return;
    }
    const msg = {
      novo: "Arquivo criado",
      renomear: "Arquivo renomeado",
      mover: "Arquivo movido",
      lixeira: "Arquivo movido para a lixeira",
    }[dialogo.tipo];
    toast.success(msg, {
      description:
        dialogo.tipo === "lixeira"
          ? "Ele fica na pasta .lixeira do Repositório, se precisar recuperar."
          : r.path,
    });
    onMudou?.(origem, dialogo.tipo === "lixeira" ? null : r.path);
    avisarMudanca();
    fechar();
  };

  const titulo = {
    novo: "Novo arquivo",
    renomear: "Renomear arquivo",
    mover: "Mover arquivo",
    lixeira: "Mover para a lixeira?",
  }[dialogo.tipo];

  return (
    <Dialog
      open
      onClose={() => !salvando && fechar()}
      className="fixed inset-0 z-100 flex items-center justify-center px-4 py-6"
    >
      <div className="absolute inset-0 bg-gray-900/50 dark:bg-black/40" aria-hidden />
      <DialogPanel className="dark:bg-dark-700 relative w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
        <DialogTitle className="dark:text-dark-50 text-base font-semibold text-gray-800">
          {titulo}
        </DialogTitle>

        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmar();
          }}
        >
          {dialogo.tipo === "lixeira" ? (
            <p className="dark:text-dark-200 text-sm text-gray-600">
              <span className="font-medium">{dialogo.alvo.titulo}</span> sai da
              Lista e do Grafo e vai para a pasta{" "}
              <span className="font-mono">.lixeira</span> do Repositório. Dá
              para recuperar movendo o arquivo de volta.
            </p>
          ) : (
            <>
              {(dialogo.tipo === "novo" || dialogo.tipo === "renomear") && (
                <label className="flex flex-col gap-1 text-sm">
                  <span className="dark:text-dark-200 text-gray-600">Nome</span>
                  <input
                    autoFocus
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex.: Plano do trimestre"
                    className={CAMPO}
                  />
                </label>
              )}
              {(dialogo.tipo === "novo" || dialogo.tipo === "mover") && (
                <label className="flex flex-col gap-1 text-sm">
                  <span className="dark:text-dark-200 text-gray-600">Pasta</span>
                  <select
                    value={pasta}
                    onChange={(e) => setPasta(e.target.value)}
                    className={CAMPO}
                  >
                    <option value="">(raiz do Repositório)</option>
                    {[...new Set([...pastas, pasta].filter(Boolean))].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {dialogo.tipo === "novo" && (
                <label className="flex flex-col gap-1 text-sm">
                  <span className="dark:text-dark-200 text-gray-600">
                    Conteúdo (opcional)
                  </span>
                  <textarea
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    rows={5}
                    className={clsx(CAMPO, "h-auto py-2")}
                  />
                </label>
              )}
              {destino && (
                <p className="dark:text-dark-300 text-tiny truncate font-mono text-gray-400">
                  {destino}
                </p>
              )}
              {dialogo.tipo === "renomear" && (
                <p className="dark:text-dark-300 text-tiny text-gray-400">
                  Links [[…]] de outras notas para este arquivo não são
                  atualizados.
                </p>
              )}
              {colide && <p className="text-error text-xs">{MSG_FALHA.existe}</p>}
            </>
          )}

          {erro && <p className="text-error text-xs">{erro}</p>}

          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="flat" onClick={fechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button
              type="submit"
              color={dialogo.tipo === "lixeira" ? "error" : "primary"}
              disabled={invalido || salvando}
              className="gap-2"
            >
              {salvando && <Spinner className="size-4" />}
              {dialogo.tipo === "novo"
                ? "Criar"
                : dialogo.tipo === "lixeira"
                  ? "Mover para lixeira"
                  : "Salvar"}
            </Button>
          </div>
        </form>
      </DialogPanel>
    </Dialog>
  );
}
