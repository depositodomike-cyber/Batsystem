// Cartão do evento ao clicar (como o popover do Google Agenda): dados do
// evento e só as ações que a conexão e o papel da pessoa permitem — editar e
// excluir (organizador/agenda gravável), responder convite (convidada),
// salvar no Repositório e abrir no Google.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import {
  ArrowTopRightOnSquareIcon,
  Bars3BottomLeftIcon,
  CalendarIcon,
  MapPinIcon,
  PencilIcon,
  TrashIcon,
  UsersIcon,
  VideoCameraIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";

import { Button } from "@/components/ui";
import {
  excluirEventoAgendaApi,
  mensagemDoErro,
  responderConviteApi,
  type AgendaCalendario,
  type AgendaEvento,
  type CapacidadesAgenda,
  type RespostaConvite,
} from "@/services/api/googleConectores";
import { SalvarNaMemoriaButton } from "../SalvarNaMemoria";
import { PASTA_MEMORIA } from "../memoria-pastas";
import { corDoEvento } from "./cores";
import { fmtHora, mesmoDia } from "./datas";
import { notaDoEvento } from "./nota";

const LARGURA = 400;

function quandoDoEvento(e: AgendaEvento): string {
  const ini = new Date(e.inicio);
  const fim = new Date(e.fim);
  const dia = (d: Date) =>
    d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  if (e.diaInteiro) {
    const ultimo = new Date(fim.getTime() - 1);
    return mesmoDia(ini, ultimo) ? dia(ini) : `${dia(ini)} – ${dia(ultimo)}`;
  }
  if (mesmoDia(ini, fim)) return `${dia(ini)} · ${fmtHora(ini)} – ${fmtHora(fim)}`;
  return `${dia(ini)}, ${fmtHora(ini)} – ${dia(fim)}, ${fmtHora(fim)}`;
}

const RESPOSTAS: { id: Exclude<RespostaConvite, "needsAction">; rotulo: string }[] = [
  { id: "accepted", rotulo: "Sim" },
  { id: "declined", rotulo: "Não" },
  { id: "tentative", rotulo: "Talvez" },
];

