import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import {
  ArrowPathIcon,
  CheckIcon,
  EllipsisHorizontalIcon,
  EyeSlashIcon,
  MinusIcon,
  Square2StackIcon,
} from "@heroicons/react/24/outline";

import type { DefinicaoWidget } from "./definicoes";
import { evitarEncobrir, limitar, limitarNaArea } from "./geometria";
import {
  ALTURA_CABECALHO,
  type Retangulo,
  type Tamanho,
  type WidgetInstancia,
} from "./tipos";

interface Props {
  instancia: WidgetInstancia;
  def: DefinicaoWidget;
  area: Tamanho;
  /** Retângulos dos outros widgets, para não soltar um em cima do outro. */
  outros: Retangulo[];
  onAtualizar: (id: string, patch: Partial<WidgetInstancia>) => void;
  onRemover: (id: string) => void;
  onFrente: (id: string) => void;
  /** Corpo do widget; recebe se está na visão resumida e o contador de recarga. */
  children: (estado: { resumido: boolean; recarga: number }) => ReactNode;
}

/** Bordas puxadas no redimensionamento: n/s/l/o e os quatro cantos. */
type Borda = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type Gesto =
  | { modo: "mover"; inicioX: number; inicioY: number; origem: Retangulo }
  | {
      modo: "redimensionar";
      borda: Borda;
      inicioX: number;
      inicioY: number;
      origem: Retangulo;
    };

const PASSO_TECLADO = 8;
const MARGEM_AREA = 8;

/** Alças de redimensionamento: faixas finas nas bordas e quadrados nos cantos. */
const ALCAS: { borda: Borda; className: string }[] = [
  { borda: "n", className: "inset-x-3 top-0 h-1.5 cursor-n-resize" },
  { borda: "s", className: "inset-x-3 bottom-0 h-1.5 cursor-s-resize" },
  { borda: "e", className: "inset-y-3 end-0 w-1.5 cursor-e-resize" },
  { borda: "w", className: "inset-y-3 start-0 w-1.5 cursor-w-resize" },
  { borda: "nw", className: "start-0 top-0 size-3 cursor-nw-resize" },
  { borda: "ne", className: "end-0 top-0 size-3 cursor-ne-resize" },
  { borda: "sw", className: "start-0 bottom-0 size-3 cursor-sw-resize" },
  { borda: "se", className: "end-0 bottom-0 size-4 cursor-se-resize" },
];

/**
 * Moldura de um widget do Grafo: arrastar pelo cabeçalho, redimensionar por
 * qualquer borda ou canto, minimizar, menu com ajustes e "Remover da tela". Durante o gesto a
 * posição fica só aqui (rascunho); o layout é gravado ao soltar.
 */
