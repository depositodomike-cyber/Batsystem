// Meu Pluggy → tipos internos do Oracle. Toda tradução de formato e de sinal
// acontece aqui; o resto do domínio não conhece a Pluggy.
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type {
  ConexaoProvedor,
  ContaProvedor,
  FaturaProvedor,
  InvestimentoProvedor,
  StatusConexao,
  TipoConta,
  TransacaoProvedor,
} from '../../tipos';
import { paraCentavos } from '../../motor/comum';
import { ErroProvedor, type ProvedorFinanceiro } from '../provedor-financeiro';
import { PluggyClient, type DependenciasCliente } from './pluggy.client';
import {
  esquemaConta,
  esquemaFatura,
  esquemaInvestimento,
  esquemaItem,
  esquemaPagina,
  esquemaPaginaCursor,
  esquemaTransacao,
  type PluggyConta,
  type PluggyItem,
  type PluggyTransacao,
} from './pluggy.esquemas';

export const PLUGGY_URL_PADRAO = 'https://api.pluggy.ai';
const MAX_PAGINAS = 200;

/** YYYY-MM-DD (UTC) para os filtros de data da Pluggy. */
const dia = (d: Date) => d.toISOString().slice(0, 10);

/** Status do item (ciclo de vida da Pluggy) → status da conexão no Oracle. */
export function mapearItem(item: PluggyItem, agora = new Date()): ConexaoProvedor {
  const exec = item.executionStatus ?? '';
  const consent = item.consentExpiresAt ? new Date(item.consentExpiresAt) : null;
  let status: StatusConexao;
  let mensagem: string | null = null;
  let dadosDisponiveis = true;

  if (exec === 'USER_AUTHORIZATION_REVOKED') {
    status = 'revogada';
    mensagem = 'A autorização foi revogada no banco ou no Meu Pluggy.';
    dadosDisponiveis = false;
  } else if (exec === 'USER_AUTHORIZATION_EXPIRED' || (consent && consent.getTime() < agora.getTime())) {
    status = 'expirada';
    mensagem = 'A autorização expirou. Refaça o login do MeuPluggy no Demo do dashboard da Pluggy.';
    dadosDisponiveis = false;
  } else if (item.status === 'LOGIN_ERROR') {
    status = 'expirada';
    mensagem = 'O banco recusou o acesso (login inválido). Reconecte no Meu Pluggy.';
  } else if (item.status === 'WAITING_USER_INPUT' || item.status === 'WAITING_USER_ACTION') {
    status = 'erro';
    mensagem = 'O Meu Pluggy está aguardando uma ação sua (ex.: código de confirmação).';
  } else if (item.status === 'OUTDATED') {
    status = 'desatualizada';
    mensagem = 'A última atualização do banco no Meu Pluggy falhou; os dados podem estar atrasados.';
  } else if (item.status === 'UPDATING') {
    status = 'sincronizando';
  } else if (item.status === 'UPDATED') {
    status = 'ativa';
  } else {
    status = 'erro';
    mensagem = `Estado desconhecido do item (${item.status}).`;
  }

  return {
    idExterno: item.id,
    nomeInstituicao: item.connector?.name ?? null,
    status,
    detalhe: [item.status, exec].filter(Boolean).join('/'),
    mensagem,
    consentimentoExpiraEm: consent,
    atualizadoNoProvedor: item.lastUpdatedAt ? new Date(item.lastUpdatedAt) : null,
    dadosDisponiveis,
  };
}

function tipoConta(c: PluggyConta): TipoConta {
  if (c.type === 'CREDIT') return 'cartao_credito';
  if (c.subtype === 'SAVINGS_ACCOUNT') return 'poupanca';
  if (c.subtype === 'CHECKING_ACCOUNT' || c.type === 'BANK') return 'corrente';
  return 'outra';
}

