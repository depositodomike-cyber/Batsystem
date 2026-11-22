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
}

/**
 * Log de decisão do Alfred (tabela `decisoes_modelo_ia`). Best-effort e
 * não-bloqueante, como o contador de tokens: registrar a decisão nunca pode
 * derrubar a resposta.
 */
@Injectable()
export class DecisoesModeloService {
  private readonly logger = new Logger(DecisoesModeloService.name);
  private ultimaPoda = 0;

  constructor(private readonly prisma: PrismaService) {}

  registrar(r: RegistroDecisao): void {
    this.prisma.decisaoModeloIa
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
        },
      })
      .then(() => this.podarSeNecessario())
      .catch((err: unknown) => {
        this.logger.warn(`Falha ao registrar decisão de modelo: ${String(err)}`);
      });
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
