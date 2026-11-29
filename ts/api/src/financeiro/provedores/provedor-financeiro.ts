// Contrato interno de um provedor de dados financeiros. O domínio só fala com
// esta interface; trocar/adicionar provedor não mexe na inteligência.
//
// Somente leitura nesta etapa. Operações que movem dinheiro (Pix,
// transferência, pagamento de fatura) NÃO fazem parte do contrato de
// propósito: quando existirem, entram numa interface separada, com
// autorização do titular, idempotência, trilha de auditoria e confirmação
// do provedor (ver docs/financeiro.md, "Autonomia").
import type {
  ConexaoProvedor,
  ContaProvedor,
  FaturaProvedor,
  InvestimentoProvedor,
  TipoConta,
  TransacaoProvedor,
} from '../tipos';

export type CodigoErroProvedor =
  | 'nao_configurado'
  | 'credenciais_invalidas'
  | 'secret_expirado'
  | 'ip_nao_permitido'
  | 'nao_encontrado'
  | 'sem_permissao'
  | 'limite_excedido'
  | 'indisponivel'
  | 'resposta_invalida';

/** Falha do provedor com mensagem pronta para o titular (sem segredo). */
export class ErroProvedor extends Error {
  constructor(
    readonly codigo: CodigoErroProvedor,
    mensagem: string,
    /** Vale tentar de novo mais tarde (rede, 5xx, limite). */
    readonly temporario = false,
  ) {
    super(mensagem);
    this.name = 'ErroProvedor';
  }
}

export interface ProvedorFinanceiro {
  readonly id: 'pluggy';
  /** Credenciais do Oracle no provedor estão presentes. */
  configurado(): boolean;
  /** Testa as credenciais (lança ErroProvedor). */
  autenticar(): Promise<void>;
  obterConexao(idExterno: string): Promise<ConexaoProvedor>;
  listarContas(idExternoConexao: string): Promise<ContaProvedor[]>;
  listarTransacoes(idExternoConta: string, tipoConta: TipoConta, de: Date, ate: Date): Promise<{ transacoes: TransacaoProvedor[]; descartadas: number }>;
  listarInvestimentos(idExternoConexao: string): Promise<InvestimentoProvedor[]>;
  /** Faturas de cartão; vazio quando o banco não fornece. */
  listarFaturas(idExternoConta: string): Promise<FaturaProvedor[]>;
}

/** Token de injeção (Nest) do provedor ativo. */
export const PROVEDOR_FINANCEIRO = Symbol('PROVEDOR_FINANCEIRO');
