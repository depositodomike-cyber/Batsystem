import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { OauthProviderService } from './oauth-provider.service';
import { AgendaApiService, type AgendaCalendario, type AgendaEvento } from './agenda-api.service';
import { AcoesConectoresService } from './acoes-conectores.service';
import type { CapacidadesAgenda } from './agenda-capacidades';
import {
  AjustarAgendaNaListaDto,
  CriarAgendaDto,
  CriarEventoAgendaDto,
  EditarAgendaDto,
  EditarEventoAgendaDto,
  ResponderConviteDto,
} from './dto/agenda.dto';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { AcessoConectores } from './acesso-conectores';
import { enviarRetornoOauth, oauthRetorno, origemOauth } from './oauth-retorno';

/**
 * Fluxo OAuth dos conectores de agenda (`google-calendar`). Rotas espelhadas
 * do EmailController — mesma mecânica, outro recurso:
 *
 * `GET /conectores/agenda/:provedor/autorizar` (JWT) → o front redireciona o
 * usuário para a `url` retornada (tela de consentimento do provedor).
 * `GET /conectores/agenda/:provedor/callback` (público — quem chama é o
 * navegador vindo do provedor) → troca o code pelos tokens e devolve o
 * usuário à página de Conectores.
 * `GET /conectores/agenda/:provedor/conta` (JWT) → confirma a conexão contra
 * a API do provedor (renovando o token se preciso) e devolve a conta.
 * `GET /conectores/agenda/:provedor/eventos` (JWT) → próximos eventos do
 * calendário principal, normalizados; com `inicio`/`fim`, os eventos de
 * todas as agendas visíveis (ou das pedidas em `calendarios`) na janela.
 *
 * Tela da Agenda (só `google-calendar`): capacidades, agendas e escritas
 * (eventos e agendas). Toda escrita é na PRÓPRIA conta, exige a permissão de
 * mexer na própria conexão e o escopo certo na autorização.
 */
@Controller('conectores/agenda/:provedor')
export class AgendaController {
  private readonly logger = new Logger(AgendaController.name);

  constructor(
    private readonly oauth: OauthProviderService,
    private readonly agendaApi: AgendaApiService,
    private readonly acoes: AcoesConectoresService,
    private readonly acesso: AcessoConectores,
  ) {}

