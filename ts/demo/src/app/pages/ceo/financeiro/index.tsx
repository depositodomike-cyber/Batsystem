// Financeiro (Financial Intelligence): contas pessoais via Meu Pluggy,
// somente leitura. Todos os números vêm do backend (motor determinístico) —
// esta tela não calcula nem inventa valores. Seções por `?secao=`.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { toast } from "sonner";
import clsx from "clsx";
import {
  ArrowPathIcon,
  BanknotesIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { Page } from "@/components/shared/Page";
import { PageTitle } from "@/components/shared/PageTitle";
import { Button, Card, Spinner } from "@/components/ui";
import { getCurrentProduct } from "@/app/navigation/ceoOs";
import { sincronizarApi, statusFinanceiroApi, type StatusFinanceiro } from "@/services/api/financeiro";
import { avisosConexoes, estadoTela, idade, resumoSincronizacao, SECOES, secaoValida, type SecaoFinanceiro } from "./modelo";
import { CaixaEstado, Carregando, Falha, TituloSecao } from "./comum";
import { VisaoGeral } from "./VisaoGeral";
import { Movimentacoes } from "./Movimentacoes";
import { Contas } from "./Contas";
import { Patrimonio } from "./Patrimonio";
import { Planejamento } from "./Planejamento";
import { AdicionarConexao, ConfiguracoesFinanceiras, CredenciaisPluggyDesktop, ListaConexoes } from "./ConfiguracoesFinanceiras";

export default function Financeiro() {
  const { pathname } = useLocation();
  const product = getCurrentProduct(pathname);
  const [params, setParams] = useSearchParams();
  const secao = secaoValida(params.get("secao"));
  const [status, setStatus] = useState<StatusFinanceiro | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  /** Sobe a cada mudança de dados: as seções recarregam. */
  const [versao, setVersao] = useState(0);
  const autoSync = useRef(false);

  const carregarStatus = useCallback(async () => {
    setCarregando(true);
    try {
      const s = await statusFinanceiroApi();
      setStatus(s);
      setErro(null);
      return s;
    } catch (e) {
      setErro((e as { message?: string })?.message ?? "Não foi possível falar com o backend do Oracle.");
      return null;
    } finally {
      setCarregando(false);
    }
  }, []);

  const sincronizar = useCallback(
    async (silencioso = false) => {
      setSincronizando(true);
      try {
        const { resultados } = await sincronizarApi();
        const falhas = resultados.filter((r) => !r.ok);
        if (!silencioso || falhas.length) {
          if (falhas.length) toast.error("Sincronização com problema", { description: falhas.map((f) => f.mensagem).join(" · ") });
          else toast.success("Dados atualizados", { description: resultados.map(resumoSincronizacao).join(" · ") });
        }
      } catch (e) {
        toast.error("Não foi possível sincronizar", { description: (e as { message?: string })?.message });
      } finally {
        setSincronizando(false);
        await carregarStatus();
        setVersao((v) => v + 1);
      }
    },
    [carregarStatus],
  );

  useEffect(() => {
    void carregarStatus().then((s) => {
      // Dado com mais de 6 h ao abrir a tela: atualiza sozinho, uma vez (sem polling).
      if (s?.sugerirSincronizacao && s.configurado && !autoSync.current) {
        autoSync.current = true;
        void sincronizar(true);
      }
    });
  }, [carregarStatus, sincronizar]);

  const irPara = (s: SecaoFinanceiro) => {
    const p = new URLSearchParams(params);
    p.set("secao", s);
    setParams(p, { replace: true });
  };
  const mudou = () => {
    void carregarStatus();
    setVersao((v) => v + 1);
  };

  const estado = estadoTela({ carregando, erro, status });
  const avisos = status ? avisosConexoes(status.conexoes, status.desatualizado) : [];

  return (
    <Page title={`Financeiro · ${product.name}`}>
      <div className="transition-content w-full px-(--margin-x) py-5">
        <div className="mx-auto flex max-w-7xl flex-col gap-5">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-1">
              <PageTitle
                help={{
                  description: (
                    <>
                      <p>
                        <strong>Financeiro</strong> reúne suas contas pessoais conectadas pelo <strong>Meu Pluggy</strong>, só para leitura.
                      </p>
                      <p>
                        Os números são calculados pelo Oracle a partir do extrato. O selo <em>observado</em> marca o que veio do banco; <em>estimado</em>, o que é cálculo
                        (médias, recorrências, projeções) — estimativa não é garantia.
                      </p>
                      <p>O Meu Pluggy atualiza cada banco uma vez por dia; o Oracle busca o que já está lá quando você sincroniza.</p>
                    </>
                  ),
                }}
              >
                Financeiro
              </PageTitle>
              <p className="dark:text-dark-300 max-w-2xl text-sm text-gray-500">
                Saldos, movimentações, recorrências e projeções das suas contas, com a origem de cada número.
              </p>
            </div>
            {status && status.conexoes.length > 0 && (
              <div className="flex shrink-0 items-center gap-3 self-start sm:self-auto">
                <span
                  className="dark:text-dark-300 text-xs text-gray-500"
                  title={status.sincronizadoEm ? new Date(status.sincronizadoEm).toLocaleString("pt-BR") : undefined}
                >
                  {sincronizando ? "Sincronizando…" : `Sincronizado ${idade(status.sincronizadoEm)}`}
                </span>
                <Button color="primary" onClick={() => void sincronizar()} disabled={sincronizando || !status.configurado} className="h-8 gap-1.5 px-3 text-xs">
                  {sincronizando ? <Spinner className="size-4" /> : <ArrowPathIcon className="size-4" />}
                  Sincronizar
                </Button>
              </div>
            )}
          </header>

          {avisos.map((a) => (
            <div
              key={a.texto}
              role="status"
              className={clsx(
                "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
                a.nivel === "error" && "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
                a.nivel === "warning" && "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
                a.nivel === "info" && "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
              )}
            >
              {a.nivel === "error" ? (
                <XCircleIcon className="mt-px size-4 shrink-0" />
              ) : a.nivel === "warning" ? (
                <ExclamationTriangleIcon className="mt-px size-4 shrink-0" />
              ) : (
                <InformationCircleIcon className="mt-px size-4 shrink-0" />
              )}
              {a.texto}
            </div>
          ))}

          {estado === "carregando" && <Carregando texto="Carregando o Financeiro…" />}
          {estado === "falha" && <Falha mensagem={erro ?? "Falha ao carregar."} onRetry={() => void carregarStatus()} />}
          {estado === "sem-configuracao" && <SemConfiguracao onSalvo={mudou} />}
          {estado === "sem-conexao" && <SemConexao onAdicionada={mudou} />}
          {estado === "primeira-sincronizacao" && status && (
            <CaixaEstado
              icone={sincronizando ? <Spinner className="text-primary-500 size-7" /> : <BanknotesIcon className="dark:text-dark-400 size-10 text-gray-300" />}
              titulo={sincronizando ? "Buscando seus dados no Meu Pluggy…" : "Conexão adicionada, ainda sem dados"}
              acao={
                !sincronizando && (
                  <Button color="primary" onClick={() => void sincronizar()} className="h-8 gap-1.5 px-3 text-xs">
                    <ArrowPathIcon className="size-4" /> Sincronizar agora
                  </Button>
                )
              }
            >
              {status.conexoes.find((c) => c.mensagem)?.mensagem ?? "A primeira sincronização traz até 12 meses de movimentações."}
            </CaixaEstado>
          )}
          {estado === "primeira-sincronizacao" && status && !sincronizando && (
            <Card className="p-4">
              <TituloSecao>Conexões</TituloSecao>
              <ListaConexoes status={status} onMudou={mudou} />
            </Card>
          )}

          {estado === "com-dados" && status && (
            <>
              <div role="tablist" aria-label="Seções do Financeiro" className="dark:border-dark-600 hide-scrollbar flex gap-1 overflow-x-auto border-b border-gray-200">
                {SECOES.map((s) => {
                  const on = s.id === secao;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => irPara(s.id)}
                      className={clsx(
                        "text-xs-plus shrink-0 border-b-2 px-3 py-2 font-medium whitespace-nowrap transition-colors",
                        on
                          ? "border-primary-500 text-primary-600 dark:text-primary-400 bg-primary-500/10"
                          : "dark:text-dark-300 border-transparent text-gray-500 hover:text-gray-700",
                      )}
                    >
                      {s.rotulo}
                    </button>
                  );
                })}
              </div>
              <div role="tabpanel">
                {secao === "visao-geral" && <VisaoGeral versao={versao} />}
                {secao === "movimentacoes" && <Movimentacoes versao={versao} />}
                {secao === "contas" && <Contas versao={versao} />}
                {secao === "patrimonio" && <Patrimonio versao={versao} />}
                {secao === "planejamento" && <Planejamento versao={versao} />}
                {secao === "configuracoes" && <ConfiguracoesFinanceiras status={status} onMudou={mudou} />}
              </div>
            </>
          )}
        </div>
      </div>
    </Page>
  );
}

