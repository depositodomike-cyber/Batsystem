// ----------------------------------------------------------------------
// Gatilho "@" no título da tarefa — mencionar um EVENTO da agenda.
//
// Clone do gatilho de agentes (components/shared/MemoriaMentions/
// useAgenteMentions.tsx): mesma detecção pelo cursor, mesma medição de caret
// e mesmo menu em portal com posição fixa. A fonte são os eventos dos
// próximos 30 dias; escolher um troca "@reu" pelo nome do evento e liga a
// tarefa a ele (o prazo passa a ser o fim do evento).
// ----------------------------------------------------------------------

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDaysIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

import {
  caretCoords,
  type CaretPos,
} from "@/components/shared/MemoriaMentions/caret";
import type { AgendaEvento } from "@/services/api/googleConectores";
import { rotuloEvento, useEventosAgenda } from "./agendaTarefa";

type Campo = HTMLInputElement | HTMLTextAreaElement;

const GATILHO = /(^|\s)@([\p{L}\p{N}]{0,40})$/u;
const LARGURA = 320;

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export interface EventoMentions {
  aberto: boolean;
  sincronizar: () => void;
  aoTeclar: (e: KeyboardEvent<Campo>) => boolean;
  fechar: () => void;
  menu: ReactNode;
}

export function useEventoMentions<T extends Campo = Campo>(
  ref: RefObject<T | null>,
  aplicar: (valor: string, cursor: number) => void,
  onEscolher: (evento: AgendaEvento) => void,
): EventoMentions {
  const [gatilho, setGatilho] = useState<{ inicio: number; query: string } | null>(null);
  const [pos, setPos] = useState<CaretPos | null>(null);
  const [ativo, setAtivo] = useState(0);
  // Só busca a agenda depois do primeiro "@".
  const [usado, setUsado] = useState(false);
  const estado = useEventosAgenda(usado);

  const itens = useMemo(() => {
    if (!gatilho || estado.tipo !== "ok") return [];
    const termo = normalizar(gatilho.query.trim());
    if (!termo) return estado.eventos.slice(0, 30);
    return estado.eventos
      .filter((e) =>
        normalizar(e.titulo)
          .split(/\s+/)
          .some((p) => p.startsWith(termo)) ||
        normalizar(e.titulo).includes(termo),
      )
      .slice(0, 30);
  }, [estado, gatilho]);

  const aberto = gatilho !== null && pos !== null;

  const fechar = useCallback(() => {
    setGatilho(null);
    setPos(null);
    setAtivo(0);
  }, []);

  const sincronizar = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const cursor = el.selectionStart ?? el.value.length;
    const m = el.value.slice(0, cursor).match(GATILHO);
    if (!m || m.index === undefined) {
      if (gatilho) fechar();
      return;
    }
    const g = { inicio: m.index + m[1].length, query: m[2] };
    setUsado(true);
    if (!gatilho || gatilho.inicio !== g.inicio || gatilho.query !== g.query) {
      setGatilho(g);
      setAtivo(0);
    }
    setPos(caretCoords(el, cursor));
  }, [ref, gatilho, fechar]);

  useEffect(() => {
    if (!aberto) return;
    const ao = () => fechar();
    window.addEventListener("resize", ao);
    return () => window.removeEventListener("resize", ao);
  }, [aberto, fechar]);

  const escolher = useCallback(
    (evento: AgendaEvento) => {
      const el = ref.current;
      if (!el || !gatilho) return;
      const cursor = el.selectionStart ?? el.value.length;
      const antes = el.value.slice(0, gatilho.inicio);
      const depois = el.value.slice(cursor);
      const espaco = depois.startsWith(" ") || !depois ? "" : " ";
      const valor = antes + evento.titulo + espaco + depois;
      fechar();
      aplicar(valor, (antes + evento.titulo + espaco).length);
      onEscolher(evento);
    },
    [ref, gatilho, aplicar, fechar, onEscolher],
  );

  const aoTeclar = useCallback(
    (e: KeyboardEvent<Campo>): boolean => {
      if (!aberto) return false;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const passo = e.key === "ArrowDown" ? 1 : -1;
        setAtivo((i) =>
          itens.length ? (i + passo + itens.length) % itens.length : 0,
        );
        return true;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        const alvo = itens[ativo];
        if (!alvo) return false;
        e.preventDefault();
        e.stopPropagation();
        escolher(alvo);
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        fechar();
        return true;
      }
      return false;
    },
    [aberto, itens, ativo, escolher, fechar],
  );

  const menu = aberto ? (
    <MenuEventos
      itens={itens}
      ativo={ativo}
      pos={pos!}
      mensagem={
        estado.tipo === "carregando"
          ? "Lendo a agenda…"
          : estado.tipo === "nao-conectado"
            ? "Conecte o Google Calendar em Conectores para mencionar eventos."
            : estado.tipo === "erro"
              ? estado.mensagem
              : itens.length === 0
                ? `Nenhum evento nos próximos 30 dias${gatilho?.query ? ` com “${gatilho.query}”` : ""}.`
                : null
      }
      onEscolher={escolher}
      onAtivar={setAtivo}
    />
  ) : null;

  return { aberto, sincronizar, aoTeclar, fechar, menu };
}

