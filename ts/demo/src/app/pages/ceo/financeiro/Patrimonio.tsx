import { useEffect, useState } from "react";
import Chart from "react-apexcharts";
import { Card } from "@/components/ui";
import { useThemeContext } from "@/app/contexts/theme/context";
import { patrimonioApi, type PatrimonioFinanceiro } from "@/services/api/financeiro";
import { brl, dataCurta } from "./modelo";
import { baseGrafico, CaixaEstado, Carregando, CartaoIndicador, CORES_GRAFICO, Falha, Natureza, TituloSecao } from "./comum";

export function Patrimonio({ versao }: { versao: number }) {
  const { isDark } = useThemeContext();
  const [dados, setDados] = useState<PatrimonioFinanceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    patrimonioApi()
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(e?.message ?? "Não foi possível carregar o patrimônio."));
    return () => {
      vivo = false;
    };
  }, [versao, tentativa]);

  if (erro) return <Falha mensagem={erro} onRetry={() => setTentativa((t) => t + 1)} />;
  if (!dados) return <Carregando texto="Carregando patrimônio…" />;

  const o = dados.observado;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CartaoIndicador rotulo="Patrimônio financeiro" valor={brl(o.patrimonio)} natureza="observado" />
        <CartaoIndicador rotulo="Contas" valor={brl(o.saldoContas)} natureza="observado" />
        <CartaoIndicador rotulo="Investimentos" valor={brl(o.investimentos)} natureza="observado" />
        <CartaoIndicador rotulo="Obrigações (faturas)" valor={brl(o.obrigacoes)} natureza="observado" />
      </div>

      <Card className="p-4">
        <TituloSecao acao={<Natureza tipo="observado" />}>Evolução patrimonial</TituloSecao>
        {dados.historico.length >= 2 ? (
          <Chart
            key={isDark ? "d" : "l"}
            type="area"
            height={280}
            series={[{ name: "Patrimônio", data: dados.historico.map((h) => h.patrimonio ?? 0) }]}
            options={{
              ...baseGrafico(isDark),
              colors: [CORES_GRAFICO[2]],
              stroke: { curve: "smooth", width: 2 },
              fill: { type: "gradient", gradient: { opacityFrom: 0.3, opacityTo: 0 } },
              xaxis: { ...baseGrafico(isDark).xaxis, categories: dados.historico.map((h) => dataCurta(`${h.data}T12:00:00Z`)), tickAmount: 8 },
              tooltip: { theme: isDark ? "dark" : "light", y: { formatter: (v: number) => brl(v) } },
            }}
          />
        ) : (
          <CaixaEstado titulo="Histórico em formação">
            O Oracle guarda uma fotografia por dia a cada sincronização. A evolução aparece a partir do segundo dia.
          </CaixaEstado>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-4">
          <TituloSecao>Investimentos</TituloSecao>
          {dados.investimentos.length ? (
            <ul className="dark:divide-dark-600 divide-y divide-gray-100">
              {dados.investimentos.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="dark:text-dark-100 truncate text-sm font-medium text-gray-800">{i.nome}</p>
                    <p className="dark:text-dark-400 text-tiny text-gray-400">
                      {i.instituicao ?? "—"} · {i.tipo}
                      {i.subtipo ? ` · ${i.subtipo}` : ""}
                    </p>
                  </div>
                  <span className="dark:text-dark-100 shrink-0 text-sm font-semibold text-gray-800">{brl(i.saldo)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <CaixaEstado titulo="Nenhum investimento disponível">
              O provedor não disponibilizou investimentos para as conexões atuais.
            </CaixaEstado>
          )}
        </Card>
        <Card className="p-4">
          <TituloSecao>Obrigações financeiras</TituloSecao>
          {dados.obrigacoes.length ? (
            <ul className="dark:divide-dark-600 divide-y divide-gray-100">
              {dados.obrigacoes.map((f, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2">
                  <div>
                    <p className="dark:text-dark-100 text-sm font-medium text-gray-800">Fatura {f.conta}</p>
                    <p className="dark:text-dark-400 text-tiny text-gray-400">Vence {dataCurta(f.vencimento)}</p>
                  </div>
                  <span className="dark:text-dark-100 text-sm font-semibold text-gray-800">{brl(f.total)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <CaixaEstado titulo="Nenhuma fatura em aberto informada" />
          )}
          <p className="dark:text-dark-400 text-tiny mt-3 text-gray-400">
            Empréstimos e financiamentos não aparecem: o Meu Pluggy não os disponibiliza nesta integração.
          </p>
        </Card>
      </div>
    </div>
  );
}
