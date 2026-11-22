import { useEffect, useMemo, useRef, useState } from "react";
import Chart from "react-apexcharts";
import type { ApexOptions } from "apexcharts";

import { useThemeContext } from "@/app/contexts/theme/context";
import { Aviso, Carregando } from "./comum";
import { type CorpoWidgetProps } from "./util";
import { JANELAS, fmtTokens, useUsoTokens } from "./usoTokens";

/** Lê a cor do tema já resolvida — o SVG do ApexCharts não entende var(). */
function corDoTema(nome: string, padrao: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
    return v || padrao;
  } catch {
    return padrao;
  }
}

/**
 * Consumo de tokens: entrada × saída por janela (1h, 24h, 7d, 30d). O backend
 * só expõe totais por janela — não há série diária para desenhar.
 */
export function ConsumoWidget({ recarga }: CorpoWidgetProps) {
  const { dados, erro } = useUsoTokens(recarga);
  const { isDark, primaryColorScheme } = useThemeContext();
  // O ApexCharts precisa de números: mede a caixa e redesenha ao redimensionar.
  const caixa = useRef<HTMLDivElement | null>(null);
  const [tam, setTam] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      setTam({ w: Math.floor(width), h: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [dados]);

  const opcoes = useMemo<ApexOptions>(() => {
    const primaria = corDoTema("--color-primary-500", "#4f46e5");
    const secundaria = corDoTema("--color-primary-300", "#a5b4fc");
    const texto = isDark ? "#a3adc2" : "#64748b";
    return {
      colors: [primaria, secundaria],
      chart: {
        type: "bar",
        stacked: true,
        parentHeightOffset: 0,
        toolbar: { show: false },
        background: "transparent",
        animations: { enabled: false },
        fontFamily: "inherit",
        id: `grafo-consumo-${primaryColorScheme}`,
      },
      theme: { mode: isDark ? "dark" : "light" },
      plotOptions: { bar: { horizontal: true, barHeight: "55%", borderRadius: 1 } },
      dataLabels: { enabled: false },
      grid: {
        borderColor: isDark ? "rgba(148,163,184,.15)" : "rgba(100,116,139,.15)",
        padding: { left: 4, right: 8, top: -12, bottom: -4 },
      },
      legend: {
        position: "top",
        horizontalAlign: "left",
        fontSize: "11px",
        labels: { colors: texto },
        markers: { size: 4 },
      },
      xaxis: {
        categories: JANELAS.map((j) => j.label),
        labels: {
          style: { colors: texto, fontSize: "10px" },
          formatter: (v: string) => fmtTokens(Number(v)),
        },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: { labels: { style: { colors: texto, fontSize: "11px" } } },
      tooltip: { theme: isDark ? "dark" : "light", y: { formatter: (v: number) => fmtTokens(v) } },
    };
  }, [isDark, primaryColorScheme]);

  const series = useMemo(
    () =>
      dados
        ? [
            { name: "Entrada", data: JANELAS.map((j) => dados[j.chave].entrada) },
            { name: "Saída", data: JANELAS.map((j) => dados[j.chave].saida) },
          ]
        : [],
    [dados],
  );

  if (!dados) {
    return erro ? <Aviso erro>Não foi possível ler o uso.</Aviso> : <Carregando />;
  }
  return (
    <div ref={caixa} className="absolute inset-0 overflow-hidden px-1 pt-1">
      {tam && tam.h > 40 && (
        <Chart type="bar" height={tam.h - 4} width={tam.w - 8} options={opcoes} series={series} />
      )}
    </div>
  );
}
