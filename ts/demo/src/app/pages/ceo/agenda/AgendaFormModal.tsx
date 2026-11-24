// Criar / configurar uma agenda (calendário). Nome, descrição e fuso só
// mudam nas agendas criadas pelo Oracle (limite do escopo calendar.app.created);
// a cor é da lista da pessoa e vale para qualquer agenda (escopo próprio).

import { useState } from "react";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import { CheckIcon } from "@heroicons/react/20/solid";
import clsx from "clsx";
import { toast } from "sonner";

import { Button } from "@/components/ui";
import {
  criarAgendaApi,
  editarAgendaApi,
  excluirAgendaApi,
  mensagemDoErro,
  type AgendaCalendario,
  type CapacidadesAgenda,
} from "@/services/api/googleConectores";
import { PALETA_AGENDAS } from "./cores";

const CAMPO =
  "form-input dark:border-dark-450 dark:bg-dark-700 dark:text-dark-100 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
const ROTULO = "dark:text-dark-200 mb-1 block text-sm font-medium text-gray-600";

const FUSO_LOCAL = Intl.DateTimeFormat().resolvedOptions().timeZone;
const FUSOS = [
  ...new Set([
    FUSO_LOCAL,
    "America/Sao_Paulo",
    "America/Manaus",
    "America/Recife",
    "America/Noronha",
    "America/Rio_Branco",
    "America/New_York",
    "Europe/Lisbon",
    "UTC",
  ]),
];

