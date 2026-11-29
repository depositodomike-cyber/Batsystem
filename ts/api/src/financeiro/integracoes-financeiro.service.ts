// Pontes do Financeiro com o resto do Oracle, todas incrementais e opcionais:
// - Resumo Matinal: bloco determinístico de alertas (sem IA, sem extrato);
// - Insights: depois de sincronizar, SE o titular ligou, manda só
//   indicadores agregados para o gerador de insights que já existe.
// Nenhum módulo existente muda de comportamento sem conexão financeira.
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '@/prisma/prisma.service';
import { FinanceiroService } from './financeiro.service';
import { SincronizacaoFinanceiraService, type ResultadoSincronizacao } from './sincronizacao.service';
import type { Escopo } from './analise.service';
import type { AlertaFinanceiro } from './motor/alertas';

export interface ResumoFinanceiroBriefing {
  atualizadoEm: string | null;
  desatualizado: boolean;
  saldoConsolidado: number;
  saldoProjetado7d: number | null;
  alertas: Pick<AlertaFinanceiro, 'id' | 'tipo' | 'nivel' | 'titulo' | 'texto' | 'data' | 'natureza'>[];
  /** Frase pronta, montada por regra (ex.: "Duas faturas vencem em breve..."). */
  frase: string;
}

/** Contrato mínimo do gerador de insights (evita importar o AiModule aqui). */
interface GeradorInsights {
  gerarDeMaterial(
    empresaId: string,
    usuarioId: string,
    m: { titulo: string; conteudo: string; origem: string; max?: number },
  ): Promise<unknown[]>;
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function fraseBriefing(alertas: AlertaFinanceiro[], saldo7: number | null): string {
  const faturas = alertas.filter((a) => a.tipo === 'fatura_vencendo').length;
  const saldoBaixo = alertas.some((a) => a.tipo === 'saldo_projetado_baixo' && a.titulo.includes('7 dias'));
  const partes: string[] = [];
  if (faturas === 1) partes.push('Você tem uma fatura próxima do vencimento');
  else if (faturas > 1) partes.push(`Você tem ${faturas} faturas próximas do vencimento`);
  if (saldoBaixo && saldo7 !== null) partes.push(`seu saldo projetado para os próximos 7 dias (${brl(saldo7)}) exige atenção`);
  if (!partes.length) {
    const outros = alertas.filter((a) => a.nivel !== 'informativo').length;
    return outros ? `${outros} alerta(s) financeiro(s) para olhar hoje.` : 'Nenhum alerta financeiro relevante hoje.';
  }
  const texto = partes.join(' e ');
  return `${texto[0].toUpperCase()}${texto.slice(1)}.`;
}

@Injectable()
export class IntegracoesFinanceiroService implements OnModuleInit {
  private readonly logger = new Logger(IntegracoesFinanceiroService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly financeiro: FinanceiroService,
    private readonly sync: SincronizacaoFinanceiraService,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    this.sync.aoSincronizar((e, r) => this.gerarInsights(e, r));
  }

  /** Bloco do Resumo Matinal, ou null (sem conexão / desligado pelo titular). */
  async resumoParaBriefing(empresaId: string, usuarioId: string): Promise<ResumoFinanceiroBriefing | null> {
    const e = { empresaId, usuarioId };
    const conexoes = await this.prisma.conexaoFinanceira.count({ where: { usuarioId, empresaId } });
    if (!conexoes) return null;
    const prefs = await this.financeiro.preferencias(e);
    if (!prefs.incluirNoResumoMatinal) return null;
    const [status, alertas, projs, patr] = await Promise.all([
      this.financeiro.status(e, 'membro'),
      this.financeiro.alertas(e),
      this.financeiro.projecoes(e),
      this.financeiro.patrimonio(e),
    ]);
    const relevantes = alertas.filter((a) => a.nivel !== 'informativo' || a.tipo === 'dados_desatualizados').slice(0, 5);
    const saldo7 = projs.find((p) => p.horizonteDias === 7)?.saldoProjetado ?? null;
    return {
      atualizadoEm: status.sincronizadoEm,
      desatualizado: status.desatualizado,
      saldoConsolidado: patr.observado.saldoContas,
      saldoProjetado7d: saldo7,
      alertas: relevantes.map(({ id, tipo, nivel, titulo, texto, data, natureza }) => ({ id, tipo, nivel, titulo, texto, data, natureza })),
      frase: fraseBriefing(relevantes, saldo7),
    };
  }

  /** Texto agregado para o gerador de insights: só totais e variações, nunca extrato. */
  async textoParaInsights(e: Escopo): Promise<string> {
    const r = await this.financeiro.resumo(e);
    const rec = await this.financeiro.recorrencias(e);
    const linhas = [
      `Resumo financeiro pessoal (fonte: Meu Pluggy via Oracle; valores agregados).`,
      `Mês ${r.mes} (parcial): receitas ${brl(r.observado.receitas)}, despesas ${brl(r.observado.despesas)}.`,
      `Média de receita dos últimos 3 meses (estimado): ${brl(r.estimado.receitaMedia3m)}.`,
      `Despesas recorrentes mensais (estimado): ${brl(r.estimado.despesasRecorrentesMensais)}; comprometimento da renda: ${
        r.estimado.comprometimentoRenda != null ? `${Math.round(r.estimado.comprometimentoRenda * 100)}%` : 'sem base'
      }.`,
      `Variação das despesas do último mês fechado vs anterior: ${
        r.estimado.evolucaoDespesas != null ? `${Math.round(r.estimado.evolucaoDespesas * 100)}%` : 'sem base'
      }.`,
      `Capacidade estimada de economia mensal: ${brl(r.estimado.capacidadeEconomiaMensal)}.`,
      `Patrimônio financeiro observado: ${brl(r.observado.patrimonio)}.`,
      `Maiores categorias do mês: ${r.observado.porCategoria
        .slice(0, 5)
        .map((c) => `${c.nome} ${brl(c.total)}`)
        .join('; ') || 'sem gastos'}.`,
      `Recorrências detectadas: ${rec.length} (${rec
        .filter((x) => x.valorMedio < 0)
        .slice(0, 5)
        .map((x) => `${x.descricao} ~${brl(Math.abs(x.valorMedio))}`)
        .join('; ')}).`,
      `Série de 6 meses (receitas/despesas): ${r.serie
        .slice(-6)
        .map((m) => `${m.mes} ${brl(m.receitas)}/${brl(m.despesas)}`)
        .join('; ')}.`,
    ];
    return linhas.join('\n');
  }

  private async gerarInsights(e: Escopo, r: ResultadoSincronizacao): Promise<void> {
    if (!r.ok || !r.novas) return;
    const prefs = await this.financeiro.preferencias(e);
    if (!prefs.insightsAutomaticos) return;
    let gerador: GeradorInsights | null = null;
    try {
      // Carregado sob demanda: o AiModule depende do Financeiro (Resumo Matinal), não o contrário.
      const { InsightsService } = await import('@/insights/insights.service');
      gerador = this.moduleRef.get(InsightsService, { strict: false }) as unknown as GeradorInsights;
    } catch {
      gerador = null;
    }
    if (!gerador) return;
    const conteudo = await this.textoParaInsights(e);
    await gerador.gerarDeMaterial(e.empresaId, e.usuarioId, {
      titulo: 'Financeiro — indicadores após sincronização',
      conteudo,
      origem: 'Financeiro',
      max: 3,
    });
  }
}