function PassosMeuPluggy({ colarAqui = true }: { colarAqui?: boolean }) {
  return (
    <ol className="dark:text-dark-200 list-decimal space-y-1 pl-5 text-left text-xs text-gray-600">
      <li>
        Crie sua conta gratuita em <strong>meu.pluggy.ai</strong> e conecte seus bancos lá.
      </li>
      <li>
        Entre em <strong>dashboard.pluggy.ai</strong> com a mesma conta e crie uma aplicação.
      </li>
      <li>
        Em <em>Aplicações › sua aplicação › Demo</em>, clique em <em>Conectar conta</em>, escolha <strong>MeuPluggy</strong> e faça login (para testar, use o conector
        Sandbox com <code>user-ok</code> / <code>password-ok</code>).
      </li>
      <li>
        Em <em>Itens conectados</em>, copie o <strong>Item ID</strong> de cada banco
        {colarAqui ? " e cole abaixo." : "; depois de configurar as credenciais, cole-o nesta tela."}
      </li>
      {!colarAqui && (
        <li>
          Em <em>Aplicações › sua aplicação</em>, copie o <strong>Client ID</strong> e gere o <strong>Client Secret</strong>. No Oracle Desktop, cole abaixo; no
          servidor, defina <code>PLUGGY_CLIENT_ID</code> e <code>PLUGGY_CLIENT_SECRET</code> no <code>ts/api/.env</code> e reinicie a API.
        </li>
      )}
    </ol>
  );
}