export function mapearConta(c: PluggyConta): ContaProvedor {
  const tipo = tipoConta(c);
  const digitos = (c.number ?? '').replace(/\D/g, '');
  const cd = c.creditData;
  return {
    idExterno: c.id,
    nome: c.marketingName || c.name,
    tipo,
    moeda: c.currencyCode || 'BRL',
    saldoCentavos: paraCentavos(c.balance),
    numeroMascarado: digitos ? digitos.slice(-4) : null,
    dadosCredito:
      tipo === 'cartao_credito' && cd
        ? {
            ...(cd.creditLimit != null ? { limiteCentavos: paraCentavos(cd.creditLimit) } : {}),
            ...(cd.availableCreditLimit != null ? { limiteDisponivelCentavos: paraCentavos(cd.availableCreditLimit) } : {}),
            ...(cd.balanceCloseDate ? { fechamento: cd.balanceCloseDate } : {}),
            ...(cd.balanceDueDate ? { vencimento: cd.balanceDueDate } : {}),
            ...(cd.minimumPayment != null ? { pagamentoMinimoCentavos: paraCentavos(cd.minimumPayment) } : {}),
          }
        : null,
  };
}

/**
 * Sinal na perspectiva do titular (negativo = saiu dinheiro):
 * - conta: DEBIT sai, CREDIT entra;
 * - cartão: valor positivo é compra (sai), negativo é pagamento/estorno.
 */
export function mapearTransacao(t: PluggyTransacao, tipo: TipoConta): TransacaoProvedor {
  const bruto = t.amountInAccountCurrency ?? t.amount;
  const abs = Math.abs(paraCentavos(bruto));
  const valor = tipo === 'cartao_credito' ? -paraCentavos(bruto) : t.type === 'DEBIT' ? -abs : abs;
  const meta = t.creditCardMetadata;
  const total = meta?.totalInstallments ?? null;
  return {
    idExterno: t.id,
    descricao: (t.description || t.descriptionRaw || '').trim().slice(0, 300) || 'Sem descrição',
    valorCentavos: valor,
    moeda: t.currencyCode || 'BRL',
    data: new Date(t.date),
    status: t.status === 'PENDING' ? 'pendente' : 'confirmada',
    parcela: total && total > 1 ? (meta?.installmentNumber ?? null) : null,
    totalParcelas: total && total > 1 ? total : null,
    mcc: meta?.payeeMCC != null ? String(meta.payeeMCC) : null,
    origem: {
      tipo: t.type,
      operacao: t.operationType ?? null,
      fatura: meta?.billId ?? null,
    },
  };
}

/**
 * Provedor Meu Pluggy. As credenciais vêm do ambiente (PLUGGY_CLIENT_ID,
 * PLUGGY_CLIENT_SECRET, PLUGGY_API_URL) e são lidas a cada uso, então o
 * Oracle Desktop pega as novas depois de reiniciar o backend.
 */
@Injectable()
export class PluggyProvedor implements ProvedorFinanceiro {
  readonly id = 'pluggy' as const;
  private cliente: { chave: string; c: PluggyClient } | null = null;
  /** Substituível nos testes. */
  deps: DependenciasCliente = {};

  constructor(private readonly config: ConfigService) {}

  configurado(): boolean {
    return !!(this.config.get<string>('PLUGGY_CLIENT_ID') && this.config.get<string>('PLUGGY_CLIENT_SECRET'));
  }

  private client(): PluggyClient {
    const clientId = this.config.get<string>('PLUGGY_CLIENT_ID')?.trim();
    const clientSecret = this.config.get<string>('PLUGGY_CLIENT_SECRET')?.trim();
    if (!clientId || !clientSecret) {
      throw new ErroProvedor('nao_configurado', 'Configure PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no backend do Oracle.');
    }
    const baseUrl = this.config.get<string>('PLUGGY_API_URL')?.trim() || PLUGGY_URL_PADRAO;
    const chave = `${clientId}|${baseUrl}`;
    if (this.cliente?.chave !== chave) {
      this.cliente = { chave, c: new PluggyClient({ clientId, clientSecret, baseUrl }, this.deps) };
    }
    return this.cliente.c;
  }

  async autenticar(): Promise<void> {
    await this.client().autenticar();
  }

  async obterConexao(idExterno: string): Promise<ConexaoProvedor> {
    const item = await this.client().get(`/items/${encodeURIComponent(idExterno)}`, {}, esquemaItem);
    return mapearItem(item);
  }

