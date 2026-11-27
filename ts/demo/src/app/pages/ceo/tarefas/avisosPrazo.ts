// ----------------------------------------------------------------------
// Avisos de prazo das tarefas — guardados no navegador, por conta.
//
// Uma tarefa fora de "Concluído" cujo prazo passou gera UM aviso. Ele vai
// para a central de notificações (sino) e dispara o alerta do Windows no
// Oracle Desktop. Se o prazo mudar, a tarefa pode ser avisada de novo.
//
// Prazos vencidos há mais de 7 dias quando o verificador roda pela primeira
// vez entram como já lidos: não faz sentido uma enxurrada de avisos velhos.
// ----------------------------------------------------------------------

import { chaveConta, lerComMigracao } from "@/utils/escopoConta";
import { KANBAN_STORAGE_BASE } from "@/app/pages/apps/kanban/store";
import type { Board } from "@/app/pages/apps/kanban/data";
import { comoData } from "@/app/pages/apps/kanban/prazos";

const BASE = "ceo-tarefas-avisos-v1";
export const EVENTO_AVISOS = "tarefas:avisos";
const MAX = 200;
const JANELA_ATRASO_MS = 7 * 24 * 3600_000;

export interface AvisoPrazo {
  id: string;
  taskId: string;
  boardId: string;
  quadro: string;
  titulo: string;
  /** ISO do prazo que venceu (outro prazo = outro aviso). */
  prazo: string;
  /** ISO de quando o aviso nasceu. */
  criadoEm: string;
  lido: boolean;
}

/** Quadros REAIS do usuário (nunca os de exemplo do template). */
export function lerQuadrosReais(): Board[] {
  try {
    const raw = lerComMigracao(KANBAN_STORAGE_BASE);
    if (!raw) return [];
    const b = JSON.parse(raw) as Board[];
    return Array.isArray(b) ? b : [];
  } catch {
    return [];
  }
}

function ler(): AvisoPrazo[] | null {
  try {
    const raw = lerComMigracao(BASE);
    if (!raw) return null;
    const l = JSON.parse(raw) as AvisoPrazo[];
    return Array.isArray(l) ? l : null;
  } catch {
    return null;
  }
}

function salvar(lista: AvisoPrazo[]): void {
  try {
    window.localStorage.setItem(
      chaveConta(BASE),
      JSON.stringify(lista.slice(-MAX)),
    );
  } catch {
    /* storage indisponível */
  }
  window.dispatchEvent(new Event(EVENTO_AVISOS));
}

export function listarAvisos(): AvisoPrazo[] {
  return (ler() ?? []).slice().sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

export function avisosNaoLidos(): AvisoPrazo[] {
  return listarAvisos().filter((a) => !a.lido);
}

export function marcarAvisoLido(id: string): void {
  salvar((ler() ?? []).map((a) => (a.id === id ? { ...a, lido: true } : a)));
}

export function marcarTodosAvisosLidos(): void {
  salvar((ler() ?? []).map((a) => ({ ...a, lido: true })));
}

/**
 * Procura prazos vencidos ainda não avisados, registra os avisos e devolve
 * os NOVOS (para o alerta do Windows e o toast).
 */
export function verificarPrazos(agora: Date = new Date()): AvisoPrazo[] {
  const existentes = ler();
  const primeiraVez = existentes === null;
  const lista = existentes ?? [];
  const chave = (taskId: string, prazo: string) => `${taskId}@${prazo}`;
  const ja = new Set(lista.map((a) => chave(a.taskId, a.prazo)));
  const novos: AvisoPrazo[] = [];
  const silenciosos: AvisoPrazo[] = [];

  for (const board of lerQuadrosReais()) {
    const concluidas = new Set(
      board.columns
        .filter((c) => c.slug === "concluido")
        .flatMap((c) => c.tasks),
    );
    const naQuadro = new Set(board.columns.flatMap((c) => c.tasks));
    for (const t of board.tasks) {
      if (!naQuadro.has(t.id) || concluidas.has(t.id)) continue;
      const prazo = comoData(t.dueDate);
      if (!prazo || prazo.getTime() > agora.getTime()) continue;
      const iso = prazo.toISOString();
      if (ja.has(chave(t.id, iso))) continue;
      const aviso: AvisoPrazo = {
        id: `${t.id}-${prazo.getTime()}`,
        taskId: t.id,
        boardId: board.id,
        quadro: board.name,
        titulo: t.title,
        prazo: iso,
        criadoEm: agora.toISOString(),
        lido: false,
      };
      const antigo = agora.getTime() - prazo.getTime() > JANELA_ATRASO_MS;
      if (primeiraVez && antigo) silenciosos.push({ ...aviso, lido: true });
      else novos.push(aviso);
    }
  }

  if (primeiraVez || novos.length || silenciosos.length) {
    salvar([...lista, ...silenciosos, ...novos]);
  }
  return novos;
}

/** Caminho que abre a tarefa no quadro dela. */
export function caminhoDaTarefa(a: { boardId: string; taskId: string }): string {
  return `/oracle/todo?quadro=${encodeURIComponent(a.boardId)}&tarefa=${encodeURIComponent(a.taskId)}`;
}
