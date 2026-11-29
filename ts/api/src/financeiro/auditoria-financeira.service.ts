import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';

export type EventoFinanceiro =
  | 'conexao_adicionada'
  | 'conexao_removida'
  | 'sincronizacao_iniciada'
  | 'sincronizacao_concluida'
  | 'sincronizacao_falhou'
  | 'conexao_sem_acesso'
  | 'categoria_alterada'
  | 'preferencias_alteradas'
  | 'dados_apagados'
  | 'respostas_descartadas';

/** Só contagens, códigos e ids internos — nunca valor, descrição ou número de conta. */
export type DetalhesAuditoria = Record<string, string | number | boolean | null>;

/**
 * Trilha do Financeiro (tabela própria, só INSERT). Falha ao gravar não
 * derruba a operação: fica no log.
 */
@Injectable()
export class AuditoriaFinanceiraService {
  private readonly logger = new Logger(AuditoriaFinanceiraService.name);

  constructor(private readonly prisma: PrismaService) {}

  async registrar(
    empresaId: string,
    usuarioId: string,
    evento: EventoFinanceiro,
    detalhes: DetalhesAuditoria = {},
    conexaoId: string | null = null,
  ): Promise<void> {
    try {
      await this.prisma.registroFinanceiro.create({
        data: { empresaId, usuarioId, conexaoId, evento, detalhes: detalhes as Prisma.InputJsonValue },
      });
    } catch (e) {
      this.logger.warn(`auditoria financeira não gravada (${evento}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async listar(usuarioId: string, limite = 50) {
    return this.prisma.registroFinanceiro.findMany({
      where: { usuarioId },
      orderBy: { criadoEm: 'desc' },
      take: Math.min(200, limite),
      select: { id: true, evento: true, detalhes: true, conexaoId: true, criadoEm: true },
    });
  }
}
