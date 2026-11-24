import type { CSSProperties } from "react";
import type { AgendaEvento, RespostaConvite } from "@/services/api/googleConectores";

/** Paleta das agendas (as cores do Google Agenda). */
export const PALETA_AGENDAS: { cor: string; nome: string }[] = [
  { cor: "#d50000", nome: "Tomate" },
  { cor: "#e67c73", nome: "Flamingo" },
  { cor: "#f4511e", nome: "Tangerina" },
  { cor: "#f6bf26", nome: "Banana" },
  { cor: "#33b679", nome: "Sálvia" },
  { cor: "#0b8043", nome: "Manjericão" },
  { cor: "#039be5", nome: "Pavão" },
  { cor: "#3f51b5", nome: "Mirtilo" },
  { cor: "#7986cb", nome: "Lavanda" },
  { cor: "#8e24aa", nome: "Uva" },
  { cor: "#616161", nome: "Grafite" },
];

export const COR_PADRAO = "#039be5";

export function corDoEvento(e: AgendaEvento): string {
  return e.cor || COR_PADRAO;
}

/** Texto legível sobre a cor (preto em cores claras, branco nas demais). */
function textoSobre(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  if (Number.isNaN(n)) return "#fff";
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? "#1f1f1f" : "#fff";
}

/**
 * Bloco do evento: preenchido quando confirmado (ou sem convite); só borda
 * quando o convite está pendente/talvez; riscado quando recusado — como no
 * Google Agenda.
 */
export function estiloBloco(cor: string, resposta?: RespostaConvite): CSSProperties {
  if (resposta === "needsAction" || resposta === "tentative") {
    return {
      backgroundColor: "var(--agenda-fundo, transparent)",
      border: `1px ${resposta === "tentative" ? "dashed" : "solid"} ${cor}`,
      color: cor,
    };
  }
  if (resposta === "declined") {
    return {
      backgroundColor: "transparent",
      border: `1px solid ${cor}`,
      color: cor,
      textDecoration: "line-through",
      opacity: 0.7,
    };
  }
  return { backgroundColor: cor, color: textoSobre(cor) };
}
