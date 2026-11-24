import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import type { AnaliseTarefa, CandidatoAvaliado, ModoIa, ProvedorLlm } from './tipos';

const RETENCAO_MS = 30 * 24 * 60 * 60 * 1000;
const INTERVALO_PODA_MS = 60 * 60 * 1000;

export interface TentativaFalha {
  provider: ProvedorLlm;
  model: string;
  status?: number;
  erro: string;
}

export interface RegistroDecisao {
  empresaId: string;
  usuarioId: string;
  execucaoId?: string;
  fonte: string;
  modo: ModoIa;
  analise: AnaliseTarefa;
  avaliados: CandidatoAvaliado[];
  tentativas: TentativaFalha[];
  provider?: ProvedorLlm;
  model?: string;
  status: 'ok' | 'falhou' | 'bloqueado';
  motivo?: string;
  tokensEntrada?: number;
  tokensSaida?: number;
  custoEstimadoUsd?: number | null;
  precoFonte?: string;
  gratuito: boolean;
  /** Detalhes do consumo, só quando o provedor os reporta. */
  tokensCacheLeitura?: number;
  tokensCacheEscrita?: number;
  tokensRaciocinio?: number;
  latenciaMs?: number;
  etapa?: string;
  agente?: string;
  agentePai?: string;
  chamadasFerramenta?: number;
}

/** Totais de uma execução, somados das decisões atribuídas a ela. */
export interface TotaisExecucao {
  chamadas: number;
  falhas: number;
  tokensEntrada: number;
  tokensSaida: number;
  tokensCacheLeitura: number;
  /** Soma das estimativas; nulo quando alguma chamada ok tem preço desconhecido. */
  custoEstimadoUsd: number | null;
}

const inteiroOuNulo = (n?: number) => (n == null ? null : Math.max(0, Math.round(n)));

/**
 * Log de decisão do Alfred (tabela `decisoes_modelo_ia`). Best-effort e
 * não-bloqueante, como o contador de tokens: registrar a decisão nunca pode
 * derrubar a resposta.
 */
@Injectable()
export class DecisoesModeloService {
  private readonly logger = new Logger(DecisoesModeloService.name);
  private ultimaPoda = 0;
  /**
   * Gravações ainda em voo por execução. O registro é fire-and-forget (não
   * atrasa a resposta), mas os totais da execução são lidos do banco ao
   * concluir: `aguardarExecucao` espera as que faltam antes de somar.
   */
  private readonly pendentes = new Map<string, Set<Promise<unknown>>>();

  constructor(private readonly prisma: PrismaService) {}

