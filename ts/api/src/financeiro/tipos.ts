// Financial Intelligence — tipos internos (independentes do provedor).
//
// O domínio financeiro só conhece estes tipos. Cada provedor (hoje só o
// Meu Pluggy) traduz as próprias respostas para cá em `provedores/*`.
// Valores monetários no motor são CENTAVOS inteiros (sem float nas contas);
// o banco guarda Decimal(18,2) e a API devolve reais com 2 casas.

export type TipoConta = 'corrente' | 'poupanca' | 'cartao_credito' | 'outra';
export type TipoTransacao = 'receita' | 'despesa' | 'transferencia_interna' | 'pagamento_fatura';
export type StatusTransacao = 'confirmada' | 'pendente' | 'removida';
export type StatusConexao =
  | 'pendente'
  | 'ativa'
  | 'sincronizando'
  | 'desatualizada'
  | 'erro'
  | 'expirada'
  | 'revogada';

/** Estado de uma conexão lido do provedor. */
export interface ConexaoProvedor {
  idExterno: string;
  nomeInstituicao: string | null;
  status: StatusConexao;
  /** Status cru (ex.: "UPDATED/SUCCESS"), sem dados pessoais. */
  detalhe: string;
  /** Mensagem legível quando há problema. */
  mensagem: string | null;
  consentimentoExpiraEm: Date | null;
  atualizadoNoProvedor: Date | null;
  /** O provedor ainda devolve dados (expirado/revogado volta vazio). */
  dadosDisponiveis: boolean;
}

export interface ContaProvedor {
  idExterno: string;
  nome: string;
  tipo: TipoConta;
  moeda: string;
  /** Centavos. Cartão: valor devido (positivo). */
  saldoCentavos: number;
  numeroMascarado: string | null;
  dadosCredito: {
    limiteCentavos?: number;
    limiteDisponivelCentavos?: number;
    fechamento?: string;
    vencimento?: string;
    pagamentoMinimoCentavos?: number;
  } | null;
}

export interface TransacaoProvedor {
  idExterno: string;
  descricao: string;
  /** Centavos com sinal na perspectiva do titular: negativo = saída. */
  valorCentavos: number;
  moeda: string;
  data: Date;
  status: 'confirmada' | 'pendente';
  parcela: number | null;
  totalParcelas: number | null;
  mcc: string | null;
  /** Tipo cru e id da fatura, para rastrear a origem. */
  origem: Record<string, string | number | null>;
}

export interface InvestimentoProvedor {
  idExterno: string;
  nome: string;
  tipo: string;
  subtipo: string | null;
  saldoCentavos: number;
  moeda: string;
  dataReferencia: Date | null;
}

export interface FaturaProvedor {
  idExterno: string;
  vencimento: Date;
  totalCentavos: number;
  minimoCentavos: number | null;
}

/** Transação já gravada, no formato que o motor consome. */
export interface TransacaoMotor {
  id: string;
  contaId: string;
  tipoConta: TipoConta;
  descricaoNormalizada: string;
  valorCentavos: number;
  data: Date;
  status: StatusTransacao;
  tipo: TipoTransacao;
  categoriaId: string | null;
  totalParcelas: number | null;
  parcela: number | null;
}

/** Valor marcado como observado (veio do banco) ou estimado (calculado). */
export interface Medida {
  valor: number;
  natureza: 'observado' | 'estimado';
}
