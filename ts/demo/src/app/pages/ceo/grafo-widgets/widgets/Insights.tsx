import type { Insight, InsightCor } from "@/app/data/insights";
import {
  listarInsightsApi,
  listarInsightsNaoLidosApi,
} from "@/services/api/insights";
import { Aviso, Carregando, Linha, Resumo } from "./comum";
import { tempoRelativo, useCarga, type CorpoWidgetProps } from "./util";

const PONTO: Record<InsightCor, string> = {
  secondary: "bg-secondary",
  warning: "bg-warning",
  success: "bg-success",
  light: "bg-gray-400",
};

/** Insights recentes (só leitura: abrir aqui não marca como lido). */
export function InsightsWidget({ config, resumido, recarga }: CorpoWidgetProps) {
  const soNaoLidos = config.soNaoLidos !== false;
  const carga = useCarga<Insight[]>(
    () =>
      soNaoLidos
        ? listarInsightsNaoLidosApi().then((r) => r.insights)
        : listarInsightsApi(),
    [soNaoLidos, recarga],
    () => "Não foi possível carregar os insights.",
  );

  if (carga.estado === "carregando") return <Carregando />;
  const lista = (carga.estado === "ok" ? carga.dado : (carga.dado ?? [])).slice(0, 30);
  if (carga.estado === "erro" && lista.length === 0) {
    return <Aviso erro>{carga.mensagem}</Aviso>;
  }
  if (lista.length === 0) {
    return <Aviso>{soNaoLidos ? "Nenhum insight novo." : "Nenhum insight ainda."}</Aviso>;
  }
  if (resumido) {
    return (
      <Resumo
        total={lista.length}
        rotulo={soNaoLidos ? "não lidos" : "insights"}
        primeiro={lista[0].titulo}
      />
    );
  }
  return (
    <ul>
      {lista.map((i) => (
        <Linha
          key={i.id}
          titulo={i.titulo}
          apoio={i.descricao}
          lado={i.criadoEm ? tempoRelativo(i.criadoEm) : i.data}
          ponto={PONTO[i.cor] ?? "bg-gray-400"}
        />
      ))}
    </ul>
  );
}