export function WidgetFlutuante({
  instancia,
  def,
  area,
  outros,
  onAtualizar,
  onRemover,
  onFrente,
  children,
}: Props) {
  const gesto = useRef<Gesto | null>(null);
  const [rascunho, setRascunho] = useState<Retangulo | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [modo, setModo] = useState<Gesto["modo"] | null>(null);

  const alturaAtual = instancia.minimizado ? ALTURA_CABECALHO : instancia.h;
  // Clamp de exibição: se a janela encolheu, o widget continua visível sem
  // reescrever o que foi salvo.
  const salvo = limitarNaArea(
    { x: instancia.x, y: instancia.y, w: instancia.w, h: alturaAtual },
    area,
  );
  const r = rascunho ?? salvo;

  const iniciar = (e: ReactPointerEvent<HTMLElement>, borda?: Borda) => {
    if (e.button !== 0) return;
    if (
      !borda &&
      (e.target as HTMLElement).closest("button,[role=menu],a,input")
    ) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const base = { inicioX: e.clientX, inicioY: e.clientY, origem: salvo };
    gesto.current = borda
      ? { modo: "redimensionar", borda, ...base }
      : { modo: "mover", ...base };
    setModo(gesto.current.modo);
  };

  const calcular = (g: Gesto, e: ReactPointerEvent<HTMLElement>): Retangulo => {
    const dx = e.clientX - g.inicioX;
    const dy = e.clientY - g.inicioY;
    const o = g.origem;
    if (g.modo === "mover") {
      return limitarNaArea({ ...o, x: o.x + dx, y: o.y + dy }, area);
    }
    let { x, y, w, h } = o;
    // Borda direita/inferior: a origem fica parada e o tamanho cresce até a
    // margem da área. Borda esquerda/superior: o lado oposto fica parado.
    if (g.borda.includes("e")) {
      w = limitar(o.w + dx, def.min.w, Math.min(def.max.w, area.w - o.x - MARGEM_AREA));
    }
    if (g.borda.includes("w")) {
      const direita = o.x + o.w;
      w = limitar(o.w - dx, def.min.w, Math.min(def.max.w, direita - MARGEM_AREA));
      x = direita - w;
    }
    if (g.borda.includes("s")) {
      h = limitar(o.h + dy, def.min.h, Math.min(def.max.h, area.h - o.y - MARGEM_AREA));
    }
    if (g.borda.includes("n")) {
      const base = o.y + o.h;
      h = limitar(o.h - dy, def.min.h, Math.min(def.max.h, base - MARGEM_AREA));
      y = base - h;
    }
    return { x, y, w, h };
  };

  const mover = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesto.current;
    if (!g) return;
    setRascunho(calcular(g, e));
  };

  const soltar = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gesto.current;
    gesto.current = null;
    if (!g) return;
    let final = calcular(g, e);
    setRascunho(null);
    setModo(null);
    if (final.x === g.origem.x && final.y === g.origem.y && final.w === g.origem.w && final.h === g.origem.h) {
      return;
    }
    if (g.modo === "mover") {
      final = evitarEncobrir(final, outros, area);
      onAtualizar(instancia.id, { x: final.x, y: final.y });
    } else {
      onAtualizar(instancia.id, { x: final.x, y: final.y, w: final.w, h: final.h });
    }
  };

  const cancelar = () => {
    gesto.current = null;
    setRascunho(null);
    setModo(null);
  };

  const teclado = (e: ReactKeyboardEvent<HTMLElement>) => {
    const passo = e.shiftKey ? PASSO_TECLADO * 4 : PASSO_TECLADO;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-passo, 0],
      ArrowRight: [passo, 0],
      ArrowUp: [0, -passo],
      ArrowDown: [0, passo],
    };
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    const novo = limitarNaArea({ ...salvo, x: salvo.x + d[0], y: salvo.y + d[1] }, area);
    onAtualizar(instancia.id, { x: novo.x, y: novo.y });
  };

  const resumido = !instancia.minimizado && r.h < def.alturaResumo;
  const { Icone } = def;
  const ativo = rascunho !== null;

  return (
    <section
      role="region"
      aria-label={def.titulo}
      onPointerDownCapture={() => onFrente(instancia.id)}
      style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: instancia.z }}
      className={clsx(
        "group/widget pointer-events-auto absolute flex flex-col overflow-hidden rounded-sm border backdrop-blur-md backdrop-saturate-150 transition-shadow",
        "dark:border-dark-500/60 dark:bg-dark-800/60 border-gray-200/70 bg-white/70",
        "shadow-lg shadow-gray-400/20 dark:shadow-black/40",
        "focus-within:border-primary-500/40 hover:border-gray-300/80 dark:hover:border-dark-400/70",
        ativo && "shadow-2xl select-none",
      )}
    >
      {/* Brilho discreto na cor do tema, no topo. */}
      <span
        aria-hidden
        className="from-primary-500/0 via-primary-500/60 to-primary-500/0 pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r"
      />
      <header
        tabIndex={0}
        title="Arraste para mover · setas também movem"
        onPointerDown={(e) => iniciar(e)}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={cancelar}
        onKeyDown={teclado}
        style={{ height: ALTURA_CABECALHO }}
        className={clsx(
          "flex shrink-0 touch-none items-center gap-2 ps-3 pe-1 outline-hidden",
          "focus-visible:bg-primary-500/10",
          modo === "mover" ? "cursor-grabbing" : "cursor-grab",
          !instancia.minimizado && "dark:border-dark-500/50 border-b border-gray-200/60",
        )}
      >
        <Icone className="text-primary-600 dark:text-primary-400 size-4 shrink-0" />
        <span className="dark:text-dark-100 min-w-0 flex-1 truncate text-xs font-semibold text-gray-800">
          {def.titulo}
        </span>
        <div className="flex items-center opacity-60 transition-opacity group-focus-within/widget:opacity-100 group-hover/widget:opacity-100">
          {!instancia.minimizado && (
            <BotaoCabecalho rotulo="Atualizar" onClick={() => setRecarga((n) => n + 1)}>
              <ArrowPathIcon className="size-3.5" />
            </BotaoCabecalho>
          )}
          <BotaoCabecalho
            rotulo={instancia.minimizado ? "Restaurar" : "Minimizar"}
            onClick={() => onAtualizar(instancia.id, { minimizado: !instancia.minimizado })}
          >
            {instancia.minimizado ? (
              <Square2StackIcon className="size-3.5" />
            ) : (
              <MinusIcon className="size-3.5" />
            )}
          </BotaoCabecalho>
          <Menu>
            <MenuButton
              aria-label="Mais opções do widget"
              title="Mais opções"
              className="dark:text-dark-300 dark:hover:text-dark-50 dark:hover:bg-dark-600/60 grid size-7 place-items-center rounded-sm text-gray-500 outline-hidden hover:bg-gray-900/5 hover:text-gray-900 focus-visible:ring-1 focus-visible:ring-primary-500/60"
            >
              <EllipsisHorizontalIcon className="size-4" />
            </MenuButton>
            <MenuItems
              anchor={{ to: "bottom end", gap: 4 }}
              className="shadow-soft dark:border-dark-500 dark:bg-dark-750 dark:text-dark-200 z-[70] min-w-[12rem] rounded-sm border border-gray-200 bg-white py-1 text-xs text-gray-600 outline-hidden dark:shadow-none"
            >
              {def.opcoes?.map((op) => {
                const ligado = instancia.config[op.chave] === true;
                return (
                  <MenuItem key={op.chave}>
                    {({ focus }) => (
                      <button
                        type="button"
                        onClick={() =>
                          onAtualizar(instancia.id, {
                            config: { ...instancia.config, [op.chave]: !ligado },
                          })
                        }
                        className={clsx(
                          "flex h-8 w-full items-center gap-2 px-3 text-start",
                          focus && "dark:bg-dark-600 dark:text-dark-100 bg-gray-100 text-gray-800",
                        )}
                      >
                        <CheckIcon className={clsx("size-3.5", !ligado && "invisible")} />
                        {op.rotulo}
                      </button>
                    )}
                  </MenuItem>
                );
              })}
              {def.opcoes?.length ? (
                <div className="dark:border-dark-500 my-1 border-t border-gray-150" />
              ) : null}
              <MenuItem>
                {({ focus }) => (
                  <button
                    type="button"
                    onClick={() => onRemover(instancia.id)}
                    className={clsx(
                      "flex h-8 w-full items-center gap-2 px-3 text-start",
                      focus && "dark:bg-dark-600 dark:text-dark-100 bg-gray-100 text-gray-800",
                    )}
                  >
                    <EyeSlashIcon className="size-3.5" />
                    Remover da tela
                  </button>
                )}
              </MenuItem>
            </MenuItems>
          </Menu>
        </div>
      </header>

      {!instancia.minimizado && (
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {children({ resumido, recarga })}
        </div>
      )}

      {!instancia.minimizado &&
        ALCAS.map(({ borda, className }) => (
          <div
            key={borda}
            role="presentation"
            data-borda={borda}
            title="Arraste para redimensionar"
            onPointerDown={(e) => iniciar(e, borda)}
            onPointerMove={mover}
            onPointerUp={soltar}
            onPointerCancel={cancelar}
            className={clsx("absolute z-20 touch-none", className)}
          >
            {borda === "se" && (
              <svg
                viewBox="0 0 16 16"
                className="dark:text-dark-300 size-4 text-gray-400 opacity-40 transition-opacity group-hover/widget:opacity-100"
              >
                <path d="M14 6 6 14M14 10l-4 4" stroke="currentColor" strokeWidth="1.2" fill="none" />
              </svg>
            )}
          </div>
        ))}
    </section>
  );
}

function BotaoCabecalho({
  rotulo,
  onClick,
  children,
}: {
  rotulo: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      onClick={onClick}
      className="dark:text-dark-300 dark:hover:text-dark-50 dark:hover:bg-dark-600/60 focus-visible:ring-primary-500/60 grid size-7 place-items-center rounded-sm text-gray-500 outline-hidden hover:bg-gray-900/5 hover:text-gray-900 focus-visible:ring-1"
    >
      {children}
    </button>
  );
}

