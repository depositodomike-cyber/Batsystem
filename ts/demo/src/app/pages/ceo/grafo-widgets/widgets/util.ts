import { useEffect, useState } from "react";

import type { ConfigWidget } from "../tipos";

/** O que todo corpo de widget recebe da moldura. */
export interface CorpoWidgetProps {
  config: ConfigWidget;
  /** Altura pequena: mostrar só a visão resumida. */
  resumido: boolean;
  /** Muda a cada "Atualizar" no cabeçalho. */
  recarga: number;
}

export type Carga<T> =
  | { estado: "carregando" }
  | { estado: "erro"; mensagem: string; dado?: T }
  | { estado: "ok"; dado: T };

/**
 * Carrega uma fonte somente-leitura. Em erro mantém o último dado bom (para
 * não piscar vazio numa queda de rede). `deps` refaz a leitura.
 */
export function useCarga<T>(
  ler: () => Promise<T>,
  deps: unknown[],
  traduzirErro: (e: unknown) => string = () => "Não foi possível carregar.",
): Carga<T> {
  const [carga, setCarga] = useState<Carga<T>>({ estado: "carregando" });
  useEffect(() => {
    let vivo = true;
    ler()
      .then((dado) => vivo && setCarga({ estado: "ok", dado }))
      .catch((e: unknown) => {
        if (!vivo) return;
        setCarga((anterior) => ({
          estado: "erro",
          mensagem: traduzirErro(e),
          dado: anterior.estado === "carregando" ? undefined : anterior.dado,
        }));
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return carga;
}

/** "há 5 min", "ontem", "12/03" — compacto, para o lado direito das linhas. */
export function tempoRelativo(iso: string | number | undefined | null): string {
  if (iso == null) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "ontem";
  if (d < 7) return `${d} d`;
  return new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function hora(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