  async listarContas(idExternoConexao: string): Promise<ContaProvedor[]> {
    const pag = await this.client().get('/accounts', { itemId: idExternoConexao }, esquemaPagina);
    const contas: ContaProvedor[] = [];
    for (const bruto of pag.results) {
      const r = esquemaConta.safeParse(bruto);
      if (!r.success) continue;
      const c = mapearConta(r.data);
      contas.push(c);
    }
    return contas;
  }

  async listarTransacoes(idExternoConta: string, tipo: TipoConta, de: Date, ate: Date) {
    const transacoes: TransacaoProvedor[] = [];
    let descartadas = 0;
    // Sem pageSize: o /v2/transactions responde 400 a ele (RG-02).
    let caminho = '/v2/transactions';
    let consulta: Record<string, string> = { accountId: idExternoConta, dateFrom: dia(de), dateTo: dia(ate) };
    for (let i = 0; i < MAX_PAGINAS; i++) {
      const pag = await this.client().get(caminho, consulta, esquemaPaginaCursor);
      for (const bruto of pag.results) {
        const r = esquemaTransacao.safeParse(bruto);
        if (r.success) transacoes.push(mapearTransacao(r.data, tipo));
        else descartadas++;
      }
      if (!pag.next) break;
      // A Pluggy devolve `next` como sufixo de consulta pronto ("?accountId=…&after=…"),
      // que vai colado no caminho, sem repetir filtros (RG-03). URL completa
      // (mesmo host, conferido no cliente) e cursor puro também são aceitos.
      if (/^https?:\/\//.test(pag.next)) {
        caminho = pag.next;
        consulta = {};
      } else if (pag.next.startsWith('?')) {
        caminho = `/v2/transactions${pag.next}`;
        consulta = {};
      } else {
        caminho = '/v2/transactions';
        consulta = { after: pag.next };
      }
    }
    return { transacoes, descartadas };
  }

  private async paginado<T>(caminho: string, consulta: Record<string, string>, esquema: z.ZodType<T>): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= MAX_PAGINAS; page++) {
      const pag = await this.client().get(caminho, { ...consulta, page, pageSize: 500 }, esquemaPagina);
      for (const bruto of pag.results) {
        const r = esquema.safeParse(bruto);
        if (r.success) out.push(r.data);
      }
      if (!pag.totalPages || page >= pag.totalPages) break;
    }
    return out;
  }

  async listarInvestimentos(idExternoConexao: string): Promise<InvestimentoProvedor[]> {
    try {
      const lista = await this.paginado('/investments', { itemId: idExternoConexao }, esquemaInvestimento);
      return lista.map((i) => ({
        idExterno: i.id,
        nome: i.name,
        tipo: i.type,
        subtipo: i.subtype ?? null,
        saldoCentavos: paraCentavos(i.balance),
        moeda: i.currencyCode || 'BRL',
        dataReferencia: i.date ? new Date(i.date) : null,
      }));
    } catch (e) {
      // Produto não liberado para o item/plano: sem investimentos, não é falha.
      if (e instanceof ErroProvedor && (e.codigo === 'sem_permissao' || e.codigo === 'nao_encontrado')) return [];
      throw e;
    }
  }

  async listarFaturas(idExternoConta: string): Promise<FaturaProvedor[]> {
    try {
      const lista = await this.paginado('/bills', { accountId: idExternoConta }, esquemaFatura);
      return lista.map((b) => ({
        idExterno: b.id,
        vencimento: new Date(b.dueDate),
        totalCentavos: paraCentavos(b.totalAmount),
        minimoCentavos: b.minimumPaymentAmount != null ? paraCentavos(b.minimumPaymentAmount) : null,
      }));
    } catch (e) {
      // Faturas só existem em alguns bancos (doc: Inter PF, Itaú Cartões).
      if (e instanceof ErroProvedor && (e.codigo === 'sem_permissao' || e.codigo === 'nao_encontrado' || e.codigo === 'resposta_invalida')) return [];
      throw e;
    }
  }
}