function MenuEventos({
  itens,
  ativo,
  pos,
  mensagem,
  onEscolher,
  onAtivar,
}: {
  itens: AgendaEvento[];
  ativo: number;
  pos: CaretPos;
  mensagem: string | null;
  onEscolher: (e: AgendaEvento) => void;
  onAtivar: (i: number) => void;
}) {
  const listaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listaRef.current
      ?.querySelector<HTMLElement>(`[data-indice="${ativo}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [ativo]);

  const alturaEstimada = Math.min(itens.length + 1, 7) * 48 + 32;
  const abaixo = pos.top + pos.alturaLinha + alturaEstimada < window.innerHeight;
  const left = Math.max(8, Math.min(pos.left, window.innerWidth - LARGURA - 8));
  const estilo = abaixo
    ? { left, top: pos.top + pos.alturaLinha + 4 }
    : { left, bottom: window.innerHeight - pos.top + 4 };

  return createPortal(
    <div
      style={{ position: "fixed", width: LARGURA, ...estilo }}
      className="dark:border-dark-500 dark:bg-dark-750 z-[999] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg shadow-gray-200/60 dark:shadow-none"
      onMouseDown={(e) => e.preventDefault()}
    >
      <p className="dark:text-dark-300 text-tiny px-3 pt-2 pb-1 font-semibold tracking-wide text-gray-400 uppercase">
        Eventos da agenda
      </p>
      {mensagem ? (
        <p className="dark:text-dark-300 text-xs-plus px-3 pb-3 text-gray-500">
          {mensagem}
        </p>
      ) : (
        <div ref={listaRef} className="max-h-72 overflow-y-auto pb-1">
          {itens.map((e, i) => (
            <button
              key={`${e.calendarioId ?? ""}-${e.id}`}
              type="button"
              data-indice={i}
              onMouseDown={(ev) => {
                ev.preventDefault();
                onEscolher(e);
              }}
              onMouseEnter={() => onAtivar(i)}
              className={clsx(
                "flex w-full items-start gap-2 px-3 py-1.5 text-left transition-colors",
                i === ativo
                  ? "bg-primary-600/10 dark:bg-primary-400/10"
                  : "dark:hover:bg-dark-600 hover:bg-gray-100",
              )}
            >
              <CalendarDaysIcon className="text-primary-600 dark:text-primary-400 mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">
                <span className="dark:text-dark-100 block truncate text-sm text-gray-800">
                  {e.titulo}
                </span>
                <span className="dark:text-dark-300 block text-xs text-gray-400">
                  {rotuloEvento(e)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
