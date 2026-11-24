import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { UsoTokensService, type UsoResumo } from './uso-tokens.service';
import { PERIODOS, UsoEficienciaService, type Periodo } from './uso-eficiencia.service';

@Controller('uso')
@UseGuards(JwtAuthGuard)
export class UsoController {
  constructor(
    private readonly uso: UsoTokensService,
    private readonly eficiencia: UsoEficienciaService,
  ) {}

  /**
   * GET /uso/tokens → consumo de tokens da IA do usuário logado nas janelas
   * de 1h/24h/7d. Alimenta o contador do header.
   */
  @Get('tokens')
  tokens(@CurrentUser() user: AuthenticatedUser): Promise<UsoResumo> {
    return this.uso.resumo(user.id);
  }

  /**
   * GET /uso/eficiencia?periodo=24h|7d|30d → indicadores de eficiência do
   * usuário: custo por tarefa concluída, taxa de cache, chamadas repetidas,
   * reaproveitamentos, delegações, falhas e composição por fonte/agente/modelo.
   */
  @Get('eficiencia')
  indicadores(@CurrentUser() user: AuthenticatedUser, @Query('periodo') periodo?: string) {
    const p = (periodo ?? '7d') as Periodo;
    if (!(p in PERIODOS)) throw new BadRequestException('Período inválido: use 24h, 7d ou 30d.');
    return this.eficiencia.eficiencia(user.empresaId, user.id, p);
  }

  /**
   * GET /uso/execucoes/:id/custos → composição do custo de uma execução do
   * orquestrador (por fonte, agente, etapa e modelo), só para o dono.
   */
  @Get('execucoes/:id/custos')
  custos(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.eficiencia.custosExecucao(user.empresaId, user.id, id);
  }
}
