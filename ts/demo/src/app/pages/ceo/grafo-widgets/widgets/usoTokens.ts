import { useEffect, useState } from "react";

import { fetchUsoTokensApi, type UsoTokens } from "@/services/api/uso";

const UM_MINUTO = 60_000;

export const JANELAS: { chave: keyof UsoTokens; label: string }[] = [
  { chave: "hora", label: "1h" },
  { chave: "dia", label: "24h" },
  { chave: "semana", label: "7d" },
  { chave: "mes", label: "30d" },
];

/** Mesmo formato do contador do header: 950 · 1,2 mil · 3,4 mi. */
export function fmtTokens(n: number): string {
  n = Number(n) || 0;
  if (n < 1000) return String(n);
  if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(".", ",") + " mil";
  return (n / 1e6).toFixed(1).replace(".", ",") + " mi";
}

/**
 * `GET /uso/tokens` a cada minuto. Em erro mantém o último valor bom, como o
 * `TokenUsage` do header.
 */
export function useUsoTokens(recarga: number) {
  const [dados, setDados] = useState<UsoTokens | null>(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    let vivo = true;
    const carregar = () =>
      fetchUsoTokensApi()
        .then((d) => {
          if (!vivo) return;
          setDados(d);
          setErro(false);
        })
        .catch(() => vivo && setErro(true));
    carregar();
    const id = setInterval(carregar, UM_MINUTO);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [recarga]);

  return { dados, erro };
}
