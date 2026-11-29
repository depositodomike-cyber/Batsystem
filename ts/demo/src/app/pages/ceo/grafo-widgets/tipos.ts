// ----------------------------------------------------------------------
// Widgets operacionais do Grafo do Repositório.
//
// Existem SÓ na tela do Grafo: são janelinhas flutuantes que mostram, sem
// navegar, informação de outros módulos (e-mails, agenda, insights…). Nada
// aqui tem relação com os widgets de navegação da sidebar
// (layouts/Sideblock/SidebarWidgets.tsx), que seguem com estado próprio.
// ----------------------------------------------------------------------

export const TIPOS_WIDGET = [
  "emails",
  "agenda",
  "insights",
  "resumo",
  "notas",
  "tarefas",
  "tokens",
  "consumo",
  "financeiro",
] as const;

export type TipoWidget = (typeof TIPOS_WIDGET)[number];

export type ConfigWidget = Record<string, boolean | number | string>;

/** Uma instância na tela. Coordenadas em px, relativas à área do grafo. */
export interface WidgetInstancia {
  id: string;
  tipo: TipoWidget;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ordem de empilhamento: maior fica por cima. */
  z: number;
  minimizado: boolean;
  config: ConfigWidget;
}

export interface LayoutGrafo {
  versao: 1;
  instancias: WidgetInstancia[];
}

export interface Tamanho {
  w: number;
  h: number;
}

export interface Retangulo {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Altura do cabeçalho — é o que sobra de um widget minimizado. */
export const ALTURA_CABECALHO = 36;

/** Teto de instâncias: layout é pequeno e a área do grafo não comporta mais. */
export const MAX_INSTANCIAS = 24;

export const LAYOUT_VAZIO: LayoutGrafo = { versao: 1, instancias: [] };

export function ehTipoWidget(v: unknown): v is TipoWidget {
  return (TIPOS_WIDGET as readonly string[]).includes(v as string);
}

function numero(v: unknown, padrao: number, min: number, max: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function config(v: unknown): ConfigWidget {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: ConfigWidget = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (
      typeof val === "boolean" ||
      typeof val === "number" ||
      typeof val === "string"
    ) {
      out[k.slice(0, 40)] = typeof val === "string" ? val.slice(0, 200) : val;
    }
  }
  return out;
}

/**
 * Lê um layout vindo do servidor ou do cache local. Tudo que não reconhece é
 * descartado (tipo removido do catálogo, campo corrompido) — nunca lança.
 */
export function sanitizarLayout(bruto: unknown): LayoutGrafo {
  if (!bruto || typeof bruto !== "object") return LAYOUT_VAZIO;
  const lista = (bruto as { instancias?: unknown }).instancias;
  if (!Array.isArray(lista)) return LAYOUT_VAZIO;
  const vistos = new Set<string>();
  const instancias: WidgetInstancia[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (!ehTipoWidget(o.tipo)) continue;
    const id = typeof o.id === "string" ? o.id.slice(0, 64) : "";
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    instancias.push({
      id,
      tipo: o.tipo,
      x: numero(o.x, 16, -10_000, 10_000),
      y: numero(o.y, 16, -10_000, 10_000),
      w: numero(o.w, 300, 120, 2_000),
      h: numero(o.h, 240, ALTURA_CABECALHO, 2_000),
      z: numero(o.z, 1, 1, 100_000),
      minimizado: o.minimizado === true,
      config: config(o.config),
    });
    if (instancias.length >= MAX_INSTANCIAS) break;
  }
  return { versao: 1, instancias };
}

export function novoIdWidget(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}
