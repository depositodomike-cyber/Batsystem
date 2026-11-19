import {
  Controller,
  Get,
  HttpException,
  Logger,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { OauthProviderService } from './oauth-provider.service';
import { EmailApiService, type EmailItem } from './email-api.service';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { AcessoConectores } from './acesso-conectores';
import { enviarRetornoOauth, oauthRetorno, origemOauth } from './oauth-retorno';

/**
 * Fluxo OAuth dos conectores de e-mail (`gmail`, `outlook`).
 *
 * `GET /conectores/email/:provedor/autorizar` (JWT) → o front redireciona o
 * usuário para a `url` retornada (tela de consentimento do provedor).
 * `GET /conectores/email/:provedor/callback` (público — quem chama é o
 * navegador vindo do provedor) → troca o code pelos tokens e devolve o
 * usuário à página de Conectores.
 * `GET /conectores/email/:provedor/conta` (JWT) → confirma a conexão contra
 * a API do provedor (renovando o token se preciso) e devolve a conta.
 * `GET /conectores/email/:provedor/mensagens` (JWT) → caixa de entrada real
 * do tenant, normalizada (é o que a página de E-mail lista).
 */
@Controller('conectores/email/:provedor')
export class EmailController {
  private readonly logger = new Logger(EmailController.name);

  constructor(
    private readonly emailOauth: OauthProviderService,
    private readonly emailApi: EmailApiService,
    private readonly acesso: AcessoConectores,
  ) {}

  @Get('autorizar')
  @UseGuards(JwtAuthGuard)
  async authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Query('origem') origem?: string,
    /** "1" = adicionar OUTRA conta: força o seletor de contas do provedor. */
    @Query('adicionar') adicionar?: string,
  ): Promise<{ url: string }> {
    await this.acesso.exigirPodeAlterar(user, provedor);
    return {
      url: this.emailOauth.buildAuthorizeUrl(
        user.empresaId,
        user.id,
        provedor,
        'email',
        origemOauth(origem),
        { adicionarConta: adicionar === '1' || adicionar === 'true' },
      ),
    };
  }

  @Get('conta')
  @UseGuards(JwtAuthGuard)
  async account(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Query('conta') conta?: string,
  ): Promise<{ conta: string }> {
    return {
      conta: await this.emailOauth.checkAccount(
        user.empresaId,
        user.id,
        provedor,
        'email',
        conta || null,
      ),
    };
  }

  /**
   * Uma página da caixa de entrada (padrão: 25 mensagens, máx. 50).
   * `conta`: qual conta do provedor (ausente = a primeira); `cursor`: o
   * `proximaPagina` da página anterior, para ver e-mails mais antigos.
   */
  @Get('mensagens')
  @UseGuards(JwtAuthGuard)
  async messages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('provedor') provedor: string,
    @Query('limite') limite?: string,
    @Query('cursor') cursor?: string,
    @Query('conta') conta?: string,
  ): Promise<{ conta: string | null; emails: EmailItem[]; proximaPagina: string | null }> {
    const pagina = await this.emailApi.listInboxPagina(user.empresaId, user.id, provedor, {
      limite: Number(limite) || undefined,
      cursor: cursor || null,
      conta: conta || null,
    });
    return {
      conta:
        provedor === 'imap'
          ? conta || null
          : await this.contaSilenciosa(user.empresaId, user.id, provedor, conta || null),
      emails: pagina.emails,
      proximaPagina: pagina.proximaPagina,
    };
  }

  /** Conta autorizada só para rotular a caixa — nunca derruba a listagem. */
  private async contaSilenciosa(
    empresaId: string,
    usuarioId: string,
    provedor: string,
    conta: string | null,
  ): Promise<string | null> {
    try {
      return await this.emailOauth.checkAccount(empresaId, usuarioId, provedor, 'email', conta);
    } catch {
      return conta;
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
    const front = this.emailOauth.frontRetorno(state);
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
      const conta = await this.emailOauth.handleCallback(code, state, 'email');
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
