// Datas e layout da Agenda: semana começando no domingo (como o Google
// Agenda em pt-BR), janelas de carga por visão e o empilhamento lado a lado
// dos eventos que se sobrepõem na grade de horários.

import type { AgendaEvento } from "@/services/api/googleConectores";

export type Visao = "dia" | "semana" | "mes" | "lista";

export const VISOES: { id: Visao; rotulo: string; atalho: string }[] = [
  { id: "dia", rotulo: "Dia", atalho: "D" },
  { id: "semana", rotulo: "Semana", atalho: "W" },
  { id: "mes", rotulo: "Mês", atalho: "M" },
  { id: "lista", rotulo: "Programação", atalho: "A" },
];

export const DIA_MS = 24 * 60 * 60 * 1000;

export function inicioDoDia(d: Date): Date {
  const r = new Date(d);
  r.setHours(0, 0, 0, 0);
  return r;
}

export function somarDias(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function inicioDaSemana(d: Date): Date {
  const r = inicioDoDia(d);
  r.setDate(r.getDate() - r.getDay());
  return r;
}

export function mesmoDia(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Grade do mês: 6 semanas a partir do domingo antes do dia 1. */
export function diasDoMes(ref: Date): Date[] {
  const primeiro = new Date(ref.getFullYear(), ref.getMonth(), 1);
  const ini = inicioDaSemana(primeiro);
  return Array.from({ length: 42 }, (_, i) => somarDias(ini, i));
}

/** Janela de dias exibida (e carregada) em cada visão. */
export function janelaDaVisao(visao: Visao, ref: Date): { inicio: Date; fim: Date; dias: Date[] } {
  if (visao === "dia") {
    const ini = inicioDoDia(ref);
    return { inicio: ini, fim: somarDias(ini, 1), dias: [ini] };
  }
  if (visao === "semana") {
    const ini = inicioDaSemana(ref);
    const dias = Array.from({ length: 7 }, (_, i) => somarDias(ini, i));
    return { inicio: ini, fim: somarDias(ini, 7), dias };
  }
  if (visao === "mes") {
    const dias = diasDoMes(ref);
    return { inicio: dias[0], fim: somarDias(dias[41], 1), dias };
  }
  // Programação: 30 dias a partir do dia escolhido.
  const ini = inicioDoDia(ref);
  return { inicio: ini, fim: somarDias(ini, 30), dias: [] };
}

/** Anda uma "página" na visão (setas ‹ ›). */
export function navegar(visao: Visao, ref: Date, passo: 1 | -1): Date {
  if (visao === "dia") return somarDias(ref, passo);
  if (visao === "semana") return somarDias(ref, 7 * passo);
  if (visao === "lista") return somarDias(ref, 30 * passo);
  return new Date(ref.getFullYear(), ref.getMonth() + passo, 1);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Título da barra: "Novembro de 2026", "24 de novembro de 2026"… */
export function tituloDaVisao(visao: Visao, ref: Date): string {
  if (visao === "dia") {
    return cap(ref.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }));
  }
  if (visao === "semana") {
    const ini = inicioDaSemana(ref);
    const fim = somarDias(ini, 6);
    if (ini.getMonth() !== fim.getMonth()) {
      const a = ini.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      const b = fim.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "");
      return `${cap(a)} – ${cap(b)}`;
    }
  }
  return cap(ref.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }));
}

export const fmtHora = (d: Date | string) =>
  new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export const nomeDiaCurto = (d: Date) =>
  d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "").toUpperCase();

/** Evento ocupa (ao menos parte de) o dia? Fim é exclusivo. */
export function eventoNoDia(e: AgendaEvento, dia: Date): boolean {
  const ini = inicioDoDia(dia).getTime();
  const fim = ini + DIA_MS;
  const a = new Date(e.inicio).getTime();
  const b = Math.max(new Date(e.fim).getTime(), a + 1);
  return a < fim && b > ini;
}

/** Vai para a faixa de "dia inteiro" (no topo da grade de horários). */
export function ehFaixaDoTopo(e: AgendaEvento): boolean {
  if (e.diaInteiro) return true;
  return new Date(e.fim).getTime() - new Date(e.inicio).getTime() >= DIA_MS;
}

export interface EventoPosicionado {
  evento: AgendaEvento;
  /** Minutos desde 0h do dia (recortado ao dia). */
  inicioMin: number;
  fimMin: number;
  coluna: number;
  colunas: number;
}

/**
 * Posiciona os eventos com horário de UM dia: grupos que se sobrepõem
 * dividem a largura em colunas, como no Google Agenda.
 */
export function posicionarNoDia(eventos: AgendaEvento[], dia: Date): EventoPosicionado[] {
  const base = inicioDoDia(dia).getTime();
  const itens = eventos
    .map((e) => {
      const a = Math.max(0, (new Date(e.inicio).getTime() - base) / 60000);
      const b = Math.min(24 * 60, (new Date(e.fim).getTime() - base) / 60000);
      // Altura mínima de 20 min para o bloco ser clicável.
      return { evento: e, inicioMin: a, fimMin: Math.max(b, a + 20), coluna: 0, colunas: 1 };
    })
    .sort((x, y) => x.inicioMin - y.inicioMin || y.fimMin - x.fimMin);

  let grupo: EventoPosicionado[] = [];
  let fimGrupo = -1;
  const fechar = () => {
    const n = Math.max(1, ...grupo.map((g) => g.coluna + 1));
    for (const g of grupo) g.colunas = n;
    grupo = [];
  };
  for (const item of itens) {
    if (item.inicioMin >= fimGrupo && grupo.length) fechar();
    const ocupadas = new Set(grupo.filter((g) => g.fimMin > item.inicioMin).map((g) => g.coluna));
    let c = 0;
    while (ocupadas.has(c)) c++;
    item.coluna = c;
    grupo.push(item);
    fimGrupo = Math.max(fimGrupo, item.fimMin);
  }
  if (grupo.length) fechar();
  return itens;
}

/** "2026-11-24" no fuso local (para <input type="date">). */
export function paraInputData(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "14:30" no fuso local (para <input type="time">). */
export function paraInputHora(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Data + hora locais → ISO com o offset local (o Google guarda o fuso certo). */
export function isoLocal(data: string, hora: string): string {
  const d = new Date(`${data}T${hora}:00`);
  const off = -d.getTimezoneOffset();
  const sinal = off >= 0 ? "+" : "-";
  const p = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  return `${data}T${hora}:00${sinal}${p(off / 60)}:${p(off % 60)}`;
}