export function AgendaFormModal({
  aberto,
  agenda,
  capacidades,
  onFechar,
  onSalvo,
}: {
  aberto: boolean;
  /** Nula = criar. */
  agenda: AgendaCalendario | null;
  capacidades: CapacidadesAgenda;
  onFechar: () => void;
  onSalvo: (id?: string) => void;
}) {
  const editando = !!agenda;
  const editaDados = !agenda || (agenda.criadaPeloOracle && capacidades.criarAgendas);
  const [nome, setNome] = useState(agenda?.nome ?? "");
  const [descricao, setDescricao] = useState(agenda?.descricao ?? "");
  const [fuso, setFuso] = useState(agenda?.fuso ?? FUSO_LOCAL);
  const [cor, setCor] = useState<string | undefined>(agenda?.cor);
  const [ocupado, setOcupado] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    if (editaDados && !nome.trim()) return setErro("Dê um nome à agenda.");
    setOcupado(true);
    try {
      if (agenda) {
        await editarAgendaApi(agenda.id, {
          ...(editaDados ? { nome: nome.trim(), descricao, fuso } : {}),
          ...(capacidades.lista && cor && cor !== agenda.cor ? { cor } : {}),
        });
        toast.success("Agenda atualizada.");
        onSalvo(agenda.id);
      } else {
        const r = await criarAgendaApi({
          nome: nome.trim(),
          ...(descricao.trim() ? { descricao: descricao.trim() } : {}),
          fuso,
          ...(capacidades.lista && cor ? { cor } : {}),
        });
        toast.success("Agenda criada.");
        onSalvo(r.id);
      }
      onFechar();
    } catch (err) {
      setErro(mensagemDoErro(err, "Não foi possível salvar a agenda."));
    } finally {
      setOcupado(false);
    }
  };

  const excluir = async () => {
    if (!agenda) return;
    setOcupado(true);
    try {
      await excluirAgendaApi(agenda.id);
      toast.success("Agenda excluída.");
      onSalvo();
      onFechar();
    } catch (err) {
      setErro(mensagemDoErro(err, "Não foi possível excluir a agenda."));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Transition
      appear
      show={aberto}
      as={Dialog}
      className="fixed inset-0 z-100 flex flex-col items-center justify-center overflow-hidden px-4 py-6 sm:px-5"
      onClose={() => {
        if (!ocupado) onFechar();
      }}
    >
      <TransitionChild
        as="div"
        enter="ease-out duration-200"
        enterFrom="opacity-0"
        enterTo="opacity-100"
        leave="ease-in duration-150"
        leaveFrom="opacity-100"
        leaveTo="opacity-0"
        className="absolute inset-0 bg-gray-900/50 transition-opacity dark:bg-black/40"
      />
      <TransitionChild
        as={DialogPanel}
        enter="ease-out duration-200"
        enterFrom="opacity-0"
        enterTo="opacity-100"
        leave="ease-in duration-150"
        leaveFrom="opacity-100"
        leaveTo="opacity-0"
        className="dark:bg-dark-700 relative flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white"
      >
        <div className="shrink-0 px-5 pt-5 pb-3">
          <DialogTitle className="dark:text-dark-100 text-base font-semibold text-gray-800">
            {editando ? "Configurações da agenda" : "Criar nova agenda"}
          </DialogTitle>
          {editando && !editaDados && (
            <p className="dark:text-dark-300 mt-1 text-xs text-gray-500">
              Esta agenda não foi criada pelo Oracle: nome e descrição só mudam no Google Agenda.
            </p>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
          <label className="block">
            <span className={ROTULO}>Nome</span>
            <input autoFocus className={CAMPO} value={nome} maxLength={200} disabled={!editaDados} onChange={(e) => setNome(e.target.value)} />
          </label>
          <label className="block">
            <span className={ROTULO}>Descrição</span>
            <textarea className={`${CAMPO} form-textarea min-h-20`} value={descricao} disabled={!editaDados} onChange={(e) => setDescricao(e.target.value)} />
          </label>
          <label className="block">
            <span className={ROTULO}>Fuso horário</span>
            <select className={`${CAMPO} form-select`} value={fuso} disabled={!editaDados} onChange={(e) => setFuso(e.target.value)}>
              {[...new Set([fuso, ...FUSOS])].map((f) => (
                <option key={f} value={f}>
                  {f.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          {capacidades.lista && (
            <div>
              <span className={ROTULO}>Cor</span>
              <div className="flex flex-wrap gap-2">
                {PALETA_AGENDAS.map((p) => (
                  <button
                    key={p.cor}
                    type="button"
                    title={p.nome}
                    aria-label={p.nome}
                    onClick={() => setCor(p.cor)}
                    className="flex size-7 items-center justify-center rounded-full ring-offset-2 hover:ring-2 hover:ring-gray-300 dark:ring-offset-transparent"
                    style={{ backgroundColor: p.cor }}
                  >
                    {cor?.toLowerCase() === p.cor && <CheckIcon className="size-4 text-white" />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {editando && editaDados && (
            <div className="dark:border-dark-500 border-t border-gray-200 pt-3">
              {confirmarExclusao ? (
                <div className="space-y-2">
                  <p className="dark:text-dark-100 text-sm text-gray-800">
                    Excluir <strong>{agenda?.nome}</strong> e todos os eventos dela? Isso não pode ser desfeito.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="flat" className="h-8 rounded-lg px-3 text-sm" disabled={ocupado} onClick={() => setConfirmarExclusao(false)}>
                      Cancelar
                    </Button>
                    <Button color="error" className="h-8 rounded-lg px-3 text-sm" disabled={ocupado} onClick={excluir}>
                      Excluir agenda
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className={clsx("text-sm font-medium text-red-600 hover:underline dark:text-red-400")}
                  onClick={() => setConfirmarExclusao(true)}
                >
                  Excluir agenda
                </button>
              )}
            </div>
          )}
        </div>

        <div className="dark:border-dark-500 flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 px-5 py-3">
          <p className="min-w-0 text-sm text-red-600 dark:text-red-400">{erro}</p>
          <div className="flex shrink-0 gap-2">
            <Button variant="flat" onClick={onFechar} disabled={ocupado}>
              Cancelar
            </Button>
            <Button color="primary" onClick={salvar} disabled={ocupado || (!editaDados && !capacidades.lista)}>
              {ocupado ? "Salvando…" : editando ? "Salvar" : "Criar agenda"}
            </Button>
          </div>
        </div>
      </TransitionChild>
    </Transition>
  );
}
