import axios from "@/utils/axios";

// Financeiro (Financial Intelligence) — chama /financeiro no ts/api.
// Tudo é do usuário logado (o servidor usa o JWT); nenhuma credencial do
// provedor passa por aqui. Espelho de ts/api/src/financeiro/financeiro.service.ts.

export type StatusConexao =
  | "pendente"
  | "ativa"
  | "sincronizando"
  | "desatualizada"
  | "erro"
  | "expirada"
  | "revogada";
export type TipoConta = "corrente" | "poupanca" | "cartao_credito" | "outra";
export type TipoTransacao =
  | "receita"
  | "despesa"
  | "transferencia_interna"
  | "pagamento_fatura";

export interface ConexaoFinanceira {
  id: string;
  provedor: string;
  nomeInstituicao: string | null;
  status: StatusConexao;
  sincronizando: boolean;
  mensagem: string | null;
  consentimentoExpiraEm: string | null;
  atualizadoNoProvedor: string | null;
  ultimaSincronizacao: string | null;
  contas: number;
  criadoEm: string;
}

export interface StatusFinanceiro {
  configurado: boolean;
  provedor: string;
  conexoes: ConexaoFinanceira[];
  sincronizadoEm: string | null;
  sugerirSincronizacao: boolean;
  desatualizado: boolean;
}

export interface ContaFinanceira {
  id: string;
  nome: string;
  tipo: TipoConta;
  moeda: string;
  saldo: number | null;
  numeroMascarado: string | null;
  instituicao: string | null;
  conexaoId: string;
  conexaoStatus: StatusConexao;
  ultimaSincronizacao: string | null;
  credito: {
    limite: number | null;
    limiteDisponivel: number | null;
    fechamento: string | null;
    vencimento: string | null;
    pagamentoMinimo: number | null;
  } | null;
  faturas: { id: string; vencimento: string; total: number | null; minimo: number | null }[];
}

export interface TransacaoFinanceira {
  id: string;
  descricao: string;
  valor: number | null;
  moeda: string;
  data: string;
  tipo: TipoTransacao;
  status: "confirmada" | "pendente" | "removida";
  conta: { id: string; nome: string; tipo: TipoConta };
  instituicao: string | null;
  categoria: { id: string; nome: string } | null;
  categoriaOrigem: "regra" | "manual" | "nenhuma";
  confianca: number;
  parcela: number | null;
  totalParcelas: number | null;
}

export interface PaginaTransacoes {
  total: number;
  pagina: number;
  porPagina: number;
  transacoes: TransacaoFinanceira[];
}

export interface FiltroTransacoes {
  de?: string;
  ate?: string;
  contaId?: string;
  categoriaId?: string;
  tipo?: TipoTransacao | "";
  valorMin?: number;
  valorMax?: number;
  busca?: string;
  pagina?: number;
  porPagina?: number;
}

export interface CategoriaFinanceira {
  id: string;
  nome: string;
  tipo: string;
  paiId: string | null;
  origem: string;
  personalizada: boolean;
}

export interface ResumoFinanceiro {
  mes: string;
  observado: {
    receitas: number;
    despesas: number;
    resultado: number;
    pendentes: { receitas: number; despesas: number };
    quantidade: number;
    porCategoria: { categoriaId: string | null; nome: string; total: number; quantidade: number }[];
    saldoConsolidado: number;
    obrigacoes: number;
    investimentos: number;
    patrimonio: number;
  };
  estimado: {
    despesasRecorrentesMensais: number;
    receitaMedia3m: number;
    comprometimentoRenda: number | null;
    capacidadeEconomiaMensal: number;
    evolucaoDespesas: number | null;
    mesesComHistorico: number;
    recorrencias: number;
  };
  serie: { mes: string; receitas: number; despesas: number; resultado: number }[];
}

export interface RecorrenciaFinanceira {
  chave: string;
  descricao: string;
  categoria: string | null;
  tipo: "assinatura" | "conta" | "receita" | "parcela";
  valorMedio: number;
  mensalEquivalente: number | null;
  periodicidadeDias: number;
  ultimaOcorrencia: string;
  proximaPrevista: string;
  ocorrencias: number;
  confianca: number;
  criterios: Record<string, unknown>;
}

export interface PatrimonioFinanceiro {
  observado: { saldoContas: number; investimentos: number; obrigacoes: number; patrimonio: number };
  investimentos: {
    id: string;
    nome: string;
    tipo: string;
    subtipo: string | null;
    saldo: number | null;
    moeda: string;
    instituicao: string | null;
    dataReferencia: string | null;
  }[];
  obrigacoes: { conta: string; vencimento: string; total: number }[];
  historico: { data: string; patrimonio: number | null; saldoContas: number | null; investimentos: number | null; obrigacoes: number | null }[];
}

export interface ProjecaoFinanceira {
  horizonteDias: number;
  saldoInicial: number | null;
  saldoProjetado: number | null;
  entradasPrevistas: number;
  saidasRecorrentes: number;
  saidasVariaveis: number;
  faturasAVencer: number;
  premissas: string[];
  confianca: number;
  geradaEm: string;
  natureza: "estimado";
}