export function EventoDetalhe({
  evento,
  alvo,
  agenda,
  capacidades,
  onFechar,
  onEditar,
  onMudou,
}: {
  evento: AgendaEvento;
  alvo: HTMLElement | null;
  agenda?: AgendaCalendario;
  capacidades: CapacidadesAgenda;
  onFechar: () => void;
  onEditar: (e: AgendaEvento) => void;
  onMudou: () => void;
}) {
  const painel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [avisar, setAvisar] = useState(true);
  const [ocupado, setOcupado] = useState(false);

  const podeEditar = capacidades.eventos && !!evento.podeEditar;
  const podeResponder = capacidades.eventos && !!evento.minhaResposta;
  const cal = evento.calendarioId ?? "primary";

  // Ao lado do evento clicado; em tela estreita, centralizado.
  useLayoutEffect(() => {
    const el = painel.current;
    const r = alvo?.getBoundingClientRect();
    const w = Math.min(LARGURA, window.innerWidth - 16);
    const h = el?.offsetHeight ?? 320;
    let left: number;
    let top: number;
    if (!r || window.innerWidth < 640) {
      left = (window.innerWidth - w) / 2;
      top = Math.max(8, (window.innerHeight - h) / 2);
    } else {
      left = r.right + 8 + w < window.innerWidth ? r.right + 8 : r.left - w - 8;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      top = Math.max(8, Math.min(r.top, window.innerHeight - h - 8));
    }
    setPos({ top, left });
  }, [alvo, evento, confirmando]);

  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => ev.key === "Escape" && !ocupado && onFechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onFechar, ocupado]);

  const excluir = async () => {
    setOcupado(true);
    try {
      await excluirEventoAgendaApi(cal, evento.id, {
        etag: evento.etag,
        avisar: !!evento.participantes?.length && avisar,
      });
      toast.success("Evento excluído.");
      onMudou();
      onFechar();
    } catch (err) {
      toast.error(mensagemDoErro(err, "Não foi possível excluir o evento."));
    } finally {
      setOcupado(false);
    }
  };

  const responder = async (r: Exclude<RespostaConvite, "needsAction">) => {
    setOcupado(true);
    try {
      await responderConviteApi(cal, evento.id, r);
      toast.success("Resposta enviada ao organizador.");
      onMudou();
      onFechar();
    } catch (err) {
      toast.error(mensagemDoErro(err, "Não foi possível responder o convite."));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="fixed inset-0 z-60" onMouseDown={(ev) => ev.target === ev.currentTarget && !ocupado && onFechar()}>
      <div
        ref={painel}
        role="dialog"
        aria-label={evento.titulo}
        className="shadow-soft dark:bg-dark-750 dark:border-dark-500 absolute max-h-[85vh] overflow-y-auto rounded-2xl border border-gray-200 bg-white"
        style={{
          width: Math.min(LARGURA, typeof window !== "undefined" ? window.innerWidth - 16 : LARGURA),
          top: pos?.top ?? -9999,
          left: pos?.left ?? -9999,
        }}
      >
        {/* Ações */}
        <div className="flex items-center justify-end gap-0.5 px-2 pt-2">
          {podeEditar && (
            <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Editar evento" title="Editar evento" onClick={() => onEditar(evento)}>
              <PencilIcon className="size-4.5" />
            </Button>
          )}
          {podeEditar && (
            <Button
              variant="flat"
              isIcon
              className="size-9 rounded-full"
              aria-label="Excluir evento"
              title="Excluir evento"
              onClick={() => setConfirmando(true)}
            >
              <TrashIcon className="size-4.5" />
            </Button>
          )}
          {evento.link && (
            <Button
              component="a"
              href={evento.link}
              target="_blank"
              rel="noreferrer"
              variant="flat"
              isIcon
              className="size-9 rounded-full"
              aria-label="Abrir no Google Agenda"
              title="Abrir no Google Agenda"
            >
              <ArrowTopRightOnSquareIcon className="size-4.5" />
            </Button>
          )}
          <Button variant="flat" isIcon className="size-9 rounded-full" aria-label="Fechar" onClick={onFechar}>
            <XMarkIcon className="size-5" />
          </Button>
        </div>

        <div className="space-y-3 px-5 pb-4">
          <div className="flex gap-3">
            <span className="mt-1.5 size-3.5 shrink-0 rounded" style={{ backgroundColor: corDoEvento(evento) }} />
            <div className="min-w-0">
              <h3 className={clsx("dark:text-dark-50 text-lg leading-snug text-gray-900", evento.minhaResposta === "declined" && "line-through")}>
                {evento.titulo}
              </h3>
              <p className="dark:text-dark-200 text-sm text-gray-600 first-letter:uppercase">{quandoDoEvento(evento)}</p>
              {evento.recorrente && <p className="dark:text-dark-300 text-xs text-gray-500">Evento recorrente</p>}
            </div>
          </div>

          {evento.reuniaoUrl && (
            <div className="flex items-center gap-3">
              <VideoCameraIcon className="dark:text-dark-300 size-5 shrink-0 text-gray-500" />
              <Button component="a" href={evento.reuniaoUrl} target="_blank" rel="noreferrer" color="primary" className="h-8 rounded-lg px-3 text-sm">
                Entrar na reunião
              </Button>
            </div>
          )}

          {evento.local && (
            <div className="dark:text-dark-200 flex gap-3 text-sm text-gray-700">
              <MapPinIcon className="dark:text-dark-300 size-5 shrink-0 text-gray-500" />
              <span className="min-w-0 break-words">{evento.local}</span>
            </div>
          )}

          {!!evento.participantes?.length && (
            <div className="dark:text-dark-200 flex gap-3 text-sm text-gray-700">
              <UsersIcon className="dark:text-dark-300 size-5 shrink-0 text-gray-500" />
              <div className="min-w-0">
                <p className="font-medium">{evento.participantes.length} convidados</p>
                <ul className="mt-1 max-h-36 space-y-0.5 overflow-y-auto">
                  {evento.participantes.map((p) => (
                    <li key={p.email} className="truncate text-xs">
                      {p.nome || p.email}
                      {p.organizador && <span className="dark:text-dark-300 text-gray-500"> · organizador</span>}
                      {p.confirmacao && <span className="dark:text-dark-300 text-gray-500"> · {p.confirmacao}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {evento.descricao && (
            <div className="dark:text-dark-200 flex gap-3 text-sm text-gray-700">
              <Bars3BottomLeftIcon className="dark:text-dark-300 size-5 shrink-0 text-gray-500" />
              <p className="max-h-40 min-w-0 overflow-y-auto break-words whitespace-pre-line">{evento.descricao}</p>
            </div>
          )}

          <div className="dark:text-dark-200 flex gap-3 text-sm text-gray-700">
            <CalendarIcon className="dark:text-dark-300 size-5 shrink-0 text-gray-500" />
            <span>
              {agenda?.nome ?? "Agenda"}
              {evento.organizador && <span className="dark:text-dark-300 text-gray-500"> · organizado por {evento.organizador}</span>}
            </span>
          </div>

          {confirmando ? (
            <div className="dark:border-dark-500 dark:bg-dark-700 space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <p className="dark:text-dark-100 text-sm font-medium text-gray-800">Excluir este evento?</p>
              {evento.recorrente && (
                <p className="dark:text-dark-300 text-xs text-gray-500">Só esta ocorrência é excluída; o resto da série continua.</p>
              )}
              {!!evento.participantes?.length && (
                <label className="dark:text-dark-200 flex items-center gap-2 text-xs text-gray-600">
                  <input type="checkbox" className="form-checkbox" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
                  Avisar os convidados do cancelamento
                </label>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="flat" className="h-8 rounded-lg px-3 text-sm" disabled={ocupado} onClick={() => setConfirmando(false)}>
                  Cancelar
                </Button>
                <Button color="error" className="h-8 rounded-lg px-3 text-sm" disabled={ocupado} onClick={excluir}>
                  {ocupado ? "Excluindo…" : "Excluir"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="dark:border-dark-500 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
              {podeResponder ? (
                <div className="flex items-center gap-1.5">
                  <span className="dark:text-dark-200 mr-1 text-xs text-gray-600">Vai participar?</span>
                  {RESPOSTAS.map((r) => (
                    <Button
                      key={r.id}
                      variant={evento.minhaResposta === r.id ? "filled" : "outlined"}
                      color={evento.minhaResposta === r.id ? "primary" : "neutral"}
                      className="h-7 rounded-full px-3 text-xs"
                      disabled={ocupado}
                      onClick={() => responder(r.id)}
                    >
                      {r.rotulo}
                    </Button>
                  ))}
                </div>
              ) : (
                <span />
              )}
              <SalvarNaMemoriaButton
                pasta={PASTA_MEMORIA.reunioes}
                titulo={`${evento.titulo} — ${new Date(evento.inicio).toLocaleDateString("pt-BR")}`}
                tags={["reuniao", "google-calendar"]}
                conteudo={notaDoEvento(evento)}
                pessoas={(evento.participantes ?? []).map((p) => p.nome || p.email)}
                rotulo="Salvar no Repositório"
                rotuloSalvo="No Repositório"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
