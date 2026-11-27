// ----------------------------------------------------------------------
// Ligação tarefa ↔ Google Calendar.
//
// Os eventos vêm da API que a tela Agenda já usa (próximos 30 dias). O
// carregamento fica em cache por alguns minutos e é compartilhado entre o
// campo "Agenda" da tarefa e o "@" do título, para não repetir a chamada a
// cada tecla.
// ----------------------------------------------------------------------

import { useEffect, useState } from "react";

import {
  ehNaoConectado,
  listarEventosJanelaApi,
  mensagemDoErro,
  type AgendaEvento,
} from "@/services/api/googleConectores";
import type { TarefaAgenda } from "./data";

const DIAS = 30;
const VALIDADE_MS = 3 * 60_000;

export type EstadoEventos =
  | { tipo: "carregando" }
  | { tipo: "ok"; eventos: AgendaEvento[] }
  | { tipo: "nao-conectado" }
  | { tipo: "erro"; mensagem: string };

let cache: { em: number; promessa: Promise<EstadoEventos> } | null = null;

function buscar(): Promise<EstadoEventos> {
  if (cache && Date.now() - cache.em < VALIDADE_MS) return cache.promessa;
  const inicio = new Date();
  inicio.setHours(0, 0, 0, 0);
  const fim = new Date(inicio.getTime());
  fim.setDate(fim.getDate() + DIAS);
  const promessa = listarEventosJanelaApi(inicio, fim)
    .then(({ eventos }): EstadoEventos => ({
      tipo: "ok",
      eventos: eventos
        .filter((e) => !e.cancelado)
        .sort((a, b) => a.inicio.localeCompare(b.inicio)),
    }))
    .catch((err): EstadoEventos => {
      cache = null; // erro não fica em cache: a próxima abertura tenta de novo
      return ehNaoConectado(err)
        ? { tipo: "nao-conectado" }
        : {
            tipo: "erro",
            mensagem: mensagemDoErro(err, "Não foi possível ler a agenda."),
          };
    });
  cache = { em: Date.now(), promessa };
  return promessa;
}

/** Eventos dos próximos 30 dias. `ativo=false` não busca (ex.: menu fechado). */
export function useEventosAgenda(ativo = true): EstadoEventos {
  const [estado, setEstado] = useState<EstadoEventos>({ tipo: "carregando" });
  useEffect(() => {
    if (!ativo) return;
    let vivo = true;
    void buscar().then((r) => vivo && setEstado(r));
    return () => {
      vivo = false;
    };
  }, [ativo]);
  return estado;
}

/** Esquece o cache (ex.: depois de criar um evento a partir da tarefa). */
export function invalidarEventosAgenda(): void {
  cache = null;
}

export function eventoParaTarefa(e: AgendaEvento): TarefaAgenda {
  return {
    eventoId: e.id,
    calendarioId: e.calendarioId,
    titulo: e.titulo,
    inicio: e.inicio,
    fim: e.fim,
    diaInteiro: e.diaInteiro,
    link: e.link,
  };
}

const DIA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
];

/** "sex 28 nov · 14:00–15:00" ou "sex 28 nov · dia inteiro". */
export function rotuloEvento(e: {
  inicio: string;
  fim: string;
  diaInteiro: boolean;
}): string {
  const ini = new Date(e.inicio);
  const fim = new Date(e.fim);
  if (Number.isNaN(ini.getTime())) return "";
  const dia = `${DIA_SEMANA[ini.getDay()]} ${ini.getDate()} ${MESES[ini.getMonth()]}`;
  if (e.diaInteiro) return `${dia} · dia inteiro`;
  const h = (d: Date) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${dia} · ${h(ini)}–${Number.isNaN(fim.getTime()) ? "" : h(fim)}`;
}