  @Get('autorizar')
  @UseGuards(JwtAuthGuard)
  async authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Query('origem') origem?: string,
  ): Promise<{ url: string }> {
    await this.acesso.exigirPodeAlterar(user, provedor);
    return {
      url: this.oauth.buildAuthorizeUrl(
        user.empresaId,
        user.id,
        provedor,
        'agenda',
        origemOauth(origem),
      ),
    };
  }

  @Get('conta')
  @UseGuards(JwtAuthGuard)
  async account(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
  ): Promise<{ conta: string }> {
    return {
      conta: await this.oauth.checkAccount(user.empresaId, user.id, provedor, 'agenda'),
    };
  }

  /** Próximos eventos (padrão: 25, máx. 100). */
  @Get('eventos')
  @UseGuards(JwtAuthGuard)
  async events(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Query('limite') limite?: string,
    @Query('inicio') inicio?: string,
    @Query('fim') fim?: string,
    @Query('calendarios') calendarios?: string,
  ): Promise<{ conta: string | null; eventos: AgendaEvento[] }> {
    const eventos =
      inicio && fim
        ? await this.agendaApi.listarEventos(user.empresaId, user.id, {
            inicio: isoOuErro(inicio),
            fim: isoOuErro(fim),
            calendarios: calendarios ? calendarios.split(',').filter(Boolean) : undefined,
          })
        : await this.agendaApi.listUpcoming(
            user.empresaId,
            user.id,
            provedor,
            Number(limite) || undefined,
          );
    return {
      conta: await this.contaSilenciosa(user.empresaId, user.id, provedor),
      eventos,
    };
  }

  /** O que a conexão permite: a tela só mostra essas ações. */
  @Get('capacidades')
  @UseGuards(JwtAuthGuard)
  async capacidades(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
  ): Promise<CapacidadesAgenda & { conectado: boolean }> {
    exigirGoogle(provedor);
    return this.agendaApi.capacidades(user.empresaId, user.id);
  }

  @Get('calendarios')
  @UseGuards(JwtAuthGuard)
  async calendarios(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
  ): Promise<{ calendarios: AgendaCalendario[] }> {
    exigirGoogle(provedor);
    return { calendarios: await this.agendaApi.listarCalendarios(user.empresaId, user.id) };
  }

  @Post('eventos')
  @UseGuards(JwtAuthGuard)
  async criarEvento(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Body() dto: CriarEventoAgendaDto,
  ): Promise<{ id: string | null; link: string | null }> {
    await this.podeEscrever(user, provedor);
    validarJanela(dto.inicio, dto.fim);
    return this.acoes.criarEvento(user.empresaId, user.id, dto);
  }

  @Patch('eventos/:calendarioId/:eventoId')
  @UseGuards(JwtAuthGuard)
  async editarEvento(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
    @Param('eventoId') eventoId: string,
    @Body() dto: EditarEventoAgendaDto,
  ): Promise<{ link: string | null }> {
    await this.podeEscrever(user, provedor);
    if (dto.inicio && dto.fim) validarJanela(dto.inicio, dto.fim);
    const { etag, ...campos } = dto;
    return this.acoes.editarEvento(user.empresaId, user.id, calendarioId, eventoId, campos, etag);
  }

  @Delete('eventos/:calendarioId/:eventoId')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async excluirEvento(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
    @Param('eventoId') eventoId: string,
    @Query('etag') etag?: string,
    @Query('avisar') avisar?: string,
  ): Promise<void> {
    await this.podeEscrever(user, provedor);
    await this.acoes.excluirEvento(user.empresaId, user.id, calendarioId, eventoId, {
      etagEsperado: etag || undefined,
      avisarConvidados: avisar === 'true',
    });
  }

  @Post('eventos/:calendarioId/:eventoId/resposta')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async responder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
    @Param('eventoId') eventoId: string,
    @Body() dto: ResponderConviteDto,
  ): Promise<void> {
    await this.podeEscrever(user, provedor);
    await this.acoes.responderConvite(user.empresaId, user.id, calendarioId, eventoId, dto.resposta);
  }

  @Post('calendarios')
  @UseGuards(JwtAuthGuard)
  async criarAgenda(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Body() dto: CriarAgendaDto,
  ): Promise<{ id: string }> {
    await this.podeEscrever(user, provedor);
    return this.acoes.criarAgenda(user.empresaId, user.id, dto);
  }

  @Patch('calendarios/:calendarioId')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async editarAgenda(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
    @Body() dto: EditarAgendaDto,
  ): Promise<void> {
    await this.podeEscrever(user, provedor);
    await this.acoes.editarAgenda(user.empresaId, user.id, calendarioId, dto);
  }

  @Delete('calendarios/:calendarioId')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async excluirAgenda(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
  ): Promise<void> {
    await this.podeEscrever(user, provedor);
    await this.acoes.excluirAgenda(user.empresaId, user.id, calendarioId);
  }

  @Patch('calendarios/:calendarioId/lista')
  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  async ajustarNaLista(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Param('calendarioId') calendarioId: string,
    @Body() dto: AjustarAgendaNaListaDto,
  ): Promise<void> {
    await this.podeEscrever(user, provedor);
    await this.acoes.ajustarNaLista(user.empresaId, user.id, calendarioId, dto);
  }

  /** Escrever na própria agenda: mesma permissão de mexer na própria conexão. */
  private async podeEscrever(user: AuthenticatedUser, provedor: string): Promise<void> {
    exigirGoogle(provedor);
    await this.acesso.exigirPodeAlterar(user, provedor);
  }

  /** Conta autorizada só para rotular a agenda — nunca derruba a listagem. */
  private async contaSilenciosa(
    empresaId: string,
    usuarioId: string,
    provedor: string,
  ): Promise<string | null> {
    try {
      return await this.oauth.checkAccount(empresaId, usuarioId, provedor, 'agenda');
    } catch {
      return null;
    }
  }

  @Get('callback')
  async callback(
    @Param('provedor') provedor: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const front = this.oauth.frontRetorno(state);
    // Usuário negou na tela do provedor (ou o provedor reportou erro).
    if (error || !code || !state) {
      enviarRetornoOauth(
        res,
        oauthRetorno(front, provedor, {
          motivo: error ?? 'autorizacao_cancelada',
        }),
      );
      return;
    }
    try {
      const conta = await this.oauth.handleCallback(code, state, 'agenda');
      enviarRetornoOauth(res, oauthRetorno(front, provedor, { conta }));
    } catch (err) {
      this.logger.error(err);
      const motivo =
        err instanceof HttpException
          ? String(
              (err.getResponse() as { message?: string }).message ??
                err.message,
            )
          : 'Erro inesperado ao concluir a autorização.';
      enviarRetornoOauth(res, oauthRetorno(front, provedor, { motivo }));
    }
  }
}

/** A tela da Agenda só existe para o Google Agenda. */
function exigirGoogle(provedor: string): void {
  if (provedor !== 'google-calendar') {
    throw new BadRequestException(`Provedor "${provedor}" não tem esta ação.`);
  }
}

function isoOuErro(v: string): string {
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw new BadRequestException('Data inválida: use ISO 8601.');
  return new Date(t).toISOString();
}

/** Fim igual ou depois do início. */
function validarJanela(inicio: string, fim: string): void {
  const a = Date.parse(inicio);
  const b = Date.parse(fim);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) {
    throw new BadRequestException('O fim do evento precisa ser depois do início.');
  }
}
