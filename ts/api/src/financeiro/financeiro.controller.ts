import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { FinanceiroService } from './financeiro.service';
import {
  AdicionarConexaoDto,
  AlterarCategoriaDto,
  ApagarDadosDto,
  AtualizarMetaDto,
  CriarCategoriaDto,
  CriarMetaDto,
  FiltroTransacoesDto,
  PreferenciasDto,
} from './dto/financeiro.dto';

const escopo = (u: AuthenticatedUser) => ({ empresaId: u.empresaId, usuarioId: u.id });

/**
 * Financeiro pessoal (somente leitura do banco). Tudo é do titular logado:
 * nenhuma rota recebe usuário/empresa por parâmetro, e o provedor nunca é
 * chamado com credencial vinda do cliente.
 */
@Controller('financeiro')
@UseGuards(JwtAuthGuard)
export class FinanceiroController {
  constructor(private readonly fin: FinanceiroService) {}

  @Get('status')
  status(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.status(escopo(u), u.role);
  }

  @Get('conexoes')
  conexoes(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.listarConexoes(escopo(u));
  }

  @Post('conexoes')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  adicionar(@CurrentUser() u: AuthenticatedUser, @Body() dto: AdicionarConexaoDto) {
    return this.fin.adicionarConexao(escopo(u), dto.itemId);
  }

  @Delete('conexoes/:id')
  remover(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.fin.removerConexao(escopo(u), id);
  }

  /** Sincroniza todas as conexões (ou uma, com :id). Sem polling: chamada explícita. */
  @Post('sincronizar')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  sincronizarTodas(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.sincronizar(escopo(u));
  }

  @Post('conexoes/:id/sincronizar')
  @Throttle({ default: { ttl: 60_000, limit: 6 } })
  sincronizar(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.fin.sincronizar(escopo(u), id);
  }

  @Get('contas')
  contas(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.contas(escopo(u));
  }

  @Get('transacoes')
  transacoes(@CurrentUser() u: AuthenticatedUser, @Query() q: FiltroTransacoesDto) {
    return this.fin.transacoes(escopo(u), q);
  }

  @Patch('transacoes/:id/categoria')
  alterarCategoria(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() dto: AlterarCategoriaDto) {
    return this.fin.alterarCategoria(escopo(u), id, dto.categoriaId ?? null, !!dto.aplicarSemelhantes);
  }

  @Get('categorias')
  categorias(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.categorias(escopo(u));
  }

  @Post('categorias')
  criarCategoria(@CurrentUser() u: AuthenticatedUser, @Body() dto: CriarCategoriaDto) {
    return this.fin.criarCategoria(escopo(u), dto.nome, dto.tipo, dto.paiId);
  }

  @Get('resumo')
  resumo(@CurrentUser() u: AuthenticatedUser, @Query('mes') mes?: string) {
    return this.fin.resumo(escopo(u), mes);
  }

  @Get('gastos-por-categoria')
  gastos(@CurrentUser() u: AuthenticatedUser, @Query('meses') meses?: string) {
    return this.fin.gastosPorCategoria(escopo(u), Number(meses) || 3);
  }

  @Get('recorrencias')
  recorrencias(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.recorrencias(escopo(u));
  }

  @Get('patrimonio')
  patrimonio(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.patrimonio(escopo(u));
  }

  @Get('projecoes')
  projecoes(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.projecoes(escopo(u));
  }

  @Get('alertas')
  alertas(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.alertas(escopo(u));
  }

  @Get('metas')
  metas(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.metas(escopo(u));
  }

  @Post('metas')
  criarMeta(@CurrentUser() u: AuthenticatedUser, @Body() dto: CriarMetaDto) {
    return this.fin.criarMeta(escopo(u), dto);
  }

  @Patch('metas/:id')
  atualizarMeta(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() dto: AtualizarMetaDto) {
    return this.fin.atualizarMeta(escopo(u), id, dto);
  }

  @Delete('metas/:id')
  removerMeta(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string) {
    return this.fin.removerMeta(escopo(u), id);
  }

  @Get('preferencias')
  preferencias(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.preferencias(escopo(u));
  }

  @Patch('preferencias')
  atualizarPreferencias(@CurrentUser() u: AuthenticatedUser, @Body() dto: PreferenciasDto) {
    return this.fin.atualizarPreferencias(escopo(u), dto);
  }

  @Get('registros')
  registros(@CurrentUser() u: AuthenticatedUser) {
    return this.fin.registros(escopo(u));
  }

  /** Eliminação de todos os dados financeiros do titular (exige "APAGAR"). */
  @Post('dados/apagar')
  apagar(@CurrentUser() u: AuthenticatedUser, @Body() _dto: ApagarDadosDto) {
    return this.fin.apagarDados(escopo(u));
  }
}