  registrar(r: RegistroDecisao): void {
    const gravacao = this.prisma.decisaoModeloIa
      .create({
        data: {
          empresaId: r.empresaId,
          usuarioId: r.usuarioId,
          execucaoId: r.execucaoId ?? null,
          fonte: r.fonte.slice(0, 80),
          modo: r.modo,
          analise: r.analise as unknown as Prisma.InputJsonValue,
          candidatos: r.avaliados as unknown as Prisma.InputJsonValue,
          tentativas: r.tentativas.length
            ? (r.tentativas as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          provider: r.provider ?? null,
          model: r.model ?? null,
          status: r.status,
          motivo: r.motivo?.slice(0, 500) ?? null,
          tokensEntrada: Math.max(0, Math.round(r.tokensEntrada ?? 0)),
          tokensSaida: Math.max(0, Math.round(r.tokensSaida ?? 0)),
          custoEstimadoUsd:
            r.custoEstimadoUsd == null ? null : new Prisma.Decimal(r.custoEstimadoUsd.toFixed(6)),
          precoFonte: r.precoFonte ?? null,
          gratuito: r.gratuito,
          tokensCacheLeitura: inteiroOuNulo(r.tokensCacheLeitura),
          tokensCacheEscrita: inteiroOuNulo(r.tokensCacheEscrita),
          tokensRaciocinio: inteiroOuNulo(r.tokensRaciocinio),
          latenciaMs: inteiroOuNulo(r.latenciaMs),
          etapa: r.etapa?.slice(0, 40) ?? null,
          agente: r.agente?.slice(0, 80) ?? null,
          agentePai: r.agentePai?.slice(0, 80) ?? null,
          chamadasFerramenta: inteiroOuNulo(r.chamadasFerramenta),
        },
      })
      .then(() => this.podarSeNecessario())
      .catch((err: unknown) => {
        this.logger.warn(`Falha ao registrar decisão de modelo: ${String(err)}`);
      });
    if (r.execucaoId) {
      const id = r.execucaoId;
      const set = this.pendentes.get(id) ?? new Set<Promise<unknown>>();
      set.add(gravacao);
      this.pendentes.set(id, set);
      void gravacao.finally(() => {
        set.delete(gravacao);
        if (set.size === 0) this.pendentes.delete(id);
      });
    }
  }

  /** Espera as gravações em voo desta execução (nunca lança). */
  async aguardarExecucao(execucaoId: string): Promise<void> {
    const set = this.pendentes.get(execucaoId);
    if (set?.size) await Promise.allSettled([...set]);
  }

  /**
   * Totais de uma execução a partir das decisões atribuídas a ela (cada
   * chamada é registrada uma vez, na origem — sem contagem dupla).
   */
  async totaisExecucao(execucaoId: string): Promise<TotaisExecucao> {
    await this.aguardarExecucao(execucaoId);
    const rows = await this.prisma.decisaoModeloIa.findMany({
      where: { execucaoId },
      select: {
        status: true,
        tokensEntrada: true,
        tokensSaida: true,
        tokensCacheLeitura: true,
        custoEstimadoUsd: true,
      },
    });
    let custo: number | null = 0;
    const t: TotaisExecucao = {
      chamadas: 0,
      falhas: 0,
      tokensEntrada: 0,
      tokensSaida: 0,
      tokensCacheLeitura: 0,
      custoEstimadoUsd: 0,
    };
    for (const r of rows) {
      if (r.status !== 'ok') {
        if (r.status === 'falhou') t.falhas++;
        continue;
      }
      t.chamadas++;
      t.tokensEntrada += r.tokensEntrada;
      t.tokensSaida += r.tokensSaida;
      t.tokensCacheLeitura += r.tokensCacheLeitura ?? 0;
      if (r.custoEstimadoUsd == null) custo = null;
      else if (custo != null) custo += Number(r.custoEstimadoUsd);
    }
    t.custoEstimadoUsd = custo;
    return t;
  }

  /** Custo médio (USD) das chamadas ok de uma fonte do usuário no período de retenção; nulo sem dados. */
  async custoMedioPorChamada(empresaId: string, usuarioId: string, fonte: string): Promise<number | null> {
    const r = await this.prisma.decisaoModeloIa.aggregate({
      where: { empresaId, usuarioId, fonte, status: 'ok', custoEstimadoUsd: { not: null } },
      _avg: { custoEstimadoUsd: true },
    });
    return r._avg.custoEstimadoUsd == null ? null : Number(r._avg.custoEstimadoUsd);
  }

  /** Últimas decisões do usuário (para inspeção na interface/diagnóstico). */
  async recentes(empresaId: string, usuarioId: string, limite = 20) {
    const rows = await this.prisma.decisaoModeloIa.findMany({
      where: { empresaId, usuarioId },
      orderBy: { criadoEm: 'desc' },
      take: Math.min(100, Math.max(1, limite)),
    });
    return rows.map((d) => ({
      ...d,
      custoEstimadoUsd: d.custoEstimadoUsd == null ? null : Number(d.custoEstimadoUsd),
    }));
  }

  private podarSeNecessario(): void {
    const agora = Date.now();
    if (agora - this.ultimaPoda < INTERVALO_PODA_MS) return;
    this.ultimaPoda = agora;
    this.prisma.decisaoModeloIa
      .deleteMany({ where: { criadoEm: { lt: new Date(agora - RETENCAO_MS) } } })
      .catch((err: unknown) => {
        this.logger.warn(`Falha ao podar decisões antigas: ${String(err)}`);
      });
  }
}
