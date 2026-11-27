// Import Dependencies
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import {
  FunnelIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  PlusIcon,
  Squares2X2Icon,
  ListBulletIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

// Local Imports
import { Page } from "@/components/shared/Page";
import { PageTitle } from "@/components/shared/PageTitle";
import {
  ConfirmModal,
  type ModalState,
} from "@/components/shared/ConfirmModal";
import { Button } from "@/components/ui";
import { Input, Select } from "@/components/ui/Form";
import { useDisclosure } from "@/hooks";
import { getCurrentProduct } from "@/app/navigation/ceoOs";
import CheckDoubleIcon from "@/assets/nav-icons/check-double.svg?react";
import { BoardProvider } from "@/app/pages/apps/kanban/BoardProvider";
import { useBoardContext } from "@/app/pages/apps/kanban/Board.context";
import { Column } from "@/app/pages/apps/kanban/Board/Column";
import { AddColumnButton } from "@/app/pages/apps/kanban/Board/AddColumnButton";
import { AddColumn } from "@/app/pages/apps/kanban/Modals/AddColumn";
import { AddBoard } from "@/app/pages/apps/kanban/Modals/AddBoard";
import { EditBoard } from "@/app/pages/apps/kanban/Modals/EditBoard";
import { EditTask } from "@/app/pages/apps/kanban/Modals/EditTask";
import {
  PRIORITY_META,
  PRIORITY_OPTIONS,
  type Board,
  type Column as ColumnType,
  type Priority,
  type Recorrencia,
  type TarefaAgenda,
  type Task,
} from "@/app/pages/apps/kanban/data";
import {
  prazoDoEvento,
  prazoPadrao,
  RECORRENCIA_OPCOES,
} from "@/app/pages/apps/kanban/prazos";
import { eventoParaTarefa } from "@/app/pages/apps/kanban/agendaTarefa";
import { TarefaMeta } from "@/app/pages/apps/kanban/TarefaMeta";
import { useEventoMentions } from "@/app/pages/apps/kanban/useEventoMentions";
import { AgendaField } from "@/app/pages/apps/kanban/Modals/EditTask/AgendaField";
import { DatePicker } from "@/components/shared/form/Datepicker";

/** Prazo com hora, 24 h; escolher só o dia já vem com 23:00. */
const OPCOES_PRAZO = {
  enableTime: true,
  time_24hr: true,
  dateFormat: "d/m/Y H:i",
  defaultHour: 23,
  defaultMinute: 0,
};

// ----------------------------------------------------------------------
// Tarefas (To Do) — quadros Kanban. Segue o desenho de Notas: cabeçalho com
// ícone, coluna "Quadros" à esquerda e o quadro num painel à direita, com
// busca, filtro de prioridade e a alternância Kanban/Lista. O estado continua
// no navegador (localStorage, via store do Kanban) e é o mesmo de antes.
// ----------------------------------------------------------------------

// Mesmo <select> de Minhas criações, no tom de campo dentro de painel.
const SELECT =
  "form-select dark:border-dark-500 dark:bg-dark-800 dark:text-dark-100 h-9 rounded-lg border border-gray-300 bg-white text-sm";

const ITEM_ATIVO =
  "bg-primary-600/10 text-primary-600 dark:bg-primary-400/10 dark:text-primary-400";
const ITEM_INATIVO =
  "dark:text-dark-200 dark:hover:bg-dark-600 text-gray-700 hover:bg-gray-100";

export default function ToDo() {
  const { pathname } = useLocation();
  const product = getCurrentProduct(pathname);

  return (
    <Page title={`Tarefas · ${product.name}`}>
      <BoardProvider>
        <ToDoConteudo />
      </BoardProvider>
    </Page>
  );
}

// ----------------------------------------------------------------------

function ToDoConteudo() {
  const { boards, currentBoard, setActiveBoardId, deleteBoard } =
    useBoardContext();
  const [view, setView] = useState<"kanban" | "lista">("kanban");
  const [busca, setBusca] = useState("");
  const [prioridade, setPrioridade] = useState("");

  const [addBoardOpen, addBoard] = useDisclosure(false);
  const [editBoardOpen, editBoard] = useDisclosure(false);
  const [addColOpen, addCol] = useDisclosure(false);
  const [addTaskOpen, addTask] = useDisclosure(false);

  const [aExcluir, setAExcluir] = useState<Board | null>(null);
  const [estadoConfirm, setEstadoConfirm] = useState<ModalState>("pending");

  // Vindo de um aviso de prazo (sino/toast): ?quadro=…&tarefa=… seleciona o
  // quadro e abre a tarefa. A URL é limpa em seguida.
  const [params, setParams] = useSearchParams();
  const [tarefaAberta, setTarefaAberta] = useState<string | null>(null);
  useEffect(() => {
    const quadro = params.get("quadro");
    const tarefa = params.get("tarefa");
    if (!quadro && !tarefa) return;
    if (quadro && boards.some((b) => b.id === quadro)) setActiveBoardId(quadro);
    if (tarefa) setTarefaAberta(tarefa);
    setParams({}, { replace: true });
  }, [params, boards, setActiveBoardId, setParams]);
  const abrirTarefa = (() => {
    if (!tarefaAberta || !currentBoard) return null;
    const task = currentBoard.tasks.find((t) => t.id === tarefaAberta);
    const column = currentBoard.columns.find((c) =>
      c.tasks.includes(tarefaAberta),
    );
    return task && column ? { task, column } : null;
  })();

  const filtrando = !!busca.trim() || !!prioridade;
  const limparFiltros = () => {
    setBusca("");
    setPrioridade("");
  };

  // Filtros (texto + prioridade) sobre o quadro atual: reduz as atividades e
  // as ids referenciadas por cada etapa.
  const filteredBoard = useMemo<Board | undefined>(() => {
    if (!currentBoard) return undefined;
    const termo = busca.trim().toLowerCase();
    const passa = (t: Task) =>
      (!termo || t.title.toLowerCase().includes(termo)) &&
      (!prioridade || t.priority === prioridade);
    const tasks = currentBoard.tasks.filter(passa);
    const okIds = new Set(tasks.map((t) => t.id));
    return {
      ...currentBoard,
      tasks,
      columns: currentBoard.columns.map((c) => ({
        ...c,
        tasks: c.tasks.filter((id) => okIds.has(id)),
      })),
    };
  }, [currentBoard, busca, prioridade]);

  const total = currentBoard?.tasks.length ?? 0;
  const concluidas =
    currentBoard?.columns.find((c) => c.slug === "concluido")?.tasks.length ??
    0;

  const editarQuadro = (b: Board) => {
    setActiveBoardId(b.id);
    editBoard.open();
  };

  return (
    <div className="transition-content flex min-h-0 w-full flex-col px-(--margin-x) py-6">
      {/* Cabeçalho */}
      <div className="flex items-center gap-3">
        <span className="bg-primary-600/10 text-primary-600 dark:bg-primary-400/10 dark:text-primary-400 grid size-11 place-items-center rounded-xl">
          <CheckDoubleIcon className="size-6" />
        </span>
        <div className="flex flex-col gap-0.5">
          <PageTitle
            help={{
              description: (
                <>
                  <p>
                    <strong>Tarefas</strong> organiza suas atividades em quadros
                    no estilo Kanban. Cada quadro tem etapas (como A fazer, Em
                    andamento e Concluído) e atividades que você arrasta de uma
                    etapa para outra.
                  </p>
                  <p>
                    Crie quantos quadros quiser na coluna à esquerda, adicione
                    etapas e atividades com prioridade, filtre por texto ou
                    prioridade e alterne entre a visão Kanban e a visão em
                    Lista. Tudo fica salvo no seu navegador.
                  </p>
                </>
              ),
            }}
          >
            Tarefas
          </PageTitle>
          <p className="dark:text-dark-300 text-sm text-gray-400">
            Organize suas atividades em quadros e acompanhe cada etapa.
          </p>
        </div>
      </div>

      {/* Corpo: duas colunas */}
      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
        <QuadrosPainel
          boards={boards}
          atual={currentBoard?.id}
          onSelecionar={setActiveBoardId}
          onNovo={addBoard.open}
          onEditar={editarQuadro}
          onExcluir={(b) => {
            setEstadoConfirm("pending");
            setAExcluir(b);
          }}
        />

        <section className="dark:border-dark-600 dark:bg-dark-700 flex min-w-0 flex-col rounded-xl border border-gray-200 bg-white">
          {!currentBoard || !filteredBoard ? (
            <div className="p-4">
              <EstadoVazio
                titulo="Nenhum quadro ainda."
                hint="Crie um quadro para começar a organizar suas atividades."
                acao={{ rotulo: "Criar quadro", onClick: addBoard.open }}
              />
            </div>
          ) : (
            <>
              {/* Cabeçalho do painel */}
              <div className="dark:border-dark-600 flex flex-col gap-3 border-b border-gray-200 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {/* No celular a coluna Quadros some: a troca vem daqui. */}
                    <select
                      value={currentBoard.id}
                      onChange={(e) => setActiveBoardId(e.target.value)}
                      aria-label="Quadro"
                      className={clsx(SELECT, "mb-2 w-full md:hidden")}
                    >
                      {boards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    <h3 className="dark:text-dark-100 truncate text-base font-semibold text-gray-800 max-md:hidden">
                      {currentBoard.name}
                    </h3>
                    <p className="dark:text-dark-300 text-xs-plus text-gray-400">
                      {total === 1 ? "1 atividade" : `${total} atividades`}
                      {total > 0 &&
                        ` · ${concluidas} ${concluidas === 1 ? "concluída" : "concluídas"}`}
                    </p>
                  </div>
                  <Button
                    color="primary"
                    onClick={addTask.open}
                    className="shrink-0 gap-1.5"
                  >
                    <PlusIcon className="size-4.5" />
                    Nova atividade
                  </Button>
                </div>

                <BarraFiltros
                  busca={busca}
                  onBusca={setBusca}
                  prioridade={prioridade}
                  onPrioridade={setPrioridade}
                  view={view}
                  onView={setView}
                  onAddEtapa={addCol.open}
                />
              </div>

              {/* Corpo do painel */}
              {filtrando && filteredBoard.tasks.length === 0 ? (
                <div className="p-4">
                  <EstadoVazio
                    titulo="Nenhuma atividade encontrada."
                    hint="Nada neste quadro combina com a busca ou a prioridade escolhida."
                    acao={{ rotulo: "Limpar filtros", onClick: limparFiltros }}
                  />
                </div>
              ) : view === "kanban" ? (
                <KanbanView board={filteredBoard} />
              ) : (
                <ListaView board={filteredBoard} />
              )}
            </>
          )}
        </section>
      </div>

      {abrirTarefa && (
        <EditTask
          isOpen
          close={() => setTarefaAberta(null)}
          data={abrirTarefa.task}
          columnData={abrirTarefa.column}
        />
      )}

      <AddBoard isOpen={addBoardOpen} close={addBoard.close} />
      <EditBoard isOpen={editBoardOpen} close={editBoard.close} />
      <AddColumn isOpen={addColOpen} close={addCol.close} />
      <NovaAtividadeModal isOpen={addTaskOpen} close={addTask.close} />

      <ConfirmModal
        show={aExcluir != null}
        onClose={() => setAExcluir(null)}
        onOk={() => {
          if (!aExcluir) return;
          deleteBoard(aExcluir.id);
          setEstadoConfirm("success");
        }}
        state={estadoConfirm}
        messages={{
          pending: {
            title: "Excluir este quadro?",
            description: `"${aExcluir?.name ?? "Este quadro"}" e as atividades dele saem das suas tarefas. Essa ação não pode ser desfeita.`,
            actionText: "Excluir",
          },
          success: {
            title: "Quadro excluído",
            description: "Ele não aparece mais nas suas tarefas.",
            actionText: "Ok",
          },
          error: {
            title: "Não foi possível excluir",
            description: "Tente de novo.",
            actionText: "Tentar de novo",
          },
        }}
      />
    </div>
  );
}

// ----------------------------------------------------------------------
// Coluna "Quadros" — mesmo desenho da coluna "Assuntos" de Notas. Some
// abaixo de md (a troca de quadro passa para o seletor do painel).
// ----------------------------------------------------------------------

function QuadrosPainel({
  boards,
  atual,
  onSelecionar,
  onNovo,
  onEditar,
  onExcluir,
}: {
  boards: Board[];
  atual?: string;
  onSelecionar: (id: string) => void;
  onNovo: () => void;
  onEditar: (b: Board) => void;
  onExcluir: (b: Board) => void;
}) {
  return (
    <aside className="dark:border-dark-600 dark:bg-dark-700 hidden flex-col self-start rounded-xl border border-gray-200 bg-white p-3 md:flex">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="dark:text-dark-200 text-tiny-plus font-semibold tracking-wider text-gray-500 uppercase">
          Quadros
        </span>
        <Button
          variant="flat"
          isIcon
          onClick={onNovo}
          className="size-7 rounded-lg"
          aria-label="Novo quadro"
          title="Novo quadro"
        >
          <PlusIcon className="size-4.5" />
        </Button>
      </div>

      {boards.length === 0 ? (
        <p className="dark:text-dark-300 text-xs-plus px-1 py-2 text-gray-400">
          Nenhum quadro ainda.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {boards.map((b) => (
            <li key={b.id} className="group/quadro">
              <div
                className={clsx(
                  "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors",
                  b.id === atual ? ITEM_ATIVO : ITEM_INATIVO,
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelecionar(b.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Squares2X2Icon className="size-4.5 shrink-0 stroke-[1.5]" />
                  <span className="min-w-0 flex-1 truncate">{b.name}</span>
                  {b.isPrivate && (
                    <LockClosedIcon
                      className="size-3.5 shrink-0 opacity-60"
                      aria-label="Quadro privado"
                    />
                  )}
                </button>
                <span className="dark:text-dark-300 text-tiny text-gray-400 group-hover/quadro:hidden">
                  {b.tasks.length}
                </span>
                <span className="hidden shrink-0 items-center gap-0.5 group-hover/quadro:flex">
                  <button
                    type="button"
                    onClick={() => onEditar(b)}
                    className="dark:hover:bg-dark-500 rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
                    aria-label="Editar quadro"
                    title="Editar"
                  >
                    <PencilSquareIcon className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onExcluir(b)}
                    className="rounded p-1 text-gray-400 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-500/10"
                    aria-label="Excluir quadro"
                    title="Excluir"
                  >
                    <TrashIcon className="size-4" />
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

// ----------------------------------------------------------------------
// Barra do painel: busca, prioridade, alternância Kanban/Lista e "+ Etapa".
// Busca no padrão de Minhas criações; alternância no de Documentos.
// ----------------------------------------------------------------------

function BarraFiltros({
  busca,
  onBusca,
  prioridade,
  onPrioridade,
  view,
  onView,
  onAddEtapa,
}: {
  busca: string;
  onBusca: (v: string) => void;
  prioridade: string;
  onPrioridade: (v: string) => void;
  view: "kanban" | "lista";
  onView: (v: "kanban" | "lista") => void;
  onAddEtapa: () => void;
}) {
  const opcoesView = [
    { id: "kanban" as const, label: "Kanban", Icon: Squares2X2Icon },
    { id: "lista" as const, label: "Lista", Icon: ListBulletIcon },
  ];

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="relative w-full lg:max-w-xs">
        <MagnifyingGlassIcon className="dark:text-dark-300 pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={busca}
          onChange={(e) => onBusca(e.target.value)}
          placeholder="Buscar atividades…"
          aria-label="Buscar atividades"
          className="form-input dark:border-dark-500 dark:bg-dark-800 dark:text-dark-100 dark:placeholder:text-dark-300 h-9 w-full rounded-lg border border-gray-300 bg-white ps-9 pe-9 text-sm placeholder:text-gray-400"
        />
        {busca && (
          <button
            type="button"
            onClick={() => onBusca("")}
            aria-label="Limpar busca"
            className="dark:text-dark-300 dark:hover:text-dark-100 absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-gray-400 hover:text-gray-700"
          >
            <XMarkIcon className="size-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <FunnelIcon className="dark:text-dark-300 size-4 text-gray-400" />
          <select
            value={prioridade}
            onChange={(e) => onPrioridade(e.target.value)}
            aria-label="Filtrar por prioridade"
            className={SELECT}
          >
            <option value="">Toda prioridade</option>
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <div
          role="group"
          aria-label="Visualização"
          className="dark:bg-dark-800 inline-flex shrink-0 rounded-lg bg-gray-200/70 p-1"
        >
          {opcoesView.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onView(id)}
              aria-pressed={view === id}
              aria-label={label}
              title={label}
              className={clsx(
                "grid size-7 place-items-center rounded-lg transition-colors",
                view === id
                  ? "bg-primary-500/15 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400"
                  : "dark:text-dark-300 dark:hover:text-dark-100 text-gray-500 hover:text-gray-700",
              )}
            >
              <Icon className="size-4.5" />
            </button>
          ))}
        </div>

        <Button
          onClick={onAddEtapa}
          variant="outlined"
          className="h-9 gap-1.5 rounded-lg"
        >
          <PlusIcon className="size-4.5" />
          Etapa
        </Button>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------
// Visão Kanban — reaproveita a coluna (etapa) do motor do Kanban, com
// arrastar-e-soltar. Altura fixa: cada etapa rola por dentro e o quadro
// rola na horizontal dentro do painel, sem empurrar a página.
// ----------------------------------------------------------------------

function KanbanView({ board }: { board: Board }) {
  return (
    <div
      className="custom-scrollbar flex h-[calc(100dvh-var(--header-h)-17rem)] min-h-[26rem] w-full items-start gap-x-4 overflow-x-auto overflow-y-hidden p-4"
      style={{ "--scrollbar-size": "0.5rem" } as React.CSSProperties}
    >
      {board.columns.map((column) => (
        <Column data={column} key={column.id} tasks={board.tasks} />
      ))}
      <AddColumnButton />
    </div>
  );
}

// ----------------------------------------------------------------------
// Visão Lista — atividades agrupadas por etapa. Clicar numa linha abre a
// mesma janela de edição do cartão.
// ----------------------------------------------------------------------

function ListaView({ board }: { board: Board }) {
  const { currentBoard } = useBoardContext();
  const [aberta, setAberta] = useState<{
    taskId: string;
    column: ColumnType;
  } | null>(null);

  const byId = useMemo(
    () => new Map(board.tasks.map((t) => [t.id, t])),
    [board.tasks],
  );
  // A janela edita a versão atual da atividade (não a filtrada).
  const tarefaAberta = aberta
    ? currentBoard?.tasks.find((t) => t.id === aberta.taskId)
    : undefined;

  return (
    <div className="flex flex-col gap-4 p-4">
      {board.columns.map((c) => {
        const tarefas = c.tasks
          .map((id) => byId.get(id))
          .filter((t): t is Task => !!t);
        return (
          <div
            key={c.id}
            className="dark:border-dark-500 dark:bg-dark-800 rounded-lg border border-gray-200 bg-gray-50 p-3"
          >
            <div className="mb-2 flex items-center gap-2 px-1">
              <span
                className={clsx(
                  "size-2 shrink-0 rounded-full",
                  c.color === "neutral"
                    ? "dark:bg-dark-300 bg-gray-400"
                    : `this:${c.color} bg-this`,
                )}
              />
              <h4 className="dark:text-dark-100 text-sm font-semibold text-gray-700">
                {c.name}
              </h4>
              <span className="dark:text-dark-300 text-tiny text-gray-400">
                {tarefas.length}
              </span>
            </div>
            {tarefas.length === 0 ? (
              <p className="dark:text-dark-400 text-xs-plus px-1 py-2 text-gray-400">
                Sem atividades nesta etapa.
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {tarefas.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setAberta({ taskId: t.id, column: c })}
                      className="dark:border-dark-600 dark:bg-dark-700 dark:hover:border-dark-450 flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-gray-300"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="dark:text-dark-100 block truncate text-sm text-gray-700">
                          {t.title}
                        </span>
                        <TarefaMeta
                          task={t}
                          concluida={c.slug === "concluido"}
                          className="mt-0.5"
                        />
                      </span>
                      {t.priority && <PrioridadeTag priority={t.priority} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {aberta && tarefaAberta && (
        <EditTask
          isOpen
          close={() => setAberta(null)}
          data={tarefaAberta}
          columnData={aberta.column}
        />
      )}
    </div>
  );
}

function PrioridadeTag({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority];
  return (
    <span
      className={clsx(
        "text-tiny-plus flex shrink-0 items-center gap-1 font-medium",
        meta.text,
      )}
    >
      <span className={clsx("size-2 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

// ----------------------------------------------------------------------
// Estado vazio — mesmo desenho do EstadoVazio de Minhas criações.
// ----------------------------------------------------------------------

function EstadoVazio({
  titulo,
  hint,
  acao,
}: {
  titulo: string;
  hint: string;
  acao?: { rotulo: string; onClick: () => void };
}) {
  return (
    <div className="dark:border-dark-600 grid place-items-center rounded-xl border border-dashed border-gray-300 px-6 py-16 text-center">
      <CheckDoubleIcon className="dark:text-dark-400 size-10 text-gray-300" />
      <p className="dark:text-dark-100 mt-3 text-sm font-medium text-gray-700">
        {titulo}
      </p>
      <p className="dark:text-dark-300 text-xs-plus mt-1 max-w-md text-gray-400">
        {hint}
      </p>
      {acao && (
        <Button
          variant="outlined"
          className="mt-4 rounded-lg"
          onClick={acao.onClick}
        >
          {acao.rotulo}
        </Button>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------
// Modal "Nova atividade" — modelo do modal de Notas: título, etapa de
// destino e prioridade.
// ----------------------------------------------------------------------

function NovaAtividadeModal({
  isOpen,
  close,
}: {
  isOpen: boolean;
  close: () => void;
}) {
  const { currentBoard, createTask } = useBoardContext();
  const [titulo, setTitulo] = useState("");
  const [etapa, setEtapa] = useState("");
  const [prioridade, setPrioridade] = useState("");
  const [prazo, setPrazo] = useState<Date>(() => prazoPadrao());
  const [recorrencia, setRecorrencia] = useState("");
  const [agenda, setAgenda] = useState<TarefaAgenda | undefined>();

  const colunas = currentBoard?.columns ?? [];
  const etapaId = etapa || colunas[0]?.id || "";

  // Evento ligado manda no prazo.
  const ligarAgenda = (v: TarefaAgenda | undefined) => {
    setAgenda(v);
    const p = v ? prazoDoEvento(v) : null;
    if (p) setPrazo(p);
  };

  // "@" no título menciona um evento da agenda.
  const tituloRef = useRef<HTMLInputElement>(null);
  const mencoes = useEventoMentions(
    tituloRef,
    (valor, cursor) => {
      setTitulo(valor);
      requestAnimationFrame(() => {
        tituloRef.current?.focus();
        tituloRef.current?.setSelectionRange(cursor, cursor);
      });
    },
    (e) => ligarAgenda(eventoParaTarefa(e)),
  );

  const limpar = () => {
    setTitulo("");
    setEtapa("");
    setPrioridade("");
    setPrazo(prazoPadrao());
    setRecorrencia("");
    setAgenda(undefined);
  };

  const criar = () => {
    const t = titulo.trim();
    if (!t || !etapaId) return;
    createTask(etapaId, {
      title: t,
      priority: (prioridade || undefined) as Priority | undefined,
      dueDate: prazo.toISOString(),
      recorrencia: (recorrencia || undefined) as Recorrencia | undefined,
      agenda,
    });
    limpar();
    close();
  };

  return (
    <Transition show={isOpen}>
      <Dialog onClose={close} className="relative z-60">
        <TransitionChild
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm transition-opacity dark:bg-black/40" />
        </TransitionChild>

        <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-4">
          <TransitionChild
            enter="ease-out duration-300"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-200"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <DialogPanel className="dark:bg-dark-750 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400 grid size-10 shrink-0 place-items-center rounded-xl">
                    <CheckDoubleIcon className="size-5" />
                  </span>
                  <div>
                    <DialogTitle className="dark:text-dark-50 text-base font-semibold text-gray-800">
                      Nova atividade
                    </DialogTitle>
                    <p className="dark:text-dark-300 text-xs-plus text-gray-500">
                      {currentBoard
                        ? `No quadro ${currentBoard.name}`
                        : "Escolha um quadro primeiro."}
                    </p>
                  </div>
                </div>
                <Button
                  onClick={close}
                  variant="flat"
                  isIcon
                  className="size-8 shrink-0 rounded-lg"
                  aria-label="Fechar"
                >
                  <XMarkIcon className="size-5" />
                </Button>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <Input
                    ref={tituloRef}
                    label="Título"
                    value={titulo}
                    autoFocus
                    onChange={(e) => {
                      setTitulo(e.target.value);
                      mencoes.sincronizar();
                    }}
                    onClick={mencoes.sincronizar}
                    onKeyUp={(e) => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight")
                        mencoes.sincronizar();
                    }}
                    onBlur={mencoes.fechar}
                    onKeyDown={(e) => {
                      if (mencoes.aoTeclar(e)) return;
                      if (e.key === "Enter") criar();
                    }}
                    placeholder="O que precisa ser feito?"
                  />
                  <p className="dark:text-dark-300 mt-1 text-xs text-gray-400">
                    Digite @ para ligar a um evento da agenda.
                  </p>
                  {mencoes.menu}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <Select
                    label="Etapa"
                    value={etapaId}
                    onChange={(e) => setEtapa(e.target.value)}
                    data={colunas.map((c) => ({ label: c.name, value: c.id }))}
                  />
                  <Select
                    label="Prioridade"
                    value={prioridade}
                    onChange={(e) => setPrioridade(e.target.value)}
                    data={[
                      { label: "Sem prioridade", value: "" },
                      ...PRIORITY_OPTIONS,
                    ]}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <DatePicker
                      label="Prazo"
                      options={OPCOES_PRAZO}
                      value={prazo}
                      onChange={(datas: Date[]) => datas[0] && setPrazo(datas[0])}
                      disabled={!!agenda}
                    />
                    {agenda && (
                      <p className="dark:text-dark-300 mt-1 text-xs text-gray-400">
                        Definido pela agenda.
                      </p>
                    )}
                  </div>
                  <Select
                    label="Recorrência"
                    value={recorrencia}
                    onChange={(e) => setRecorrencia(e.target.value)}
                    data={[
                      { label: "Não repete", value: "" },
                      ...RECORRENCIA_OPCOES,
                    ]}
                  />
                </div>
                <AgendaField value={agenda} onChange={ligarAgenda} />
              </div>

              <div className="mt-6 flex justify-end gap-3">
                <Button
                  variant="outlined"
                  className="rounded-lg"
                  onClick={close}
                >
                  Cancelar
                </Button>
                <Button
                  color="primary"
                  className="gap-1.5 rounded-lg"
                  disabled={!titulo.trim() || !etapaId}
                  onClick={criar}
                >
                  <PlusIcon className="size-4.5" />
                  Adicionar
                </Button>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
}
