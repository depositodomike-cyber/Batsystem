import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import clsx from "clsx";
import { TrashIcon } from "@heroicons/react/24/outline";
import { Button, Card, Progress } from "@/components/ui";
import { Input, Select } from "@/components/ui/Form";
import {
  categoriasApi,
  criarMetaApi,
  metasApi,
  projecoesApi,
  removerMetaApi,
  resumoFinanceiroApi,
  type CategoriaFinanceira,
  type MetaFinanceira,
  type ProjecaoFinanceira,
  type ResumoFinanceiro,
} from "@/services/api/financeiro";
import { brl, dataCurta, porcentagem } from "./modelo";
import { CaixaEstado, Carregando, CartaoIndicador, Falha, Natureza, TituloSecao } from "./comum";

export function Planejamento({ versao }: { versao: number }) {
  const [projecoes, setProjecoes] = useState<ProjecaoFinanceira[] | null>(null);
  const [metas, setMetas] = useState<MetaFinanceira[]>([]);
  const [resumo, setResumo] = useState<ResumoFinanceiro | null>(null);
  const [categorias, setCategorias] = useState<CategoriaFinanceira[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  const [tipo, setTipo] = useState<"meta" | "orcamento">("meta");
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [prazo, setPrazo] = useState("");
  const [categoriaId, setCategoriaId] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let vivo = true;
    setErro(null);
    Promise.all([projecoesApi(), metasApi(), resumoFinanceiroApi(), categoriasApi()])
      .then(([p, m, r, c]) => {
        if (!vivo) return;
        setProjecoes(p);
        setMetas(m);
        setResumo(r);
        setCategorias(c.filter((x) => x.tipo === "despesa"));
      })
      .catch((e) => vivo && setErro(e?.message ?? "Não foi possível carregar o planejamento."));
    return () => {
      vivo = false;
    };
  }, [versao, tentativa]);

  const criar = async (ev: FormEvent) => {
    ev.preventDefault();
    const v = Number(valor.replace(/\./g, "").replace(",", "."));
    if (!titulo.trim() || !Number.isFinite(v) || v <= 0) {
      toast.error("Informe um título e um valor maior que zero.");
      return;
    }
    if (tipo === "orcamento" && !categoriaId) {
      toast.error("Escolha a categoria do orçamento.");
      return;
    }
    setSalvando(true);
    try {
      await criarMetaApi({ tipo, titulo: titulo.trim(), valorAlvo: v, prazo: prazo || null, categoriaId: tipo === "orcamento" ? categoriaId : null });
      setTitulo("");
      setValor("");
      setPrazo("");
      setCategoriaId("");
      toast.success(tipo === "orcamento" ? "Orçamento criado" : "Meta criada");
      setTentativa((t) => t + 1);
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (id: string) => {
    try {
      await removerMetaApi(id);
      setMetas((m) => m.filter((x) => x.id !== id));
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Não foi possível remover.");
    }
  };

  if (erro) return <Falha mensagem={erro} onRetry={() => setTentativa((t) => t + 1)} />;
  if (!projecoes || !resumo) return <Carregando texto="Carregando planejamento…" />;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <TituloSecao acao={<Natureza tipo="estimado" />}>Projeção de saldo</TituloSecao>
        {projecoes.length ? (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {projecoes.map((p) => (
                <CartaoIndicador
                  key={p.horizonteDias}
                  rotulo={`Em ${p.horizonteDias} dias`}
                  valor={brl(p.saldoProjetado)}
                  natureza="estimado"
                  destaque={(p.saldoProjetado ?? 0) < 0 ? "negativo" : undefined}
                  dica={`Confiança ${porcentagem(p.confianca)} · −${brl(p.saidasRecorrentes + p.saidasVariaveis + p.faturasAVencer)} / +${brl(p.entradasPrevistas)}`}
                />
              ))}
            </div>
            <Card className="mt-3 p-4">
              <p className="dark:text-dark-200 text-xs font-medium text-gray-600">Premissas (projeção não é garantia)</p>
              <ul className="dark:text-dark-300 mt-1 list-disc pl-5 text-xs text-gray-500">
                {projecoes[0].premissas.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <p className="dark:text-dark-400 text-tiny mt-2 text-gray-400">Gerada {dataCurta(projecoes[0].geradaEm)}.</p>
            </Card>
          </>
        ) : (
          <CaixaEstado titulo="Ainda sem projeção">Sincronize as contas para o Oracle calcular a projeção.</CaixaEstado>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <CartaoIndicador rotulo="Capacidade estimada de economia" valor={brl(resumo.estimado.capacidadeEconomiaMensal)} natureza="estimado" dica={`Média do resultado de ${resumo.estimado.mesesComHistorico} mês(es) fechado(s)`} />
        <CartaoIndicador rotulo="Receita média (3 meses)" valor={brl(resumo.estimado.receitaMedia3m)} natureza="estimado" />
        <CartaoIndicador rotulo="Despesas recorrentes / mês" valor={brl(resumo.estimado.despesasRecorrentesMensais)} natureza="estimado" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <TituloSecao>Metas e orçamentos</TituloSecao>
          {metas.length ? (
            <ul className="flex flex-col gap-3">
              {metas.map((m) => {
                const pct = Math.min(1, Math.max(0, m.progresso ?? 0));
                const estourou = m.tipo === "orcamento" && (m.progresso ?? 0) > 1;
                return (
                  <li key={m.id} className="dark:border-dark-600 rounded-lg border border-gray-100 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="dark:text-dark-100 text-sm font-medium text-gray-800">{m.titulo}</p>
                        <p className="dark:text-dark-400 text-tiny text-gray-400">
                          {m.tipo === "orcamento" ? "Orçamento do mês" : "Meta"} · {brl(m.atual)} de {brl(m.valorAlvo)}
                          {m.prazo ? ` · até ${dataCurta(m.prazo)}` : ""}
                        </p>
                      </div>
                      <button type="button" aria-label="Remover" onClick={() => void remover(m.id)} className="dark:text-dark-400 text-gray-400 hover:text-rose-500">
                        <TrashIcon className="size-4" />
                      </button>
                    </div>
                    <Progress value={pct * 100} color={estourou ? "error" : m.tipo === "orcamento" ? "warning" : "success"} className={clsx("mt-2 h-1.5")} />
                  </li>
                );
              })}
            </ul>
          ) : (
            <CaixaEstado titulo="Nenhuma meta ou orçamento">Crie ao lado. O progresso usa os dados reais das suas contas.</CaixaEstado>
          )}
        </Card>

        <Card className="p-4 lg:col-span-2">
          <TituloSecao>Nova meta ou orçamento</TituloSecao>
          <form onSubmit={(e) => void criar(e)} className="flex flex-col gap-3">
            <Select
              label="Tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "meta" | "orcamento")}
              data={[
                { label: "Meta (juntar um valor)", value: "meta" },
                { label: "Orçamento mensal (teto de gasto)", value: "orcamento" },
              ]}
            />
            <Input label="Título" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tipo === "meta" ? "Reserva de emergência" : "Restaurantes"} />
            <Input label="Valor (R$)" value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="0,00" />
            {tipo === "orcamento" ? (
              <Select
                label="Categoria"
                value={categoriaId}
                onChange={(e) => setCategoriaId(e.target.value)}
                data={[{ label: "Escolha…", value: "" }, ...categorias.map((c) => ({ label: c.nome, value: c.id }))]}
              />
            ) : (
              <Input label="Prazo (opcional)" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
            )}
            <Button type="submit" color="primary" disabled={salvando} className="mt-1">
              {salvando ? "Salvando…" : "Criar"}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
