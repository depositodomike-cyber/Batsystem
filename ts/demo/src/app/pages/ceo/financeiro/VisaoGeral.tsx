import { useEffect, useState } from "react";
import Chart from "react-apexcharts";
import clsx from "clsx";
import {
  BellAlertIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
} from "@heroicons/react/24/outline";
import { Card } from "@/components/ui";
import { useThemeContext } from "@/app/contexts/theme/context";
import {
  alertasFinanceirosApi,
  recorrenciasApi,
  resumoFinanceiroApi,
  type AlertaFinanceiro,
  type RecorrenciaFinanceira,
  type ResumoFinanceiro,
} from "@/services/api/financeiro";
import { criarTarefaDoInsight } from "../criarTarefaDoInsight";
import { useAgendarDoInsight } from "../agendarDoInsight";
import type { Insight } from "@/app/data/insights";
import { brl, dataCurta, porcentagem } from "./modelo";
import {
  baseGrafico,
  CaixaEstado,
  Carregando,
  CartaoIndicador,
  CORES_GRAFICO,
  Falha,
  Natureza,
  TituloSecao,
} from "./comum";

const COR_NIVEL: Record<AlertaFinanceiro["nivel"], string> = {
  atencao: "border-l-rose-500",
  importante: "border-l-amber-500",
  informativo: "border-l-sky-500",
};

