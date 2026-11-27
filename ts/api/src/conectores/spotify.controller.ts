import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { OauthProviderService } from './oauth-provider.service';
import {
  ErroSpotify,
  SpotifyApiService,
  type ItemSpotify,
  type ResultadoPlayer,
} from './spotify-api.service';
import { TocarSpotifyDto, VolumeSpotifyDto } from './dto/spotify.dto';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { AcessoConectores } from './acesso-conectores';
import { enviarRetornoOauth, oauthRetorno, origemOauth } from './oauth-retorno';

const PROVEDOR = 'spotify';

/**
 * Spotify (conector pessoal) — OAuth no mesmo molde do AgendaController e o
 * player usado pela "trilha do bom dia" do resumo matinal.
 *
 * As rotas do player nunca falham com erro HTTP por causa do Spotify (sem
 * aparelho, sem Premium): devolvem `{ ok:false, motivo, mensagem }` para o
 * resumo seguir sem música.
 */
@Controller('conectores/musica/spotify')
export class SpotifyController {
  private readonly logger = new Logger(SpotifyController.name);

  constructor(
    private readonly oauth: OauthProviderService,
    private readonly spotify: SpotifyApiService,
    private readonly acesso: AcessoConectores,
  ) {}

  @Get('autorizar')
  @UseGuards(JwtAuthGuard)
  async authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Query('origem') origem?: string,
  ): Promise<{ url: string }> {
    await this.acesso.exigirPodeAlterar(user, PROVEDOR);
    return {
      url: this.oauth.buildAuthorizeUrl(
        user.empresaId,
        user.id,
        PROVEDOR,
        'musica',
        origemOauth(origem),
      ),
    };
  }

  @Get('conta')
  @UseGuards(JwtAuthGuard)
  async account(@CurrentUser() user: AuthenticatedUser): Promise<{ conta: string }> {
    return {
      conta: await this.oauth.checkAccount(user.empresaId, user.id, PROVEDOR, 'musica'),
    };
  }

  @Get('buscar')
  @UseGuards(JwtAuthGuard)
  async buscar(
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') q?: string,
  ): Promise<{ itens: ItemSpotify[] }> {
    try {
      return { itens: await this.spotify.buscar(user.empresaId, user.id, q ?? '') };
    } catch (err) {
      if (err instanceof ErroSpotify) throw new BadRequestException(err.message);
      throw err;
    }
  }

  @Post('player/tocar')
  @UseGuards(JwtAuthGuard)
  tocar(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TocarSpotifyDto,
  ): Promise<ResultadoPlayer> {
    return this.spotify.tocar(user.empresaId, user.id, dto.uri, dto.volume);
  }

  @Put('player/volume')
  @UseGuards(JwtAuthGuard)
  volume(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VolumeSpotifyDto,
  ): Promise<ResultadoPlayer> {
    return this.spotify.volume(user.empresaId, user.id, dto.pct);
  }

  /** Abaixa só se houver música tocando (palavra de ativação "Oracle"). */
  @Put('player/abaixar')
  @UseGuards(JwtAuthGuard)
  abaixar(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VolumeSpotifyDto,
  ): Promise<{ abaixou: boolean; volumeAnterior: number | null }> {
    return this.spotify.abaixarSeTocando(user.empresaId, user.id, dto.pct);
  }

  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const front = this.oauth.frontRetorno(state);
    if (error || !code || !state) {
      enviarRetornoOauth(
        res,
        oauthRetorno(front, PROVEDOR, { motivo: error ?? 'autorizacao_cancelada' }),
      );
      return;
    }
    try {
      const conta = await this.oauth.handleCallback(code, state, 'musica');
      enviarRetornoOauth(res, oauthRetorno(front, PROVEDOR, { conta }));
    } catch (err) {
      this.logger.error(err);
      const motivo =
        err instanceof HttpException
          ? String((err.getResponse() as { message?: string }).message ?? err.message)
          : 'Erro inesperado ao concluir a autorização.';
      enviarRetornoOauth(res, oauthRetorno(front, PROVEDOR, { motivo }));
    }
  }
}
