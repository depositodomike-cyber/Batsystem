// Peças compartilhadas da área Financeiro: estados (vazio, carregando, falha),
// card de indicador, selo observado/estimado e base dos gráficos ApexCharts —
// todas no mesmo visual das outras telas (Insights, Relatórios).
import type { ReactNode } from "react";
import clsx from "clsx";
import type { ApexOptions } from "apexcharts";
import { Card, Spinner } from "@/components/ui";

export function CaixaEstado({
  icone,
  titulo,
  children,
  acao,
}: {
  icone?: ReactNode;
  titulo: string;
  children?: ReactNode;
  acao?: ReactNode;
}) {
  return (
    <div className="dark:border-dark-600 grid place-items-center rounded-xl border border-dashed border-gray-300 px-6 py-14 text-center">
      {icone}
      <p className="dark:text-dark-100 mt-3 text-sm font-medium text-gray-700">{titulo}</p>
      {children && (
        <div className="dark:text-dark-300 text-xs-plus mt-1 max-w-lg text-gray-500">{children}</div>
      )}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <CaixaEstado icone={<Spinner className="text-primary-500 size-7" />} titulo={texto} />
  );
}

export function Falha({ mensagem, onRetry }: { mensagem: string; onRetry?: () => void }) {
  return (
    <CaixaEstado
      titulo={mensagem}
      acao={
        onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="text-primary-600 dark:text-primary-400 text-sm font-semibold"
          >
            Tentar novamente
          </button>
        )
      }
    />
  );
}

/** Selo que diz se o número veio do extrato ou de um cálculo. */
export function Natureza({ tipo }: { tipo: "observado" | "estimado" }) {
  return (
    <span
      title={
        tipo === "observado"
          ? "Valor observado: vem direto do extrato do banco."
          : "Valor estimado: calculado pelo Oracle a partir do histórico. Não é garantia."
      }
      className={clsx(
        "text-tiny rounded-full px-1.5 py-0.5 font-medium",
        tipo === "observado"
          ? "dark:bg-dark-500/40 dark:text-dark-200 bg-gray-100 text-gray-500"
          : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
      )}
    >
      {tipo}
    </span>
  );
}

export function CartaoIndicador({
  rotulo,
  valor,
  natureza,
  dica,
  destaque,
}: {
  rotulo: string;
  valor: string;
  natureza: "observado" | "estimado";
  dica?: string;
  destaque?: "positivo" | "negativo";
}) {
  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="dark:text-dark-300 text-xs font-medium text-gray-500">{rotulo}</p>
        <Natureza tipo={natureza} />
      </div>
      <p
        className={clsx(
          "mt-2 text-xl font-semibold sm:text-2xl",
          destaque === "positivo"
            ? "text-emerald-600 dark:text-emerald-400"
            : destaque === "negativo"
              ? "text-rose-600 dark:text-rose-400"
              : "dark:text-dark-50 text-gray-800",
        )}
      >
        {valor}
      </p>
      {dica && <p className="dark:text-dark-400 text-tiny mt-1 text-gray-400">{dica}</p>}
    </Card>
  );
}

export function TituloSecao({ children, acao }: { children: ReactNode; acao?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="dark:text-dark-100 text-sm font-semibold tracking-wide text-gray-800">{children}</h3>
      {acao}
    </div>
  );
}

/** Base comum dos gráficos (mesmas cores de eixo/grade de RelatorioDetail). */
export function baseGrafico(isDark: boolean): ApexOptions {
  const axis = isDark ? "#a1a1ad" : "#64748b";
  const grid = isDark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)";
  return {
    chart: { toolbar: { show: false }, fontFamily: "inherit", background: "transparent", parentHeightOffset: 0 },
    dataLabels: { enabled: false },
    grid: { borderColor: grid, strokeDashArray: 4 },
    legend: { position: "bottom", fontSize: "13px", labels: { colors: axis }, markers: { strokeWidth: 0 } },
    tooltip: { theme: isDark ? "dark" : "light" },
    xaxis: { labels: { style: { colors: axis } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: {
      labels: {
        style: { colors: axis },
        formatter: (v: number) =>
          Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toFixed(1).replace(".", ",")} mil` : `R$ ${Math.round(v)}`,
      },
    },
  };
}

export const CORES_GRAFICO = ["#10b981", "#f43f5e", "#6366f1", "#f59e0b", "#0ea5e9", "#8b5cf6", "#14b8a6", "#ec4899", "#84cc16", "#64748b"];
