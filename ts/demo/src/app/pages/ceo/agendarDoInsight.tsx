// "Agendar" a partir de um insight — usado pelo bloco "Ação sugerida" do modal
// e pelo atalho do card. Abre o formulário de evento da Agenda já preenchido
// com o que a IA sugeriu (título, início, duração, participantes na descrição)
// e cria o evento no Google Calendar só quando a pessoa confirma.

import { useState } from "react";
import { toast } from "sonner";

import {
  EventoFormModal,
  type EventoCriado,
} from "@/app/pages/ceo/agenda/EventoFormModal";
import type { AcaoSugeridaEvento, Insight } from "@/app/data/insights";
import {
  capacidadesAgendaApi,
  ehNaoConectado,
  listarCalendariosApi,
  mensagemDoErro,
  type AgendaCalendario,
} from "@/services/api/googleConectores";

const DURACAO_PADRAO_MIN = 30;
const HORA_PADRAO = 10;

/** Próximo dia útil às 10:00 (quando a IA não trouxe data, ou trouxe uma já passada). */
function proximoDiaUtil(agora: Date): Date {
  const d = new Date(agora);
  d.setHours(HORA_PADRAO, 0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return d;
}

/** "YYYY-MM-DD[THH:mm]" (hora local) → Date. Só a data = 10:00 daquele dia. */
function inicioSugerido(inicio: string | undefined, agora = new Date()): Date {
  const m = inicio?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return proximoDiaUtil(agora);
  const [ano, mes, dia, h, min] = m.slice(1).map((x) => (x == null ? null : Number(x)));
  const d = new Date(ano!, mes! - 1, dia!, h ?? HORA_PADRAO, min ?? 0);
  return Number.isNaN(d.getTime()) || d.getTime() < agora.getTime()
    ? proximoDiaUtil(agora)
    : d;
}

function descricaoDoEvento(acao: AcaoSugeridaEvento, insight: Insight): string {
  const partes = [insight.descricao];
  if (acao.participantes?.length)
    partes.push(`Participantes sugeridos: ${acao.participantes.join(", ")}.`);
  partes.push(`Sugerido a partir do insight “${insight.titulo}”.`);
  return partes.join("\n\n");
}

/**
 * Estado do "Agendar" de um insight. `abrir` confere se o Calendar está
 * conectado e com permissão de criar eventos antes de mostrar o formulário;
 * `formulario` é o modal (renderize-o onde o clique acontece).
 */
export function useAgendarDoInsight(
  acao: AcaoSugeridaEvento | null,
  insight: Insight,
) {
  const [calendarios, setCalendarios] = useState<AgendaCalendario[] | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [criado, setCriado] = useState<EventoCriado | null>(null);
  // Fixado na abertura: o formulário não muda de horário enquanto está aberto.
  const [inicio, setInicio] = useState<Date | null>(null);

  const abrir = async () => {
    if (!acao || abrindo) return;
    setAbrindo(true);
    try {
      const [cap, cals] = await Promise.all([
        capacidadesAgendaApi(),
        listarCalendariosApi(),
      ]);
      if (!cap.eventos) {
        toast.error(
          "O Google Calendar está conectado sem permissão para criar eventos. Reconecte em Conectores.",
        );
        return;
      }
      setInicio(inicioSugerido(acao.inicio));
      setCalendarios(cals);
    } catch (err) {
      toast.error(
        ehNaoConectado(err)
          ? "Conecte o Google Calendar em Conectores para criar eventos."
          : mensagemDoErro(err, "Não foi possível abrir a agenda."),
      );
    } finally {
      setAbrindo(false);
    }
  };

  const formulario =
    acao && calendarios && inicio ? (
      <EventoFormModal
        aberto
        evento={null}
        inicial={{
          inicio,
          fim: new Date(
            inicio.getTime() + (acao.duracaoMin ?? DURACAO_PADRAO_MIN) * 60_000,
          ),
          titulo: acao.titulo,
          descricao: descricaoDoEvento(acao, insight),
        }}
        calendarios={calendarios}
        onFechar={() => setCalendarios(null)}
        onSalvo={(ev) => {
          if (ev) setCriado(ev);
          setCalendarios(null);
        }}
      />
    ) : null;

  return { abrir, abrindo, criado, formulario };
}

/** Rótulo curto do horário sugerido, para o bloco do modal ("qui., 4 de dez., 10:30"). */
export function quandoSugerido(acao: AcaoSugeridaEvento): string | null {
  if (!acao.inicio) return null;
  const d = inicioSugerido(acao.inicio, new Date(0));
  const temHora = acao.inicio.includes("T");
  return d.toLocaleString("pt-BR", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(temHora ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}
