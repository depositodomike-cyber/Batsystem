import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { PerfilService } from './perfil.service';
import { MemoriaAprendidaService } from './memoria-aprendida.service';
import { ehCategoriaPerfil } from './perfil.tipos';

class SalvarCategoriaDto {
  /** Valor da categoria; reduzido ao formato dela em `normalizarCategoria`. */
  @IsObject()
  valor!: Record<string, unknown>;
}

class AceitarSugestaoDto {
  /** Texto editado pelo usuário antes de aceitar (opcional). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  texto?: string;

  @IsOptional()
  @IsIn(['preferencia', 'fato'])
  tipo?: 'preferencia' | 'fato';
}

/**
 * Perfil Pessoal (Configurações do Usuário). Pertence ao usuário do JWT: não
 * lê `X-Organizacao-Id` nem aceita id de usuário do cliente — o mesmo perfil
 * vale em qualquer organização ativa e ninguém lê o de outra pessoa.
 */
@Controller('perfil')
@UseGuards(JwtAuthGuard)
export class PerfilController {
  constructor(
    private readonly perfil: PerfilService,
    private readonly memoria: MemoriaAprendidaService,
  ) {}

  @Get()
  obter(@CurrentUser() user: AuthenticatedUser) {
    return this.perfil.obter(user.empresaId, user.id);
  }

  /** Fatos/preferências que a IA percebeu nas conversas e sugere guardar. */
  @Get('sugestoes')
  sugestoes(@CurrentUser() user: AuthenticatedUser) {
    return this.memoria.listarPendentes(user);
  }

  @Post('sugestoes/:id/aceitar')
  aceitar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: AceitarSugestaoDto,
  ) {
    return this.memoria.aceitar(user, id, body);
  }

  @Post('sugestoes/:id/descartar')
  descartar(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.memoria.descartar(user, id);
  }

  /** Aviso do chat: guardado sozinho há pouco (com Desfazer) + o que espera confirmação. */
  @Get('aprendizado/recente')
  aprendizadoRecente(@CurrentUser() user: AuthenticatedUser) {
    return this.memoria.recente(user);
  }

  /** Tira do perfil um item guardado e devolve o que ele tinha substituído. */
  @Post('sugestoes/:id/desfazer')
  desfazer(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.memoria.desfazer(user, id);
  }

  @Put(':categoria')
  salvar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('categoria') categoria: string,
    @Body() body: SalvarCategoriaDto,
  ) {
    if (!ehCategoriaPerfil(categoria)) {
      throw new BadRequestException('Categoria do perfil desconhecida.');
    }
    return this.perfil.salvarCategoria(user.empresaId, user.id, categoria, body.valor);
  }

  @Delete()
  async excluir(@CurrentUser() user: AuthenticatedUser) {
    await this.perfil.excluir(user.empresaId, user.id);
    return { ok: true };
  }
}
