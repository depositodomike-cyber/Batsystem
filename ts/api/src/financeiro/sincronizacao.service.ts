// Sincronização de uma conexão financeira: lê o que o provedor já tem (o Meu
// Pluggy atualiza cada banco 1x/dia; não há refresh manual) e grava no banco
// local de forma idempotente. Sem polling: roda quando o titular pede, quando
// a tela encontra dado velho, ou no timer leve do Oracle Desktop.
import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { CryptoService } from '@/ai/crypto';
import { AuditoriaFinanceiraService } from './auditoria-financeira.service';
import { AnaliseFinanceiraService, type Escopo } from './analise.service';
import { ErroProvedor, PROVEDOR_FINANCEIRO, type ProvedorFinanceiro } from './provedores/provedor-financeiro';
import type { ContaProvedor, StatusConexao, TransacaoProvedor } from './tipos';
import { centavosParaDecimal, chaveDescricao, DIA_MS, normalizarDescricao, paraCentavos } from './motor/comum';
import { classificarTipo, detectarTransferencias } from './motor/transferencias';
import { aplicarPiso, CATEGORIA, categorizar } from './motor/categorizacao';
import type { Recorrencia } from './motor/recorrencia';

/** Primeira carga: o máximo que a Pluggy guarda (12 meses). */
export const HISTORICO_INICIAL_DIAS = 365;
/** Releitura a cada sincronização, para pegar pendentes que mudaram. */
export const JANELA_RELEITURA_DIAS = 30;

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
  recorrenciasNovas: Recorrencia[];
}

export function hashIdExterno(provedor: string, idExterno: string): string {
  return createHash('sha256').update(`${provedor}:${idExterno}`).digest('hex');
}

/** Chamado depois de uma sincronização bem-sucedida (ex.: Insights). */
export type AposSincronizar = (e: Escopo, r: ResultadoSincronizacao) => Promise<void>;

@Injectable()
export class SincronizacaoFinanceiraService {
  private readonly logger = new Logger(SincronizacaoFinanceiraService.name);
  /** Trava por conexão: duas sincronizações da mesma conexão nunca correm juntas. */
  private readonly emAndamento = new Map<string, Promise<ResultadoSincronizacao>>();
  private readonly ouvintes: AposSincronizar[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly auditoria: AuditoriaFinanceiraService,
    private readonly analise: AnaliseFinanceiraService,
    @Inject(PROVEDOR_FINANCEIRO) private readonly provedor: ProvedorFinanceiro,
  ) {}

  aoSincronizar(f: AposSincronizar): void {
    this.ouvintes.push(f);
  }

  sincronizar(e: Escopo, conexaoId: string): Promise<ResultadoSincronizacao> {
    const atual = this.emAndamento.get(conexaoId);
    if (atual) return atual;
    const p = this.executar(e, conexaoId).finally(() => this.emAndamento.delete(conexaoId));
    this.emAndamento.set(conexaoId, p);
    return p;
  }

  /** Sincroniza todas as conexões do titular, uma de cada vez. */
  async sincronizarTodas(e: Escopo): Promise<ResultadoSincronizacao[]> {
    const conexoes = await this.prisma.conexaoFinanceira.findMany({
      where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
      select: { id: true },
    });
    const out: ResultadoSincronizacao[] = [];
    for (const c of conexoes) out.push(await this.sincronizar(e, c.id));
    return out;
  }

  emSincronizacao(conexaoId: string): boolean {
    return this.emAndamento.has(conexaoId);
  }

  private async executar(e: Escopo, conexaoId: string): Promise<ResultadoSincronizacao> {
    const conexao = await this.prisma.conexaoFinanceira.findFirst({
      where: { id: conexaoId, usuarioId: e.usuarioId, empresaId: e.empresaId },
    });
    const vazio = { contas: 0, novas: 0, atualizadas: 0, removidas: 0, descartadas: 0, recorrenciasNovas: [] };
    if (!conexao) {
      return { conexaoId, ok: false, status: 'erro', mensagem: 'Conexão não encontrada.', ...vazio };
    }
    const statusAnterior = conexao.status;
    await this.prisma.conexaoFinanceira.update({ where: { id: conexaoId }, data: { status: 'sincronizando' } });
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'sincronizacao_iniciada', {}, conexaoId);

