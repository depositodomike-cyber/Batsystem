// Coluna esquerda da Knowledge Sphere: busca de tags (topo) e toggles por
// assunto (categorias da IA) + tipos. Tudo aqui só muda a visualização.

import { useMemo, useState } from "react";
import clsx from "clsx";
import {
  AdjustmentsHorizontalIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { buscarTags } from "./busca";
import type { FiltroTipos, SphereCategoria, SphereCluster } from "./modelo";

const ROTULO_TIPO: Record<keyof FiltroTipos, string> = {
  pessoa: "Pessoas",
  projeto: "Projetos",
  tag: "Tags",
  notas: "Notas soltas",
};

function Chip({
  ativo,
  onClick,
  children,
  contagem,
}: {
  ativo: boolean;
  onClick: () => void;
  children: React.ReactNode;
  contagem?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={clsx(
        "text-tiny flex w-full items-center gap-2 rounded-md border px-2 py-1 text-start shadow-sm transition-colors",
        ativo
          ? "border-primary-400/50 bg-primary-500/20 text-primary-100"
          : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10",
      )}
    >
      <span
        className={clsx(
          "size-2 shrink-0 rounded-full",
          ativo ? "bg-primary-200 shadow-[0_0_6px_var(--color-primary-300)]" : "bg-primary-300/40",
        )}
      />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {contagem !== undefined && (
        <span className="tabular-nums opacity-60">{contagem}</span>
      )}
    </button>
  );
}

export function SphereFiltros({
  clusters,
  categorias,
  isoladas,
  onAlternarCategoria,
  onTodas,
  tipos,
  contagemTipos,
  onAlternarTipo,
  busca,
  onBusca,
  onEscolher,
}: {
  clusters: SphereCluster[];
  categorias: SphereCategoria[];
  isoladas: Set<string>;
  onAlternarCategoria: (slug: string) => void;
  onTodas: () => void;
  tipos: FiltroTipos;
  contagemTipos: Record<keyof FiltroTipos, number>;
  onAlternarTipo: (t: keyof FiltroTipos) => void;
  busca: string;
  onBusca: (s: string) => void;
  onEscolher: (ci: number) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [focado, setFocado] = useState(false);
  const sugestoes = useMemo(
    () => buscarTags(clusters, busca).slice(0, 8),
    [clusters, busca],
  );

  const lista = (
    <div className="flex flex-col gap-3">
      {categorias.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-tiny flex items-center justify-between px-0.5 font-medium tracking-wide text-primary-200/70 uppercase">
            Assuntos
            {isoladas.size > 0 && (
              <button
                type="button"
                onClick={onTodas}
                className="text-tiny normal-case text-primary-200 hover:text-white"
              >
                Todas
              </button>
            )}
          </div>
          {categorias.map((c) => (
            <Chip
              key={c.slug}
              ativo={isoladas.has(c.slug)}
              onClick={() => onAlternarCategoria(c.slug)}
              contagem={c.tags}
            >
              {c.label}
            </Chip>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <div className="text-tiny px-0.5 font-medium tracking-wide text-primary-200/70 uppercase">
          Tipos
        </div>
        {(Object.keys(ROTULO_TIPO) as (keyof FiltroTipos)[])
          .filter((t) => contagemTipos[t] > 0)
          .map((t) => (
            <Chip
              key={t}
              ativo={tipos[t]}
              onClick={() => onAlternarTipo(t)}
              contagem={contagemTipos[t]}
            >
              {ROTULO_TIPO[t]}
            </Chip>
          ))}
      </div>
    </div>
  );

  return (
    // Abaixo de md a barra do canto direito ocupa a largura toda: a coluna
    // desce para não ficar por baixo dela.
    <div className="absolute start-2 top-[5.5rem] z-10 flex w-[min(15rem,calc(100%-1rem))] flex-col gap-2 sm:start-4 md:top-4">
      {/* Busca de tags — só entidades (tags, pessoas, projetos). */}
      <div className="relative">
        <MagnifyingGlassIcon className="pointer-events-none absolute start-2.5 top-1/2 z-10 size-4 -translate-y-1/2 text-primary-200/60" />
        <input
          value={busca}
          onChange={(e) => onBusca(e.target.value)}
          onFocus={() => setFocado(true)}
          onBlur={() => setTimeout(() => setFocado(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && sugestoes.length > 0) {
              onEscolher(sugestoes[0]);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Escape") {
              onBusca("");
            }
          }}
          placeholder="Buscar tag…"
          aria-label="Buscar tag"
          className="h-8 w-full rounded-md border border-white/10 bg-black/40 ps-8 pe-7 text-xs text-slate-100 placeholder:text-slate-400 shadow-sm backdrop-blur-sm outline-none focus:border-primary-400/60"
        />
        {busca && (
          <button
            type="button"
            onClick={() => onBusca("")}
            aria-label="Limpar busca"
            className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-white"
          >
            <XMarkIcon className="size-3.5" />
          </button>
        )}
        {focado && busca && (
          <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-white/10 bg-dark-900/95 shadow-xl backdrop-blur">
            {sugestoes.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-slate-400">
                Nenhuma tag encontrada
              </div>
            ) : (
              sugestoes.map((ci) => {
                const c = clusters[ci];
                return (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onEscolher(ci)}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-start text-xs text-slate-200 hover:bg-primary-500/20"
                  >
                    <span className="truncate">{c.titulo}</span>
                    <span className="text-tiny shrink-0 tabular-nums text-slate-400">
                      {c.conteudos.length}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Desktop: coluna sempre visível. Celular: atrás de um botão. */}
      <div className="hidden max-h-[calc(100dvh-var(--header-h)-6rem)] overflow-y-auto pe-1 sm:block">
        {lista}
      </div>
      <div className="sm:hidden">
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          className="text-tiny flex items-center gap-1.5 rounded-md border border-white/10 bg-black/40 px-2 py-1 text-slate-200 shadow-sm"
        >
          <AdjustmentsHorizontalIcon className="size-3.5" />
          Filtros
          {isoladas.size > 0 && (
            <span className="tabular-nums opacity-70">({isoladas.size})</span>
          )}
        </button>
        {aberto && (
          <div className="mt-2 max-h-[55dvh] overflow-y-auto rounded-md border border-white/10 bg-dark-900/90 p-2 backdrop-blur">
            {lista}
          </div>
        )}
      </div>
    </div>
  );
}
