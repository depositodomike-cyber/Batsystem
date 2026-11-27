// Criar / editar evento. `evento` nulo é criação (com `inicial` vindo do
// clique na grade). Só aparecem as agendas em que a pessoa pode escrever.
// Na edição vai a versão (etag) que a pessoa viu: se alguém mudou o evento
// no Google nesse meio-tempo, nada é sobrescrito.

import { useMemo, useState } from "react";
import { Dialog, DialogPanel, DialogTitle, Transition, TransitionChild } from "@headlessui/react";
import { toast } from "sonner";

import { Button, ScrollShadow } from "@/components/ui";
import {
  criarEventoAgendaApi,
  editarEventoAgendaApi,
  mensagemDoErro,
  type AgendaCalendario,
  type AgendaEvento,
} from "@/services/api/googleConectores";
import { isoLocal, paraInputData, paraInputHora, somarDias } from "./datas";

const CAMPO =
  "form-input dark:border-dark-450 dark:bg-dark-700 dark:text-dark-100 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
const ROTULO = "dark:text-dark-200 mb-1 block text-sm font-medium text-gray-600";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function separarEmails(texto: string): string[] {
  return [...new Set(texto.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

/** Evento recém-criado, como volta em `onSalvo`. */
export interface EventoCriado {
  id: string;
  link?: string;
  calendarioId: string;
  titulo: string;
  inicio: string;
  fim: string;
  diaInteiro: boolean;
}

export function EventoFormModal({
  aberto,
  evento,
  inicial,
  calendarios,
  onFechar,
  onSalvo,
}: {
  aberto: boolean;
  evento: AgendaEvento | null;
  inicial?: {
    inicio: Date;
    fim: Date;
    diaInteiro?: boolean;
    /** Pré-preenchimento (ex.: "Criar evento na agenda" de uma tarefa). */
    titulo?: string;
    descricao?: string;
  };
  calendarios: AgendaCalendario[];
  onFechar: () => void;
  /** Na criação, recebe o evento criado (para quem quiser ligá-lo a algo). */
  onSalvo: (criado?: EventoCriado) => void;
}) {
  const editando = !!evento;
  const gravaveis = useMemo(
    () => calendarios.filter((c) => c.acesso === "owner" || c.acesso === "writer"),
    [calendarios],
  );

  const ini = evento ? new Date(evento.inicio) : (inicial?.inicio ?? new Date());
  // Dia inteiro: o fim do Google é exclusivo — no formulário mostramos o último dia.
  const fimBruto = evento ? new Date(evento.fim) : (inicial?.fim ?? new Date(ini.getTime() + 3600_000));
  const diaInteiroInicial = evento?.diaInteiro ?? inicial?.diaInteiro ?? false;
  const fim = diaInteiroInicial && evento ? somarDias(fimBruto, -1) : fimBruto;
  const convidadosIniciais = (evento?.participantes ?? []).map((p) => p.email).join(", ");

  const [titulo, setTitulo] = useState(
    evento?.titulo === "(sem título)" ? "" : (evento?.titulo ?? inicial?.titulo ?? ""),
  );
  const [diaInteiro, setDiaInteiro] = useState(diaInteiroInicial);
  const [dataIni, setDataIni] = useState(paraInputData(ini));
  const [horaIni, setHoraIni] = useState(paraInputHora(ini));
  const [dataFim, setDataFim] = useState(paraInputData(fim));
  const [horaFim, setHoraFim] = useState(paraInputHora(fim));
  const [calendarioId, setCalendarioId] = useState(
    evento?.calendarioId ?? gravaveis.find((c) => c.primaria)?.id ?? gravaveis[0]?.id ?? "primary",
  );
  const [local, setLocal] = useState(evento?.local ?? "");
  const [descricao, setDescricao] = useState(evento?.descricao ?? inicial?.descricao ?? "");
  const [convidados, setConvidados] = useState(convidadosIniciais);
  const [comMeet, setComMeet] = useState(false);
  const [avisar, setAvisar] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    setErro(null);
    if (!titulo.trim()) return setErro("Dê um título ao evento.");
    const emails = separarEmails(convidados);
    const invalido = emails.find((e) => !EMAIL.test(e));
    if (invalido) return setErro(`E-mail inválido: ${invalido}`);

    const inicio = diaInteiro ? dataIni : isoLocal(dataIni, horaIni);
    const termino = diaInteiro ? paraInputData(somarDias(new Date(`${dataFim}T00:00:00`), 1)) : isoLocal(dataFim, horaFim);
    if (new Date(termino).getTime() <= new Date(inicio).getTime()) {
      return setErro("O fim precisa ser depois do início.");
    }

    const mudouConvidados = emails.join(",") !== separarEmails(convidadosIniciais).join(",");
    setSalvando(true);
    let criado: EventoCriado | undefined;
    try {
      if (evento) {
        await editarEventoAgendaApi(evento.calendarioId ?? "primary", evento.id, {
          titulo: titulo.trim(),
          inicio,
          fim: termino,
          diaInteiro,
          local,
          descricao,
          ...(mudouConvidados ? { participantes: emails } : {}),
          ...(comMeet ? { comMeet: true } : {}),
          avisarConvidados: emails.length > 0 && avisar,
          etag: evento.etag,
        });
        toast.success("Evento atualizado.");
      } else {
        const r = await criarEventoAgendaApi({
          titulo: titulo.trim(),
          inicio,
          fim: termino,
          diaInteiro,
          ...(local.trim() ? { local: local.trim() } : {}),
          ...(descricao.trim() ? { descricao: descricao.trim() } : {}),
          ...(emails.length ? { participantes: emails } : {}),
          calendarioId,
          ...(comMeet ? { comMeet: true } : {}),
        });
        toast.success(emails.length ? "Evento criado e convites enviados." : "Evento criado.");
        if (r.id) {
          criado = {
            id: r.id,
            link: r.link ?? undefined,
            calendarioId,
            titulo: titulo.trim(),
            inicio,
            fim: termino,
            diaInteiro,
          };
        }
      }
      onSalvo(criado);
      onFechar();
    } catch (err) {
      setErro(mensagemDoErro(err, "Não foi possível salvar o evento."));
    } finally {
      setSalvando(false);
    }
  };

  const temConvidados = separarEmails(convidados).length > 0;

  return (
    <Transition
      appear
      show={aberto}
      as={Dialog}
      className="fixed inset-0 z-100 flex flex-col items-center justify-center overflow-hidden px-4 py-6 sm:px-5"
      onClose={() => {
        if (!salvando) onFechar();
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
        className="dark:bg-dark-700 relative flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white"
      >
        <div className="shrink-0 px-5 pt-5 pb-3">
          <DialogTitle className="dark:text-dark-100 text-base font-semibold text-gray-800">
            {editando ? "Editar evento" : "Novo evento"}
          </DialogTitle>
        </div>

        <ScrollShadow className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          <div className="space-y-3">
            <input
              autoFocus
              className="dark:border-dark-450 dark:text-dark-50 focus:border-primary-600 w-full border-0 border-b-2 border-gray-200 bg-transparent px-1 py-2 text-xl outline-none"
              placeholder="Adicionar título"
              value={titulo}
              maxLength={200}
              onChange={(e) => setTitulo(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void salvar()}
            />

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
              <label className="col-span-1">
                <span className={ROTULO}>Início</span>
                <input type="date" className={CAMPO} value={dataIni} onChange={(e) => {
                  setDataIni(e.target.value);
                  if (e.target.value > dataFim) setDataFim(e.target.value);
                }} />
              </label>
              {!diaInteiro && (
                <label>
                  <span className={ROTULO}>&nbsp;</span>
                  <input type="time" className={CAMPO} value={horaIni} onChange={(e) => setHoraIni(e.target.value)} />
                </label>
              )}
              <label className="col-span-1">
                <span className={ROTULO}>Fim</span>
                <input type="date" className={CAMPO} value={dataFim} min={dataIni} onChange={(e) => setDataFim(e.target.value)} />
              </label>
              {!diaInteiro && (
                <label>
                  <span className={ROTULO}>&nbsp;</span>
                  <input type="time" className={CAMPO} value={horaFim} onChange={(e) => setHoraFim(e.target.value)} />
                </label>
              )}
            </div>
            <label className="dark:text-dark-200 flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" className="form-checkbox" checked={diaInteiro} onChange={(e) => setDiaInteiro(e.target.checked)} />
              Dia inteiro
            </label>

            <label className="block">
              <span className={ROTULO}>Agenda</span>
              <select
                className={`${CAMPO} form-select`}
                value={calendarioId}
                disabled={editando}
                onChange={(e) => setCalendarioId(e.target.value)}
              >
                {gravaveis.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className={ROTULO}>Convidados</span>
              <input
                className={CAMPO}
                placeholder="e-mails separados por vírgula"
                value={convidados}
                onChange={(e) => setConvidados(e.target.value)}
              />
            </label>

            {!evento?.reuniaoUrl && (
              <label className="dark:text-dark-200 flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" className="form-checkbox" checked={comMeet} onChange={(e) => setComMeet(e.target.checked)} />
                Adicionar videoconferência do Google Meet
              </label>
            )}

            <label className="block">
              <span className={ROTULO}>Local</span>
              <input className={CAMPO} value={local} maxLength={300} onChange={(e) => setLocal(e.target.value)} />
            </label>

            <label className="block">
              <span className={ROTULO}>Descrição</span>
              <textarea className={`${CAMPO} form-textarea min-h-24`} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
            </label>

            {editando && temConvidados && (
              <label className="dark:text-dark-200 flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" className="form-checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
                Avisar os convidados da mudança
              </label>
            )}
            {!editando && temConvidados && (
              <p className="dark:text-dark-300 text-xs text-gray-500">O Google envia o convite aos convidados ao salvar.</p>
            )}
          </div>
        </ScrollShadow>

        <div className="dark:border-dark-500 flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 px-5 py-3">
          <p className="min-w-0 text-sm text-red-600 dark:text-red-400">{erro}</p>
          <div className="flex shrink-0 gap-2">
            <Button variant="flat" onClick={onFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button color="primary" onClick={salvar} disabled={salvando || gravaveis.length === 0}>
              {salvando ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </div>
      </TransitionChild>
    </Transition>
  );
}
