import clsx from "clsx";

import {
  alertasFinanceirosApi,
  resumoFinanceiroApi,
  statusFinanceiroApi,
  type AlertaFinanceiro,
  type ResumoFinanceiro,
  type StatusFinanceiro,
} from "@/services/api/financeiro";
import { brl, idade } from "../../financeiro/modelo";
import { Aviso, Carregando, Linha } from "./comum";
import { useCarga, type CorpoWidgetProps } from "./util";

interface DadosFinanceiro {
  status: StatusFinanceiro;
  resumo: ResumoFinanceiro | null;
  alertas: AlertaFinanceiro[];
}

const PONTO: Record<AlertaFinanceiro["nivel"], string> = {
  atencao: "bg-error",
  importante: "bg-warning",
  informativo: "bg-info",
};

/** Lê status primeiro: sem conexão, não pede resumo nem alertas. */
async function lerFinanceiro(): Promise<DadosFinanceiro> {
  const status = await statusFinanceiroApi();
  if (!status.configurado || status.conexoes.length === 0) return { status, resumo: null, alertas: [] };
  const [resumo, alertas] = await Promise.all([
    resumoFinanceiroApi().catch(() => null),
    alertasFinanceirosApi().catch(() => [] as AlertaFinanceiro[]),
  ]);
  return { status, resumo, alertas };
}

/**
 * Financeiro (Meu Pluggy) no Grafo: saldo, mês corrente e alertas. Só leitura
 * dos números já calculados pelo backend; "Ocultar valores" esconde quantias
 * para quando a tela estiver sendo compartilhada.
 */
export function FinanceiroWidget({ config, resumido, recarga }: CorpoWidgetProps) {
  const ocultar = config.ocultarValores === true;
  const carga = useCarga<DadosFinanceiro>(lerFinanceiro, [recarga], () => "Não foi possível ler o Financeiro.");

  if (carga.estado === "carregando") return <Carregando />;
  const dado = carga.dado;
  if (!dado) return <Aviso erro>{carga.estado === "erro" ? carga.mensagem : ""}</Aviso>;

  const { status, resumo, alertas } = dado;
  if (!status.configurado) return <Aviso>Integração com a Pluggy não configurada.</Aviso>;
  if (status.conexoes.length === 0) return <Aviso>Nenhuma conta conectada. Conecte em Financeiro.</Aviso>;
  if (!resumo) return <Aviso>Conexão sem dados ainda. Sincronize em Financeiro.</Aviso>;

  const v = (n: number | null | undefined) => (ocultar ? "R$ •••" : brl(n));
  const o = resumo.observado;

  if (resumido) {
    return (
      <div className="grid h-full grid-cols-2 items-center px-3">
        <div>
          <p className="dark:text-dark-50 text-sm font-semibold text-gray-900 tabular-nums">{v(o.saldoConsolidado)}</p>
          <p className="dark:text-dark-300 text-tiny text-gray-500">Saldo em contas</p>
        </div>
        <div>
          <p className={clsx("text-sm font-semibold tabular-nums", corResultado(o.resultado, ocultar))}>{v(o.resultado)}</p>
          <p className="dark:text-dark-300 text-tiny text-gray-500">Resultado do mês</p>
        </div>
      </div>
    );
  }

  const cartoes = [
    { rotulo: "Saldo em contas", valor: v(o.saldoConsolidado), cor: undefined },
    { rotulo: "Patrimônio", valor: v(o.patrimonio), cor: undefined },
    { rotulo: "Receitas do mês", valor: v(o.receitas), cor: undefined },
    { rotulo: "Despesas do mês", valor: v(o.despesas), cor: undefined },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-2 gap-px p-2">
        {cartoes.map((c) => (
          <div key={c.rotulo} className="dark:bg-dark-700/40 rounded-sm bg-gray-900/[.03] px-3 py-2">
            <p className="dark:text-dark-300 text-tiny text-gray-500">{c.rotulo}</p>
            <p className="dark:text-dark-50 truncate text-sm font-semibold text-gray-900 tabular-nums">{c.valor}</p>
          </div>
        ))}
      </div>
      <p className="dark:text-dark-300 text-tiny px-3 pb-1 text-gray-500">
        Resultado de {resumo.mes}:{" "}
        <span className={clsx("font-medium tabular-nums", corResultado(o.resultado, ocultar))}>{v(o.resultado)}</span>
        {" · "}sincronizado {idade(status.sincronizadoEm)}
      </p>
      {alertas.length > 0 ? (
        <ul className="dark:border-dark-500/40 min-h-0 flex-1 overflow-auto border-t border-gray-200/50">
          {alertas.slice(0, 5).map((a) => (
            <Linha key={a.id} titulo={ocultar ? rotuloSemValor(a) : a.titulo} apoio={ocultar ? undefined : a.texto} ponto={PONTO[a.nivel]} />
          ))}
        </ul>
      ) : (
        <p className="dark:text-dark-300 text-tiny px-3 py-2 text-gray-500">Nenhum alerta financeiro.</p>
      )}
    </div>
  );
}

function corResultado(v: number, ocultar: boolean) {
  if (ocultar) return "dark:text-dark-50 text-gray-900";
  return v < 0 ? "text-error dark:text-error-lighter" : "text-success dark:text-success-lighter";
}

/** Com valores ocultos, o alerta mostra só o tipo (os títulos trazem quantias). */
function rotuloSemValor(a: AlertaFinanceiro): string {
  const r: Record<AlertaFinanceiro["tipo"], string> = {
    fatura_vencendo: "Fatura perto do vencimento",
    saldo_projetado_baixo: "Saldo projetado abaixo do limite",
    gasto_acima_da_media: "Categoria acima da média",
    recorrencia_nova: "Nova cobrança recorrente",
    conexao_expirando: "Autorização perto de expirar",
    conexao_com_problema: "Conexão com problema",
    dados_desatualizados: "Dados desatualizados",
  };
  return r[a.tipo];
}