function SemConexao({ onAdicionada }: { onAdicionada: () => void }) {
  return (
    <Card className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <BanknotesIcon className="dark:text-dark-400 size-10 text-gray-300" />
      <div>
        <p className="dark:text-dark-100 text-sm font-medium text-gray-700">Nenhuma conta conectada</p>
        <p className="dark:text-dark-300 text-xs-plus mt-1 max-w-lg text-gray-500">
          Conecte suas contas pelo Meu Pluggy (uso pessoal, gratuito, somente leitura). Nenhum número aparece aqui antes disso.
        </p>
      </div>
      <PassosMeuPluggy />
      <AdicionarConexao onAdicionada={onAdicionada} />
    </Card>
  );
}

function SemConfiguracao({ onSalvo }: { onSalvo: () => void }) {
  return (
    <Card className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <BanknotesIcon className="dark:text-dark-400 size-10 text-gray-300" />
      <div>
        <p className="dark:text-dark-100 text-sm font-medium text-gray-700">Integração com a Pluggy não configurada</p>
        <p className="dark:text-dark-300 text-xs-plus mt-1 max-w-lg text-gray-500">
          O backend precisa do Client ID e do Client Secret da sua aplicação Pluggy (variáveis <code>PLUGGY_CLIENT_ID</code> e <code>PLUGGY_CLIENT_SECRET</code>). As
          credenciais nunca ficam no navegador.
        </p>
      </div>
      <PassosMeuPluggy colarAqui={false} />
      <div className="w-full max-w-lg text-left">
        <CredenciaisPluggyDesktop onSalvo={onSalvo} />
      </div>
    </Card>
  );
}
