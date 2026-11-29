// Lógica pura da área Financeiro (sem React): formatação, rótulos de estado
// e decisão de qual estado de tela mostrar. Testada em modelo.test.ts.
import type {
  ConexaoFinanceira,
  StatusConexao,
  StatusFinanceiro,
  TipoConta,
  TipoTransacao,
} from "@/services/api/financeiro";

export const SECOES = [
  { id: "visao-geral", rotulo: "Visão geral" },
  { id: "movimentacoes", rotulo: "Movimentações" },
  { id: "contas", rotulo: "Contas e cartões" },
  { id: "patrimonio", rotulo: "Patrimônio" },
  { id: "planejamento", rotulo: "Planejamento" },
  { id: "configuracoes", rotulo: "Configurações" },
] as const;
export type SecaoFinanceiro = (typeof SECOES)[number]["id"];

export function secaoValida(s: string | null): SecaoFinanceiro {
  return (SECOES.find((x) => x.id === s)?.id ?? "visao-geral") as SecaoFinanceiro;
}

const fmtBRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** "R$ 1.234,56"; null vira "—" (dado não disponível, nunca zero inventado). */
export function brl(v: number | null | undefined): string {
  return v == null || Number.isNaN(v) ? "—" : fmtBRL.format(v);
}

export function porcentagem(v: number | null | undefined, casas = 0): string {
  return v == null ? "—" : `${(v * 100).toFixed(casas).replace(".", ",")}%`;
}

export function dataCurta(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/** "há 3 h", "há 2 dias" — idade de um dado. */
export function idade(iso: string | null | undefined, agora = Date.now()): string {
  if (!iso) return "nunca";
  const min = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

export const ROTULO_TIPO_CONTA: Record<TipoConta, string> = {
  corrente: "Conta corrente",
  poupanca: "Poupança",
  cartao_credito: "Cartão de crédito",
  outra: "Outra",
};

export const ROTULO_TIPO_TRANSACAO: Record<TipoTransacao, string> = {
  receita: "Receita",
  despesa: "Despesa",
  transferencia_interna: "Transferência entre contas",
  pagamento_fatura: "Pagamento de fatura",
};

type Cor = "success" | "warning" | "error" | "info" | "neutral";

export const ROTULO_STATUS: Record<StatusConexao, { texto: string; cor: Cor }> = {
  pendente: { texto: "Aguardando 1ª sincronização", cor: "neutral" },
  ativa: { texto: "Conectada", cor: "success" },
  sincronizando: { texto: "Sincronizando", cor: "info" },
  desatualizada: { texto: "Desatualizada no banco", cor: "warning" },
  erro: { texto: "Falha na sincronização", cor: "error" },
  expirada: { texto: "Autorização expirada", cor: "error" },
  revogada: { texto: "Consentimento revogado", cor: "error" },
};

/** Estado principal da tela, na ordem de prioridade dos estados obrigatórios. */
export type EstadoTela =
  | "carregando"
  | "falha"
  | "sem-configuracao"
  | "sem-conexao"
  | "primeira-sincronizacao"
  | "com-dados";

export function estadoTela(p: {
  carregando: boolean;
  erro: string | null;
  status: StatusFinanceiro | null;
}): EstadoTela {
  if (p.carregando && !p.status) return "carregando";
  if (p.erro && !p.status) return "falha";
  if (!p.status) return "carregando";
  if (!p.status.conexoes.length) return p.status.configurado ? "sem-conexao" : "sem-configuracao";
  if (p.status.conexoes.every((c) => !c.ultimaSincronizacao)) return "primeira-sincronizacao";
  return "com-dados";
}

/** Avisos de topo (podem coexistir com os dados). */
export function avisosConexoes(conexoes: ConexaoFinanceira[], desatualizado: boolean): { nivel: "error" | "warning" | "info"; texto: string }[] {
  const out: { nivel: "error" | "warning" | "info"; texto: string }[] = [];
  for (const c of conexoes) {
    const nome = c.nomeInstituicao ?? "Banco";
    if (c.status === "expirada") out.push({ nivel: "error", texto: `${nome}: a autorização expirou. Refaça o login do MeuPluggy no dashboard da Pluggy e sincronize de novo.` });
    else if (c.status === "revogada") out.push({ nivel: "error", texto: `${nome}: o consentimento foi revogado. Os dados antigos continuam aqui, mas nada novo chega.` });
    else if (c.status === "erro") out.push({ nivel: "error", texto: `${nome}: ${c.mensagem ?? "a última sincronização falhou."}` });
    else if (c.status === "desatualizada") out.push({ nivel: "warning", texto: `${nome}: ${c.mensagem ?? "o banco não atualizou no Meu Pluggy."}` });
  }
  if (desatualizado && !out.length) out.push({ nivel: "info", texto: "Os dados financeiros têm mais de 12 h. Sincronize para atualizar." });
  return out;
}

/** "AAAA-MM-DD" de hoje − n dias (filtro de período). */
export function diasAtras(n: number, hoje = new Date()): string {
  const d = new Date(hoje.getTime() - n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export const PERIODOS = [
  { id: "30", rotulo: "Últimos 30 dias", dias: 30 },
  { id: "90", rotulo: "Últimos 90 dias", dias: 90 },
  { id: "180", rotulo: "Últimos 6 meses", dias: 180 },
  { id: "365", rotulo: "Últimos 12 meses", dias: 365 },
] as const;

/** Classe de cor do valor (entrada verde, saída padrão, neutro cinza). */
export function corValor(valor: number | null, tipo: TipoTransacao): string {
  if (tipo === "transferencia_interna" || tipo === "pagamento_fatura") return "text-gray-500 dark:text-dark-300";
  if (valor != null && valor > 0) return "text-emerald-600 dark:text-emerald-400";
  return "text-gray-800 dark:text-dark-100";
}

/** Texto do resultado de uma sincronização. */
export function resumoSincronizacao(r: { ok: boolean; novas: number; atualizadas: number; removidas: number; mensagem: string | null }): string {
  if (!r.ok) return r.mensagem ?? "Falha na sincronização.";
  const partes = [`${r.novas} nova(s)`, `${r.atualizadas} atualizada(s)`];
  if (r.removidas) partes.push(`${r.removidas} pendente(s) cancelada(s)`);
  return partes.join(", ");
}
