// Motor financeiro aplicado aos dados de um titular: carrega o que está
// gravado, calcula (funções puras de ./motor) e persiste o que é derivado —
// recorrências, a fotografia do dia e as projeções.
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import type { TransacaoMotor } from './tipos';
import {
  centavosParaDecimal,
  DIA_MS,
  FUSO_PADRAO,
  paraCentavos,
} from './motor/comum';
import { detectarRecorrencias, type Recorrencia } from './motor/recorrencia';
import { calcularIndicadores, type Indicadores, type Posicao } from './motor/indicadores';
import { HORIZONTES, projetar, type Projecao } from './motor/projecao';

/** Histórico que o motor considera (12 meses + folga). */
export const JANELA_ANALISE_DIAS = 400;

export interface Escopo {
  empresaId: string;
  usuarioId: string;
}

export interface FaturaAberta {
  contaId: string;
  conta: string;
  vencimento: Date;
  totalCentavos: number;
}

@Injectable()
export class AnaliseFinanceiraService {
  constructor(private readonly prisma: PrismaService) {}

  async transacoesMotor(usuarioId: string, dias = JANELA_ANALISE_DIAS): Promise<TransacaoMotor[]> {
    const desde = new Date(Date.now() - dias * DIA_MS);
    const linhas = await this.prisma.transacaoFinanceira.findMany({
      where: { usuarioId, data: { gte: desde }, status: { not: 'removida' } },
      select: {
        id: true,
        contaId: true,
        descricaoNormalizada: true,
        valor: true,
        data: true,
        status: true,
        tipo: true,
        categoriaId: true,
        totalParcelas: true,
        parcela: true,
        conta: { select: { tipo: true } },
      },
      orderBy: { data: 'asc' },
    });
    return linhas.map((t) => ({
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
    }));
  }

  async posicao(usuarioId: string): Promise<Posicao & { faturas: FaturaAberta[] }> {
    const [contas, investimentos, faturas] = await Promise.all([
      this.prisma.contaFinanceira.findMany({
        where: { usuarioId, conexao: { status: { notIn: ['revogada'] } } },
        select: { id: true, nome: true, tipo: true, saldo: true, dadosCredito: true },
      }),
      this.prisma.investimentoFinanceiro.findMany({ where: { usuarioId }, select: { saldo: true } }),
      this.prisma.faturaCartao.findMany({
        where: { usuarioId, vencimento: { gte: new Date(Date.now() - 2 * DIA_MS) } },
        select: { contaId: true, vencimento: true, total: true },
        orderBy: { vencimento: 'asc' },
      }),
    ]);
    let saldoContas = 0;
    let obrigacoes = 0;
    const abertas: FaturaAberta[] = [];
    for (const c of contas) {
      const saldo = paraCentavos(c.saldo);
      if (c.tipo !== 'cartao_credito') {
        saldoContas += saldo;
        continue;
      }
      obrigacoes += Math.max(0, saldo);
      // Fatura do próprio banco, se houver; senão a fatura em aberto da conta.
      const daConta = faturas.find((f) => f.contaId === c.id);
      if (daConta) {
        abertas.push({ contaId: c.id, conta: c.nome, vencimento: daConta.vencimento, totalCentavos: paraCentavos(daConta.total) });
      } else {
        const venc = (c.dadosCredito as { vencimento?: string } | null)?.vencimento;
        if (venc && saldo > 0) abertas.push({ contaId: c.id, conta: c.nome, vencimento: new Date(venc), totalCentavos: saldo });
      }
    }
    return {
      saldoContas,
      obrigacoes,
      investimentos: investimentos.reduce((a, i) => a + paraCentavos(i.saldo), 0),
      faturas: abertas,
    };
  }

  async recorrencias(usuarioId: string): Promise<Recorrencia[]> {
    const linhas = await this.prisma.recorrenciaFinanceira.findMany({ where: { usuarioId } });
    return linhas.map((r) => ({
      chave: r.chave,
      descricao: r.descricao,
      categoriaId: r.categoriaId,
      tipo: r.tipo as Recorrencia['tipo'],
      valorMedioCentavos: paraCentavos(r.valorMedio),
      periodicidadeDias: r.periodicidadeDias,
      ultimaOcorrencia: r.ultimaOcorrencia,
      proximaPrevista: r.proximaPrevista,
      ocorrencias: r.ocorrencias,
      confianca: r.confianca,
      criterios: (r.criterios ?? {}) as Record<string, unknown>,
    }));
  }

