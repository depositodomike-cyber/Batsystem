import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { IsObject } from 'class-validator';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { LayoutTelaService } from './layout-tela.service';

class SalvarLayoutDto {
  @IsObject()
  dados!: Record<string, unknown>;
}

/**
 * Layout visual por usuário e por tela. O usuário vem sempre do JWT — ninguém
 * lê nem grava o layout de outra pessoa.
 */
@Controller('layout-tela')
@UseGuards(JwtAuthGuard)
export class LayoutTelaController {
  constructor(private readonly layouts: LayoutTelaService) {}

  @Get(':tela')
  obter(@CurrentUser() user: AuthenticatedUser, @Param('tela') tela: string) {
    return this.layouts.obter(user.empresaId, user.id, tela);
  }

  @Put(':tela')
  salvar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tela') tela: string,
    @Body() body: SalvarLayoutDto,
  ) {
    return this.layouts.salvar(user.empresaId, user.id, tela, body.dados);
  }
}
