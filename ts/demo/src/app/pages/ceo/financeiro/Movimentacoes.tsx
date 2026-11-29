import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import clsx from "clsx";
import { MagnifyingGlassIcon, ReceiptRefundIcon } from "@heroicons/react/24/outline";
import { Badge, Card, Pagination, PaginationItems, PaginationNext, PaginationPrevious } from "@/components/ui";
import { Input, Select, Checkbox } from "@/components/ui/Form";
import {
  alterarCategoriaApi,
  categoriasApi,
  contasApi,
  transacoesApi,
  type CategoriaFinanceira,
  type ContaFinanceira,
  type FiltroTransacoes,
  type PaginaTransacoes,
  type TipoTransacao,
} from "@/services/api/financeiro";
import { brl, corValor, dataCurta, diasAtras, PERIODOS, ROTULO_TIPO_TRANSACAO } from "./modelo";
import { CaixaEstado, Carregando, Falha } from "./comum";

const POR_PAGINA = 50;

export function Movimentacoes({ versao }: { versao: number }) {
  const [periodo, setPeriodo] = useState<string>("90");
  const [contaId, setContaId] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [tipo, setTipo] = useState<TipoTransacao | "">("");
  const [valorMin, setValorMin] = useState("");
  const [valorMax, setValorMax] = useState("");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [pagina, setPagina] = useState(1);
  const [aplicarSemelhantes, setAplicarSemelhantes] = useState(true);

  const [dados, setDados] = useState<PaginaTransacoes | null>(null);
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    void Promise.all([contasApi(), categoriasApi()])
      .then(([c, cats]) => {
        setContas(c);
        setCategorias(cats);
      })
      .catch(() => undefined);
  }, [versao]);

  // Busca com pequeno atraso (não consulta a cada tecla).
  useEffect(() => {
    const t = window.setTimeout(() => setBuscaAplicada(busca.trim()), 350);
    return () => window.clearTimeout(t);
  }, [busca]);

  const filtro = useMemo<FiltroTransacoes>(() => {
    const dias = PERIODOS.find((p) => p.id === periodo)?.dias ?? 90;
    const min = valorMin.trim() ? Number(valorMin.replace(",", ".")) : undefined;
    const max = valorMax.trim() ? Number(valorMax.replace(",", ".")) : undefined;
    return {
      de: `${diasAtras(dias)}T00:00:00-03:00`,
      contaId: contaId || undefined,
      categoriaId: categoriaId || undefined,
      tipo: tipo || undefined,
      valorMin: Number.isFinite(min) ? min : undefined,
      valorMax: Number.isFinite(max) ? max : undefined,
      busca: buscaAplicada || undefined,
      pagina,
      porPagina: POR_PAGINA,
    };
  }, [periodo, contaId, categoriaId, tipo, valorMin, valorMax, buscaAplicada, pagina]);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    transacoesApi(filtro)
      .then((r) => vivo && setDados(r))
      .catch((e) => vivo && setErro(e?.message ?? "Não foi possível carregar as movimentações."))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [filtro, versao, tentativa]);

  // Filtro mudou → volta para a primeira página.
  useEffect(() => setPagina(1), [periodo, contaId, categoriaId, tipo, valorMin, valorMax, buscaAplicada]);

  const temFiltro = !!(contaId || categoriaId || tipo || valorMin || valorMax || buscaAplicada);
  const limpar = () => {
    setContaId("");
    setCategoriaId("");
    setTipo("");
    setValorMin("");
    setValorMax("");
    setBusca("");
  };

  const mudarCategoria = async (id: string, nova: string) => {
    try {
      const r = await alterarCategoriaApi(id, nova || null, aplicarSemelhantes);
      toast.success("Categoria atualizada", {
        description: r.semelhantes ? `Também aplicada a ${r.semelhantes} movimentação(ões) semelhante(s).` : "O Oracle vai lembrar desta escolha.",
      });
      setTentativa((t) => t + 1);
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível alterar a categoria.");
    }
  };

  const totalPaginas = dados ? Math.max(1, Math.ceil(dados.total / POR_PAGINA)) : 1;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar na descrição…"
            prefix={<MagnifyingGlassIcon className="size-4.5" />}
            aria-label="Pesquisa textual"
          />
          <Select
            aria-label="Período"
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value)}
            data={PERIODOS.map((p) => ({ label: p.rotulo, value: p.id }))}
          />
          <Select
            aria-label="Conta"
            value={contaId}
            onChange={(e) => setContaId(e.target.value)}
            data={[{ label: "Todas as contas", value: "" }, ...contas.map((c) => ({ label: `${c.instituicao ?? ""} · ${c.nome}`, value: c.id }))]}
          />
          <Select
            aria-label="Categoria"
            value={categoriaId}
            onChange={(e) => setCategoriaId(e.target.value)}
            data={[
              { label: "Todas as categorias", value: "" },
              { label: "Não categorizada", value: "nenhuma" },
              ...categorias.map((c) => ({ label: c.nome, value: c.id })),
            ]}
          />
          <Select
            aria-label="Tipo"
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoTransacao | "")}
            data={[
              { label: "Todos os tipos", value: "" },
              ...(Object.keys(ROTULO_TIPO_TRANSACAO) as TipoTransacao[]).map((t) => ({ label: ROTULO_TIPO_TRANSACAO[t], value: t })),
            ]}
          />
          <Input value={valorMin} onChange={(e) => setValorMin(e.target.value)} placeholder="Valor mínimo (R$)" inputMode="decimal" aria-label="Valor mínimo" />
          <Input value={valorMax} onChange={(e) => setValorMax(e.target.value)} placeholder="Valor máximo (R$)" inputMode="decimal" aria-label="Valor máximo" />
          <div className="flex items-center">
            <Checkbox
              checked={aplicarSemelhantes}
              onChange={(e) => setAplicarSemelhantes(e.target.checked)}
              label="Corrigir também as semelhantes"
            />
          </div>
        </div>
        {temFiltro && (
          <button type="button" onClick={limpar} className="text-primary-600 dark:text-primary-400 self-start text-xs font-semibold">
            Limpar filtros
          </button>
        )}
      </Card>

      {erro ? (
        <Falha mensagem={erro} onRetry={() => setTentativa((t) => t + 1)} />
      ) : !dados && carregando ? (
        <Carregando texto="Carregando movimentações…" />
      ) : dados && dados.total === 0 ? (
        <CaixaEstado icone={<ReceiptRefundIcon className="dark:text-dark-400 size-10 text-gray-300" />} titulo={temFiltro ? "Nenhuma movimentação com esses filtros" : "Nenhuma movimentação no período"}>
          {temFiltro ? "Ajuste ou limpe os filtros." : "Quando o banco registrar movimentações e você sincronizar, elas aparecem aqui."}
        </CaixaEstado>
      ) : dados ? (
        <Card className={clsx("overflow-hidden", carregando && "opacity-60")}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="dark:bg-dark-800 dark:text-dark-300 bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Data</th>
                  <th className="px-4 py-2.5 font-medium">Descrição</th>
                  <th className="px-4 py-2.5 font-medium">Conta</th>
                  <th className="px-4 py-2.5 font-medium">Categoria</th>
                  <th className="px-4 py-2.5 font-medium">Tipo</th>
                  <th className="px-4 py-2.5 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody className="dark:divide-dark-600 divide-y divide-gray-100">
                {dados.transacoes.map((t) => (
                  <tr key={t.id} className="dark:hover:bg-dark-700/40 hover:bg-gray-50/60">
                    <td className="dark:text-dark-200 px-4 py-2.5 whitespace-nowrap text-gray-600">{dataCurta(t.data)}</td>
                    <td className="px-4 py-2.5">
                      <p className="dark:text-dark-100 max-w-xs truncate font-medium text-gray-800" title={t.descricao}>
                        {t.descricao}
                      </p>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {t.status === "pendente" && (
                          <Badge color="warning" variant="soft" className="text-tiny rounded-full">pendente</Badge>
                        )}
                        {t.totalParcelas && (
                          <Badge color="info" variant="soft" className="text-tiny rounded-full">
                            parcela {t.parcela}/{t.totalParcelas}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="dark:text-dark-300 px-4 py-2.5 text-xs text-gray-500">
                      <p>{t.instituicao ?? "—"}</p>
                      <p>{t.conta.nome}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`Categoria de ${t.descricao}`}
                        value={t.categoria?.id ?? ""}
                        onChange={(e) => void mudarCategoria(t.id, e.target.value)}
                        className={clsx(
                          "dark:border-dark-500 dark:bg-dark-700 dark:text-dark-100 max-w-[11rem] rounded-md border border-gray-200 bg-white px-2 py-1 text-xs",
                          !t.categoria && "text-amber-600 dark:text-amber-400",
                        )}
                        title={
                          t.categoriaOrigem === "manual"
                            ? "Escolhida por você"
                            : t.categoria
                              ? `Automática (confiança ${Math.round(t.confianca * 100)}%)`
                              : "Sem evidência suficiente para categorizar"
                        }
                      >
                        <option value="">Não categorizada</option>
                        {categorias.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="dark:text-dark-300 px-4 py-2.5 text-xs text-gray-500">{ROTULO_TIPO_TRANSACAO[t.tipo]}</td>
                    <td className={clsx("px-4 py-2.5 text-right font-semibold whitespace-nowrap", corValor(t.valor, t.tipo))}>{brl(t.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dark:border-dark-600 flex flex-col items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 sm:flex-row">
            <p className="dark:text-dark-300 text-xs text-gray-500">{dados.total} movimentação(ões)</p>
            {totalPaginas > 1 && (
              <Pagination total={totalPaginas} value={pagina} onChange={setPagina} siblings={1} boundaries={1}>
                <PaginationPrevious />
                <PaginationItems />
                <PaginationNext />
              </Pagination>
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