  /** Indicadores atuais (nada é gravado). */
  async indicadores(usuarioId: string, hoje = new Date()): Promise<Indicadores> {
    const [tx, rec, pos] = await Promise.all([
      this.transacoesMotor(usuarioId),
      this.recorrencias(usuarioId),
      this.posicao(usuarioId),
    ]);
    return calcularIndicadores(tx, rec, pos, hoje, FUSO_PADRAO);
  }

  /**
   * Recalcula e grava os derivados. Devolve as recorrências que não existiam
   * antes (para o alerta "nova cobrança recorrente").
   */
  async recalcular(e: Escopo, hoje = new Date()): Promise<{ novas: Recorrencia[]; projecoes: Projecao[] }> {
    const tx = await this.transacoesMotor(e.usuarioId);
    const detectadas = detectarRecorrencias(tx, hoje);
    const antigas = new Set(
      (await this.prisma.recorrenciaFinanceira.findMany({ where: { usuarioId: e.usuarioId }, select: { chave: true } })).map(
        (r) => r.chave,
      ),
    );
    const pos = await this.posicao(e.usuarioId);
    const ind = calcularIndicadores(tx, detectadas, pos, hoje, FUSO_PADRAO);
    const projecoes = HORIZONTES.map((h) => projetar(pos.saldoContas, tx, detectadas, hoje, h, pos.faturas));
    const diaUtc = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate()));

    await this.prisma.$transaction([
      // Recorrência é derivada: a lista vigente substitui a anterior.
      this.prisma.recorrenciaFinanceira.deleteMany({
        where: { usuarioId: e.usuarioId, chave: { notIn: detectadas.map((r) => r.chave) } },
      }),
      ...detectadas.map((r) => {
        const dados = {
          descricao: r.descricao,
          categoriaId: r.categoriaId,
          tipo: r.tipo,
          valorMedio: centavosParaDecimal(r.valorMedioCentavos),
          periodicidadeDias: r.periodicidadeDias,
          ultimaOcorrencia: r.ultimaOcorrencia,
          proximaPrevista: r.proximaPrevista,
          ocorrencias: r.ocorrencias,
          confianca: r.confianca,
          criterios: r.criterios as Prisma.InputJsonValue,
        };
        return this.prisma.recorrenciaFinanceira.upsert({
          where: { usuarioId_chave: { usuarioId: e.usuarioId, chave: r.chave } },
          create: { empresaId: e.empresaId, usuarioId: e.usuarioId, chave: r.chave, ...dados },
          update: dados,
        });
      }),
      this.prisma.snapshotFinanceiro.upsert({
        where: { usuarioId_data: { usuarioId: e.usuarioId, data: diaUtc } },
        create: {
          empresaId: e.empresaId,
          usuarioId: e.usuarioId,
          data: diaUtc,
          ...this.valoresSnapshot(ind),
        },
        update: this.valoresSnapshot(ind),
      }),
      ...projecoes.map((p) => {
        const dados = {
          saldoInicial: centavosParaDecimal(p.saldoInicial),
          saldoProjetado: centavosParaDecimal(p.saldoProjetado),
          premissas: {
            premissas: p.premissas,
            entradasPrevistas: p.entradasPrevistas,
            saidasRecorrentes: p.saidasRecorrentes,
            saidasVariaveis: p.saidasVariaveis,
            faturasAVencer: p.faturasAVencer,
          } as Prisma.InputJsonValue,
          confianca: p.confianca,
          geradaEm: hoje,
        };
        return this.prisma.projecaoFinanceira.upsert({
          where: { usuarioId_horizonteDias: { usuarioId: e.usuarioId, horizonteDias: p.horizonteDias } },
          create: { empresaId: e.empresaId, usuarioId: e.usuarioId, horizonteDias: p.horizonteDias, ...dados },
          update: dados,
        });
      }),
    ]);

    // Na primeira análise tudo é "novo"; só avisamos o que surgir depois.
    const novas = antigas.size ? detectadas.filter((r) => !antigas.has(r.chave)) : [];
    return { novas, projecoes };
  }

  private valoresSnapshot(ind: Indicadores) {
    return {
      saldoConsolidado: centavosParaDecimal(ind.saldoConsolidado),
      investimentos: centavosParaDecimal(ind.investimentos),
      obrigacoes: centavosParaDecimal(ind.obrigacoes),
      patrimonio: centavosParaDecimal(ind.patrimonio),
      receitasMes: centavosParaDecimal(ind.mesAtual.receitas),
      despesasMes: centavosParaDecimal(ind.mesAtual.despesas),
    };
  }
}
