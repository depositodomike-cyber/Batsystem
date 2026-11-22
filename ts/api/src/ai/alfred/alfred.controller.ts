import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { AlfredService } from './alfred.service';
import { DecisoesModeloService } from './decisoes.service';

export class DefinirModoDto {
  @IsIn(['fila', 'manual', 'alfred', 'alfred_free'])
  modo!: string;

  @IsOptional()
  @IsString()
  connectionId?: string | null;

  /** Alfred Free com dado sensível: perguntar (padrão), bloquear ou livre. */
  @IsOptional()
  @IsIn(['perguntar', 'bloquear', 'livre'])
  freeSensiveis?: string;
}

/** Seletor de modelo do Topbar (modo por usuário) e o log de decisões. */
@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AlfredController {
  constructor(
    private readonly alfred: AlfredService,
    private readonly decisoes: DecisoesModeloService,
  ) {}

  /** GET /ai/modo → modo atual, modelos cadastrados e se o Alfred Free está disponível. */
  @Get('modo')
  obter(@CurrentUser() user: AuthenticatedUser) {
    return this.alfred.opcoes(user.empresaId, user.id);
  }

  /** PUT /ai/modo → troca o modo (fila, manual + connectionId, alfred, alfred_free). */
  @Put('modo')
  definir(@CurrentUser() user: AuthenticatedUser, @Body() dto: DefinirModoDto) {
    return this.alfred.definir(user.empresaId, user.id, dto);
  }

  /** GET /ai/modo/decisoes → últimas decisões de modelo do usuário (log). */
  @Get('modo/decisoes')
  decisoesRecentes(@CurrentUser() user: AuthenticatedUser, @Query('limite') limite?: string) {
    return this.decisoes.recentes(user.empresaId, user.id, Number(limite) || 20);
  }
}
