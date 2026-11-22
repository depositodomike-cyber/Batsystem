import { useEffect, useMemo, useState, type RefObject } from "react";

import { CORPOS } from "./catalogo";
import { DEFINICOES } from "./definicoes";
import { ALTURA_CABECALHO, type Tamanho } from "./tipos";
import type { LayoutGrafoApi } from "./useLayoutGrafo";
import { WidgetFlutuante } from "./WidgetFlutuante";

/**
 * Camada dos widgets operacionais sobre o canvas do Grafo. É
 * `pointer-events-none`: fora dos widgets, pan/zoom/clique continuam indo para
 * o grafo. Fica acima da barra de controles e abaixo do painel de contexto.
 */
export function GrafoWidgets({
  areaRef,
  layout,
}: {
  areaRef: RefObject<HTMLElement | null>;
  layout: LayoutGrafoApi;
}) {
  const [area, setArea] = useState<Tamanho | null>(null);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const medir = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [areaRef]);

  const { instancias, atualizar, remover, trazerParaFrente } = layout;

  const retangulos = useMemo(
    () =>
      new Map(
        instancias.map((i) => [
          i.id,
          { x: i.x, y: i.y, w: i.w, h: i.minimizado ? ALTURA_CABECALHO : i.h },
        ]),
      ),
    [instancias],
  );

  if (!area || area.w === 0 || instancias.length === 0) return null;

  return (
    <div
      aria-label="Widgets do Grafo"
      className="pointer-events-none absolute inset-0 z-[15] isolate"
    >
      {instancias.map((inst) => {
        const def = DEFINICOES[inst.tipo];
        const Corpo = CORPOS[inst.tipo];
        const outros = instancias
          .filter((o) => o.id !== inst.id)
          .map((o) => retangulos.get(o.id)!);
        return (
          <WidgetFlutuante
            key={inst.id}
            instancia={inst}
            def={def}
            area={area}
            outros={outros}
            onAtualizar={atualizar}
            onRemover={remover}
            onFrente={trazerParaFrente}
          >
            {({ resumido, recarga }) => (
              <Corpo config={inst.config} resumido={resumido} recarga={recarga} />
            )}
          </WidgetFlutuante>
        );
      })}
    </div>
  );
}