export interface AlertaFinanceiro {
  id: string;
  tipo:
    | "fatura_vencendo"
    | "saldo_projetado_baixo"
    | "gasto_acima_da_media"
    | "recorrencia_nova"
    | "conexao_expirando"
    | "conexao_com_problema"
    | "dados_desatualizados";
  nivel: "atencao" | "importante" | "informativo";
  titulo: string;
  texto: string;
  data?: string;
  natureza: "observado" | "estimado";
}

export interface MetaFinanceira {
  id: string;
  tipo: "meta" | "orcamento";
  titulo: string;
  valorAlvo: number;
  prazo: string | null;
  categoriaId: string | null;
  atual: number;
  progresso: number | null;
}

export interface PreferenciasFinanceiras {
  nivelAutonomia: "observacao" | "organizacao" | "preparacao" | "execucao";
  insightsAutomaticos: boolean;
  incluirNoResumoMatinal: boolean;
  limiteAlertaSaldo: number;
  niveisDisponiveis: readonly ("observacao" | "organizacao")[];
}

export interface RegistroFinanceiro {
  id: string;
  evento: string;
  detalhes: Record<string, unknown>;
  conexaoId: string | null;
  criadoEm: string;
}

export interface ResultadoSincronizacao {
  conexaoId: string;
  ok: boolean;
  status: StatusConexao;
  mensagem: string | null;
  contas: number;
  novas: number;
  atualizadas: number;
  removidas: number;
  descartadas: number;
  recorrenciasNovas: number;
}

export async function statusFinanceiroApi() {
  return (await axios.get<StatusFinanceiro>("/financeiro/status")).data;
}
export async function adicionarConexaoApi(itemId: string) {
  return (await axios.post<{ id: string }>("/financeiro/conexoes", { itemId })).data;
}
export async function removerConexaoApi(id: string) {
  return (await axios.delete<{ ok: boolean }>(`/financeiro/conexoes/${id}`)).data;
}
export async function sincronizarApi(conexaoId?: string) {
  const url = conexaoId ? `/financeiro/conexoes/${conexaoId}/sincronizar` : "/financeiro/sincronizar";
  return (await axios.post<{ resultados: ResultadoSincronizacao[] }>(url, {}, { timeout: 300_000 })).data;
}
export async function contasApi() {
  return (await axios.get<ContaFinanceira[]>("/financeiro/contas")).data;
}
export async function transacoesApi(f: FiltroTransacoes) {
  const params = Object.fromEntries(
    Object.entries(f).filter(([, v]) => v !== undefined && v !== "" && v !== null),
  );
  return (await axios.get<PaginaTransacoes>("/financeiro/transacoes", { params })).data;
}
export async function alterarCategoriaApi(id: string, categoriaId: string | null, aplicarSemelhantes: boolean) {
  return (
    await axios.patch<{ ok: boolean; semelhantes: number }>(`/financeiro/transacoes/${id}/categoria`, {
      categoriaId,
      aplicarSemelhantes,
    })
  ).data;
}
export async function categoriasApi() {
  return (await axios.get<CategoriaFinanceira[]>("/financeiro/categorias")).data;
}
export async function resumoFinanceiroApi(mes?: string) {
  return (await axios.get<ResumoFinanceiro>("/financeiro/resumo", { params: mes ? { mes } : {} })).data;
}
export async function recorrenciasApi() {
  return (await axios.get<RecorrenciaFinanceira[]>("/financeiro/recorrencias")).data;
}
export async function patrimonioApi() {
  return (await axios.get<PatrimonioFinanceiro>("/financeiro/patrimonio")).data;
}
export async function projecoesApi() {
  return (await axios.get<ProjecaoFinanceira[]>("/financeiro/projecoes")).data;
}
export async function alertasFinanceirosApi() {
  return (await axios.get<AlertaFinanceiro[]>("/financeiro/alertas")).data;
}
export async function metasApi() {
  return (await axios.get<MetaFinanceira[]>("/financeiro/metas")).data;
}
export async function criarMetaApi(d: {
  tipo: "meta" | "orcamento";
  titulo: string;
  valorAlvo: number;
  prazo?: string | null;
  categoriaId?: string | null;
}) {
  return (await axios.post<{ id: string }>("/financeiro/metas", d)).data;
}
export async function removerMetaApi(id: string) {
  return (await axios.delete<{ ok: boolean }>(`/financeiro/metas/${id}`)).data;
}
export async function preferenciasFinanceirasApi() {
  return (await axios.get<PreferenciasFinanceiras>("/financeiro/preferencias")).data;
}
export async function atualizarPreferenciasApi(d: Partial<Omit<PreferenciasFinanceiras, "niveisDisponiveis">>) {
  return (await axios.patch<PreferenciasFinanceiras>("/financeiro/preferencias", d)).data;
}
export async function registrosFinanceirosApi() {
  return (await axios.get<RegistroFinanceiro[]>("/financeiro/registros")).data;
}
export async function apagarDadosFinanceirosApi() {
  return (await axios.post<{ ok: boolean }>("/financeiro/dados/apagar", { confirmacao: "APAGAR" })).data;
}
