import { useEffect, useState } from "react";
import { BuildingLibraryIcon, CreditCardIcon } from "@heroicons/react/24/outline";
import { Badge, Card } from "@/components/ui";
import { contasApi, statusFinanceiroApi, type ContaFinanceira, type StatusFinanceiro } from "@/services/api/financeiro";
import { brl, dataCurta, idade, ROTULO_STATUS, ROTULO_TIPO_CONTA } from "./modelo";
import { CaixaEstado, Carregando, Falha, Natureza, TituloSecao } from "./comum";

export function Contas({ versao }: { versao: number }) {
  const [contas, setContas] = useState<ContaFinanceira[] | null>(null);
  const [status, setStatus] = useState<StatusFinanceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    Promise.all([contasApi(), statusFinanceiroApi()])
      .then(([c, s]) => {
        if (!vivo) return;
        setContas(c);
        setStatus(s);
      })
      .catch((e) => vivo && setErro(e?.message ?? "Não foi possível carregar as contas."));
    return () => {
      vivo = false;
    };
  }, [versao, tentativa]);

  if (erro) return <Falha mensagem={erro} onRetry={() => setTentativa((t) => t + 1)} />;
  if (!contas || !status) return <Carregando texto="Carregando contas…" />;

  const bancarias = contas.filter((c) => c.tipo !== "cartao_credito");
  const cartoes = contas.filter((c) => c.tipo === "cartao_credito");

  return (
    <div className="flex flex-col gap-5">
      <Card className="p-4">
        <TituloSecao>Instituições conectadas</TituloSecao>
        <ul className="dark:divide-dark-600 divide-y divide-gray-100">
          {status.conexoes.map((c) => {
            const r = ROTULO_STATUS[c.status];
            return (
              <li key={c.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <BuildingLibraryIcon className="dark:text-dark-300 size-5 text-gray-400" />
                  <span className="dark:text-dark-100 text-sm font-medium text-gray-800">{c.nomeInstituicao ?? "Banco"}</span>
                  <Badge color={r.cor} variant="soft" className="rounded-full">
                    {c.sincronizando ? "Sincronizando" : r.texto}
                  </Badge>
                </div>
                <p className="dark:text-dark-300 text-xs text-gray-500">
                  {c.contas} conta(s) · sincronizado {idade(c.ultimaSincronizacao)} · banco atualizado {idade(c.atualizadoNoProvedor)}
                </p>
              </li>
            );
          })}
        </ul>
      </Card>

      <div>
        <TituloSecao acao={<Natureza tipo="observado" />}>Contas bancárias</TituloSecao>
        {bancarias.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {bancarias.map((c) => (
              <Card key={c.id} className="p-4">
                <p className="dark:text-dark-300 text-xs text-gray-500">{c.instituicao ?? "Banco"} · {ROTULO_TIPO_CONTA[c.tipo]}</p>
                <p className="dark:text-dark-100 mt-0.5 text-sm font-medium text-gray-800">
                  {c.nome}
                  {c.numeroMascarado && <span className="dark:text-dark-400 text-gray-400"> · final {c.numeroMascarado}</span>}
                </p>
                <p className="dark:text-dark-50 mt-2 text-xl font-semibold text-gray-800">{brl(c.saldo)}</p>
                <p className="dark:text-dark-400 text-tiny mt-1 text-gray-400">Atualizado {idade(c.ultimaSincronizacao)}</p>
              </Card>
            ))}
          </div>
        ) : (
          <CaixaEstado titulo="Nenhuma conta bancária disponibilizada pelo provedor" />
        )}
      </div>

      <div>
        <TituloSecao acao={<Natureza tipo="observado" />}>Cartões de crédito</TituloSecao>
        {cartoes.length ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {cartoes.map((c) => (
              <Card key={c.id} className="p-4">
                <div className="flex items-center gap-2">
                  <CreditCardIcon className="dark:text-dark-300 size-5 text-gray-400" />
                  <p className="dark:text-dark-100 text-sm font-medium text-gray-800">
                    {c.instituicao ?? "Banco"} · {c.nome}
                    {c.numeroMascarado && <span className="dark:text-dark-400 text-gray-400"> · final {c.numeroMascarado}</span>}
                  </p>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="dark:text-dark-300 text-xs text-gray-500">Fatura atual</dt>
                    <dd className="dark:text-dark-50 text-lg font-semibold text-gray-800">{brl(c.saldo)}</dd>
                  </div>
                  <div>
                    <dt className="dark:text-dark-300 text-xs text-gray-500">Limite disponível</dt>
                    <dd className="dark:text-dark-100 font-medium text-gray-700">
                      {brl(c.credito?.limiteDisponivel)} <span className="dark:text-dark-400 text-xs text-gray-400">de {brl(c.credito?.limite)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="dark:text-dark-300 text-xs text-gray-500">Fechamento</dt>
                    <dd className="dark:text-dark-100 text-gray-700">{dataCurta(c.credito?.fechamento)}</dd>
                  </div>
                  <div>
                    <dt className="dark:text-dark-300 text-xs text-gray-500">Vencimento</dt>
                    <dd className="dark:text-dark-100 text-gray-700">{dataCurta(c.credito?.vencimento)}</dd>
                  </div>
                </dl>
                {c.faturas.length > 0 ? (
                  <div className="dark:border-dark-600 mt-3 border-t border-gray-100 pt-3">
                    <p className="dark:text-dark-300 mb-1 text-xs font-medium text-gray-500">Faturas</p>
                    <ul className="flex flex-col gap-1 text-xs">
                      {c.faturas.map((f) => (
                        <li key={f.id} className="dark:text-dark-200 flex justify-between text-gray-600">
                          <span>Vence {dataCurta(f.vencimento)}</span>
                          <span className="font-medium">{brl(f.total)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="dark:text-dark-400 text-tiny mt-3 text-gray-400">
                    Histórico de faturas não disponibilizado por este banco no Meu Pluggy.
                  </p>
                )}
              </Card>
            ))}
          </div>
        ) : (
          <CaixaEstado titulo="Nenhum cartão de crédito conectado" />
        )}
      </div>
    </div>
  );
}
