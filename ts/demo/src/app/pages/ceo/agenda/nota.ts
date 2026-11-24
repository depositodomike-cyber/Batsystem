import type { AgendaEvento } from "@/services/api/googleConectores";
import { fmtHora } from "./datas";

/** Nota do evento no formato das demais origens (ata/reunião) para o Repositório. */
export function notaDoEvento(e: AgendaEvento): string {
  const quando = e.diaInteiro
    ? `${new Date(e.inicio).toLocaleDateString("pt-BR")} (dia inteiro)`
    : `${new Date(e.inicio).toLocaleString("pt-BR")} – ${fmtHora(e.fim)}`;
  const linhas = [
    `Origem: Google Calendar`,
    `Data: ${quando}`,
    e.local ? `Local: ${e.local}` : "",
    e.organizador ? `Organizador: ${e.organizador}` : "",
    e.reuniaoUrl ? `Reunião online: ${e.reuniaoUrl}` : "",
  ].filter(Boolean);
  const participantes = (e.participantes ?? []).map(
    (p) => `- [[${p.nome || p.email}]]${p.confirmacao ? ` — ${p.confirmacao}` : ""}`,
  );
  return [
    linhas.join("\n"),
    e.descricao?.trim() ? `## Descrição\n\n${e.descricao.trim()}` : "",
    participantes.length ? `## Participantes\n\n${participantes.join("\n")}` : "",
    e.link ? `[Abrir no Google Calendar](${e.link})` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