    try {
      const idExterno = this.crypto.decrypt(conexao.idExternoCifrado);
      // 1–3. Estado da conexão no provedor (autentica junto).
      const estado = await this.provedor.obterConexao(idExterno);
      const baseConexao = {
        nomeInstituicao: estado.nomeInstituicao ?? conexao.nomeInstituicao,
        detalheStatus: estado.detalhe.slice(0, 120),
        consentimentoExpiraEm: estado.consentimentoExpiraEm,
        atualizadoNoProvedor: estado.atualizadoNoProvedor,
      };
      if (!estado.dadosDisponiveis) {
        // Expirada/revogada: o provedor devolve listas vazias. Não tocamos no
        // histórico local — só marcamos o estado.
        await this.prisma.conexaoFinanceira.update({
          where: { id: conexaoId },
          data: { ...baseConexao, status: estado.status, ultimoErro: estado.mensagem },
        });
        await this.auditoria.registrar(e.empresaId, e.usuarioId, 'conexao_sem_acesso', { status: estado.status }, conexaoId);
        return { conexaoId, ok: false, status: estado.status, mensagem: estado.mensagem, ...vazio };
      }

      // 4–8. Contas, transações, investimentos, faturas.
      const agora = new Date();
      const contas = await this.provedor.listarContas(idExterno);
      const regras = await this.regras(e.usuarioId);
      let novas = 0;
      let atualizadas = 0;
      let removidas = 0;
      let descartadas = 0;
      const de = conexao.ultimaSincronizacao
        ? new Date(conexao.ultimaSincronizacao.getTime() - JANELA_RELEITURA_DIAS * DIA_MS)
        : new Date(agora.getTime() - HISTORICO_INICIAL_DIAS * DIA_MS);
      const ate = new Date(agora.getTime() + DIA_MS);

      for (const c of contas) {
        const contaId = await this.gravarConta(e, conexaoId, c);
        const { transacoes, descartadas: d } = await this.provedor.listarTransacoes(c.idExterno, c.tipo, de, ate);
        descartadas += d;
        const r = await this.gravarTransacoes(e, contaId, c, transacoes, regras, de, ate);
        novas += r.novas;
        atualizadas += r.atualizadas;
        removidas += r.removidas;
        if (c.tipo === 'cartao_credito') await this.gravarFaturas(e, contaId, c.idExterno);
      }
      await this.gravarInvestimentos(e, conexaoId, idExterno);
      await this.marcarTransferencias(e.usuarioId);

      // 9. Estado final.
      const statusFinal: StatusConexao = estado.status === 'sincronizando' ? 'ativa' : estado.status;
      await this.prisma.conexaoFinanceira.update({
        where: { id: conexaoId },
        data: { ...baseConexao, status: statusFinal, ultimoErro: estado.mensagem, ultimaSincronizacao: agora },
      });

      // 10. Indicadores afetados.
      const { novas: recorrenciasNovas } = await this.analise.recalcular(e, agora);

      const resultado: ResultadoSincronizacao = {
        conexaoId,
        ok: true,
        status: statusFinal,
        mensagem: estado.mensagem,
        contas: contas.length,
        novas,
        atualizadas,
        removidas,
        descartadas,
        recorrenciasNovas,
      };
      await this.auditoria.registrar(
        e.empresaId,
        e.usuarioId,
        'sincronizacao_concluida',
        { contas: contas.length, novas, atualizadas, removidas, descartadas, status: statusFinal },
        conexaoId,
      );
      if (descartadas) {
        await this.auditoria.registrar(e.empresaId, e.usuarioId, 'respostas_descartadas', { quantidade: descartadas }, conexaoId);
      }
      for (const f of this.ouvintes) {
        f(e, resultado).catch((err) => this.logger.warn(`pós-sincronização falhou: ${String(err)}`));
      }
      return resultado;
    } catch (err) {
      const erro =
        err instanceof ErroProvedor
          ? err
          : new ErroProvedor('indisponivel', 'Falha interna ao gravar os dados financeiros. Nada foi perdido; tente de novo.', true);
      if (!(err instanceof ErroProvedor)) this.logger.error(`sincronização ${conexaoId}: ${err instanceof Error ? err.stack : String(err)}`);
      // Item apagado na Pluggy = autorização perdida; o resto é falha (temporária ou não).
      const status: StatusConexao = erro.codigo === 'nao_encontrado' ? 'revogada' : 'erro';
      await this.prisma.conexaoFinanceira.update({
        where: { id: conexaoId },
        data: { status, ultimoErro: erro.message },
      });
      await this.auditoria.registrar(
        e.empresaId,
        e.usuarioId,
        'sincronizacao_falhou',
        { codigo: erro.codigo, temporario: erro.temporario, statusAnterior },
        conexaoId,
      );
      return { conexaoId, ok: false, status, mensagem: erro.message, ...vazio };
    }
  }

  private async regras(usuarioId: string): Promise<Map<string, string>> {
    const linhas = await this.prisma.regraCategoriaFinanceira.findMany({
      where: { usuarioId },
      select: { padrao: true, categoriaId: true },
    });
    return new Map(linhas.map((r) => [r.padrao, r.categoriaId]));
  }

  private async gravarConta(e: Escopo, conexaoId: string, c: ContaProvedor): Promise<string> {
    const dados = {
      conexaoId,
      nome: c.nome.slice(0, 120),
      tipo: c.tipo,
      moeda: c.moeda,
      saldo: centavosParaDecimal(c.saldoCentavos),
      numeroMascarado: c.numeroMascarado,
      dadosCredito: (c.dadosCredito ?? undefined) as Prisma.InputJsonValue | undefined,
    };
    const conta = await this.prisma.contaFinanceira.upsert({
      where: { usuarioId_provedor_idExterno: { usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: c.idExterno } },
      create: { empresaId: e.empresaId, usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: c.idExterno, ...dados },
      update: dados,
      select: { id: true },
    });
    return conta.id;
  }

  /**
   * Upsert por (titular, provedor, idExterno): rodar duas vezes não duplica.
   * Categoria/tipo definidos à mão pelo titular nunca são sobrescritos.
   * Pendente que sumiu da janela (cancelada ou trocada pela confirmada) vira
   * `removida` — o registro fica, para o histórico.
   */
  async gravarTransacoes(
    e: Escopo,
    contaId: string,
    conta: Pick<ContaProvedor, 'tipo'>,
    transacoes: TransacaoProvedor[],
    regras: ReadonlyMap<string, string>,
    de: Date,
    ate: Date,
  ): Promise<{ novas: number; atualizadas: number; removidas: number }> {
    // A mesma transação pode vir repetida entre páginas: o último registro vale.
    const unicas = new Map(transacoes.map((t) => [t.idExterno, t]));
    const ids = [...unicas.keys()];
    const existentes = new Map(
      (
        await this.prisma.transacaoFinanceira.findMany({
          where: { usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: { in: ids } },
          select: { id: true, idExterno: true, categoriaOrigem: true, contaId: true },
        })
      ).map((t) => [t.idExterno, t]),
    );
    let novas = 0;
    let atualizadas = 0;
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const t of unicas.values()) {
      const normalizada = normalizarDescricao(t.descricao);
      const tipo = classificarTipo(conta.tipo, t.valorCentavos, normalizada);
      const cat = aplicarPiso(categorizar(normalizada, tipo, t.valorCentavos, t.mcc, regras));
      const comuns = {
        contaId,
        descricao: t.descricao,
        descricaoNormalizada: normalizada,
        valor: centavosParaDecimal(t.valorCentavos),
        moeda: t.moeda,
        status: t.status,
        data: t.data,
        parcela: t.parcela,
        totalParcelas: t.totalParcelas,
        mcc: t.mcc,
        origemDados: { provedor: 'pluggy', ...t.origem } as Prisma.InputJsonValue,
      };
      const automatico = { tipo, categoriaId: cat.categoriaId, categoriaOrigem: cat.origem, confianca: cat.confianca };
      const ja = existentes.get(t.idExterno);
      if (!ja) {
        novas++;
        ops.push(
          this.prisma.transacaoFinanceira.create({
            data: { empresaId: e.empresaId, usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: t.idExterno, ...comuns, ...automatico },
          }),
        );
      } else {
        atualizadas++;
        ops.push(
          this.prisma.transacaoFinanceira.update({
            where: { id: ja.id },
            data: ja.categoriaOrigem === 'manual' ? comuns : { ...comuns, ...automatico },
          }),
        );
      }
    }

    let removidas = 0;
    if (unicas.size) {
      const sumidas = await this.prisma.transacaoFinanceira.findMany({
        where: {
          contaId,
          status: 'pendente',
          data: { gte: de, lte: ate },
          idExterno: { notIn: ids },
        },
        select: { id: true },
      });
      removidas = sumidas.length;
      if (removidas) {
        ops.push(
          this.prisma.transacaoFinanceira.updateMany({
            where: { id: { in: sumidas.map((s) => s.id) } },
            data: { status: 'removida' },
          }),
        );
      }
    }
    // Em lotes, cada lote atômico: uma falha no meio não deixa conta pela metade dentro do lote.
    for (let i = 0; i < ops.length; i += 200) {
      await this.prisma.$transaction(ops.slice(i, i + 200));
    }
    return { novas, atualizadas, removidas };
  }

  private async gravarFaturas(e: Escopo, contaId: string, idExternoConta: string): Promise<void> {
    const faturas = await this.provedor.listarFaturas(idExternoConta);
    for (const f of faturas) {
      const dados = {
        contaId,
        vencimento: f.vencimento,
        total: centavosParaDecimal(f.totalCentavos),
        minimo: f.minimoCentavos != null ? centavosParaDecimal(f.minimoCentavos) : null,
      };
      await this.prisma.faturaCartao.upsert({
        where: { usuarioId_provedor_idExterno: { usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: f.idExterno } },
        create: { empresaId: e.empresaId, usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: f.idExterno, ...dados },
        update: dados,
      });
    }
  }

  private async gravarInvestimentos(e: Escopo, conexaoId: string, idExterno: string): Promise<void> {
    const lista = await this.provedor.listarInvestimentos(idExterno);
    const vistos: string[] = [];
    for (const i of lista) {
      vistos.push(i.idExterno);
      const dados = {
        conexaoId,
        nome: i.nome.slice(0, 160),
        tipo: i.tipo,
        subtipo: i.subtipo,
        saldo: centavosParaDecimal(i.saldoCentavos),
        moeda: i.moeda,
        dataReferencia: i.dataReferencia,
      };
      await this.prisma.investimentoFinanceiro.upsert({
        where: { usuarioId_provedor_idExterno: { usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: i.idExterno } },
        create: { empresaId: e.empresaId, usuarioId: e.usuarioId, provedor: 'pluggy', idExterno: i.idExterno, ...dados },
        update: dados,
      });
    }
    // Resgatado por inteiro: some da lista. Zeramos o saldo (o histórico fica nos snapshots).
    await this.prisma.investimentoFinanceiro.updateMany({
      where: { conexaoId, idExterno: { notIn: vistos } },
      data: { saldo: '0' },
    });
  }

  /** Pares entre contas próprias viram transferência interna (salvo escolha manual). */
  private async marcarTransferencias(usuarioId: string): Promise<void> {
    const desde = new Date(Date.now() - (HISTORICO_INICIAL_DIAS + 35) * DIA_MS);
    const linhas = await this.prisma.transacaoFinanceira.findMany({
      where: { usuarioId, data: { gte: desde }, status: { not: 'removida' }, tipo: { in: ['receita', 'despesa'] } },
      select: {
        id: true,
        contaId: true,
        descricaoNormalizada: true,
        valor: true,
        data: true,
        status: true,
        tipo: true,
        categoriaId: true,
        categoriaOrigem: true,
        totalParcelas: true,
        parcela: true,
        conta: { select: { tipo: true } },
      },
    });
    const pares = detectarTransferencias(
      linhas.map((t) => ({
        id: t.id,
        contaId: t.contaId,
        tipoConta: t.conta.tipo,
        descricaoNormalizada: t.descricaoNormalizada,
        valorCentavos: paraCentavos(t.valor),
        data: t.data,
        status: t.status,
        tipo: t.tipo,
        categoriaId: t.categoriaId,
        totalParcelas: t.totalParcelas,
        parcela: t.parcela,
      })),
    );
    const manuais = new Set(linhas.filter((t) => t.categoriaOrigem === 'manual').map((t) => t.id));
    const ids = [...pares].filter((id) => !manuais.has(id));
    if (!ids.length) return;
    await this.prisma.transacaoFinanceira.updateMany({
      where: { id: { in: ids } },
      data: { tipo: 'transferencia_interna', categoriaId: CATEGORIA.transferencias, categoriaOrigem: 'regra', confianca: 0.9 },
    });
  }
}

/** Para testes: a chave usada nas regras aprendidas. */
export const chaveRegra = (descricao: string) => chaveDescricao(normalizarDescricao(descricao));