export function VisaoGeral({ versao }: { versao: number }) {
  const { isDark } = useThemeContext();
  const [resumo, setResumo] = useState<ResumoFinanceiro | null>(null);
  const [alertas, setAlertas] = useState<AlertaFinanceiro[]>([]);
  const [recorrencias, setRecorrencias] = useState<RecorrenciaFinanceira[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    Promise.all([resumoFinanceiroApi(), alertasFinanceirosApi(), recorrenciasApi()])
      .then(([r, a, rec]) => {
        if (!vivo) return;
        setResumo(r);
        setAlertas(a);
        setRecorrencias(rec);
      })
      .catch((e) => vivo && setErro(e?.message ?? "Não foi possível carregar a visão geral."));
    return () => {
      vivo = false;
    };
  }, [versao, tentativa]);

  if (erro) return <Falha mensagem={erro} onRetry={() => setTentativa((t) => t + 1)} />;
  if (!resumo) return <Carregando texto="Calculando indicadores…" />;

  const o = resumo.observado;
  const s = resumo.estimado;
  const temMovimento = resumo.serie.some((m) => m.receitas || m.despesas);
  const assinaturas = recorrencias.filter((r) => r.valorMedio < 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CartaoIndicador rotulo="Patrimônio financeiro" valor={brl(o.patrimonio)} natureza="observado" dica="Contas + investimentos − faturas em aberto" />
        <CartaoIndicador rotulo="Saldo total das contas" valor={brl(o.saldoConsolidado)} natureza="observado" dica="Sem cartões e sem investimentos" />
        <CartaoIndicador rotulo={`Receitas · ${resumo.mes}`} valor={brl(o.receitas)} natureza="observado" dica={o.pendentes.receitas ? `+ ${brl(o.pendentes.receitas)} pendente` : "Só confirmadas"} />
        <CartaoIndicador rotulo={`Despesas · ${resumo.mes}`} valor={brl(o.despesas)} natureza="observado" dica={o.pendentes.despesas ? `+ ${brl(o.pendentes.despesas)} pendente` : "Transferências próprias não contam"} />
        <CartaoIndicador
          rotulo="Resultado do mês"
          valor={brl(o.resultado)}
          natureza="observado"
          destaque={o.resultado >= 0 ? "positivo" : "negativo"}
        />
        <CartaoIndicador rotulo="Despesas recorrentes / mês" valor={brl(s.despesasRecorrentesMensais)} natureza="estimado" dica={`${s.recorrencias} recorrência(s) detectada(s)`} />
        <CartaoIndicador rotulo="Comprometimento da renda" valor={porcentagem(s.comprometimentoRenda)} natureza="estimado" dica="Recorrentes ÷ receita média de 3 meses" />
        <CartaoIndicador
          rotulo="Evolução das despesas"
          valor={porcentagem(s.evolucaoDespesas)}
          natureza="estimado"
          dica="Último mês fechado vs. anterior"
          destaque={s.evolucaoDespesas == null ? undefined : s.evolucaoDespesas > 0 ? "negativo" : "positivo"}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <TituloSecao acao={<Natureza tipo="observado" />}>Receitas e despesas · 12 meses</TituloSecao>
          {temMovimento ? (
            <Chart
              key={isDark ? "d" : "l"}
              type="bar"
              height={280}
              series={[
                { name: "Receitas", data: resumo.serie.map((m) => m.receitas) },
                { name: "Despesas", data: resumo.serie.map((m) => m.despesas) },
              ]}
              options={{
                ...baseGrafico(isDark),
                colors: [CORES_GRAFICO[0], CORES_GRAFICO[1]],
                plotOptions: { bar: { columnWidth: "55%", borderRadius: 3 } },
                xaxis: { ...baseGrafico(isDark).xaxis, categories: resumo.serie.map((m) => m.mes.slice(5) + "/" + m.mes.slice(2, 4)) },
                tooltip: { theme: isDark ? "dark" : "light", y: { formatter: (v: number) => brl(v) } },
              }}
            />
          ) : (
            <CaixaEstado titulo="Nenhuma movimentação no período">
              Assim que houver transações sincronizadas, a evolução mensal aparece aqui.
            </CaixaEstado>
          )}
        </Card>

        <Card className="p-4">
          <TituloSecao acao={<Natureza tipo="observado" />}>Gastos por categoria · {resumo.mes}</TituloSecao>
          {o.porCategoria.length ? (
            <Chart
              key={isDark ? "d" : "l"}
              type="donut"
              height={280}
              series={o.porCategoria.map((c) => c.total)}
              options={{
                ...baseGrafico(isDark),
                labels: o.porCategoria.map((c) => c.nome),
                colors: CORES_GRAFICO,
                stroke: { width: 0 },
                tooltip: { theme: isDark ? "dark" : "light", y: { formatter: (v: number) => brl(v) } },
                plotOptions: { pie: { donut: { size: "68%" } } },
              }}
            />
          ) : (
            <CaixaEstado titulo="Sem despesas neste mês" />
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-4">
          <TituloSecao acao={<BellAlertIcon className="dark:text-dark-300 size-4 text-gray-400" />}>Alertas financeiros</TituloSecao>
          {alertas.length ? (
            <ul className="flex flex-col gap-2">
              {alertas.map((a) => (
                <ItemAlerta key={a.id} alerta={a} />
              ))}
            </ul>
          ) : (
            <CaixaEstado icone={<CheckCircleIcon className="size-8 text-emerald-400" />} titulo="Nenhum alerta agora" />
          )}
        </Card>

        <Card className="p-4">
          <TituloSecao acao={<Natureza tipo="estimado" />}>Despesas recorrentes</TituloSecao>
          {assinaturas.length ? (
            <ul className="dark:divide-dark-600 divide-y divide-gray-100">
              {assinaturas.slice(0, 8).map((r) => (
                <li key={r.chave} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="dark:text-dark-100 truncate text-sm font-medium text-gray-800 capitalize">{r.descricao}</p>
                    <p className="dark:text-dark-400 text-tiny text-gray-400">
                      {r.tipo === "parcela" ? "Parcela" : r.tipo === "assinatura" ? "Assinatura" : "Conta"} · a cada {r.periodicidadeDias} dias · próxima ~{dataCurta(r.proximaPrevista)}
                    </p>
                  </div>
                  <span className="dark:text-dark-100 shrink-0 text-sm font-semibold text-gray-800">{brl(Math.abs(r.valorMedio))}</span>
                </li>
              ))}
            </ul>
          ) : (
            <CaixaEstado titulo="Nenhuma recorrência detectada">
              Uma cobrança só vira recorrência com pelo menos 3 ocorrências em intervalo regular e valor estável.
            </CaixaEstado>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Um alerta, com "Criar tarefa" e "Agendar" reaproveitando os fluxos dos Insights. */
function ItemAlerta({ alerta: a }: { alerta: AlertaFinanceiro }) {
  const { abrir, abrindo, formulario } = useAgendarDoInsight(
    { tipo: "evento", titulo: a.titulo, ...(a.data ? { inicio: a.data.slice(0, 10) } : {}) },
    { titulo: a.titulo, descricao: a.texto } as Insight,
  );
  return (
    <li className={clsx("dark:bg-dark-700/40 rounded-lg border-l-4 bg-gray-50 px-3 py-2", COR_NIVEL[a.nivel])}>
      <div className="flex items-start justify-between gap-2">
        <p className="dark:text-dark-100 text-sm font-medium text-gray-800">{a.titulo}</p>
        <Natureza tipo={a.natureza} />
      </div>
      <p className="dark:text-dark-300 text-xs text-gray-500">{a.texto}</p>
      <div className="mt-1.5 flex gap-3">
        <button
          type="button"
          className="text-primary-600 dark:text-primary-400 text-tiny flex items-center gap-1 font-semibold"
          onClick={() => criarTarefaDoInsight(a.titulo)}
        >
          <ClipboardDocumentCheckIcon className="size-3.5" /> Criar tarefa
        </button>
        <button
          type="button"
          disabled={abrindo}
          className="text-primary-600 dark:text-primary-400 text-tiny flex items-center gap-1 font-semibold disabled:opacity-50"
          onClick={() => void abrir()}
        >
          <CalendarDaysIcon className="size-3.5" /> Agendar
        </button>
      </div>
      {formulario}
    </li>
  );
}
