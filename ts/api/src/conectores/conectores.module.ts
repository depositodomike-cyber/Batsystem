import { Module } from '@nestjs/common';
import { AcoesConectoresService } from './acoes-conectores.service';
import { ConectoresController } from './conectores.controller';
import { ConectoresService } from './conectores.service';
import { SlackController } from './slack.controller';
import { SlackOauthService } from './slack-oauth.service';
import { SlackApiService } from './slack-api.service';
import { EmailController } from './email.controller';
import { EmailApiService } from './email-api.service';
import { AgendaController } from './agenda.controller';
import { AgendaApiService } from './agenda-api.service';
import { DriveController } from './drive.controller';
import { DriveApiService } from './drive-api.service';
import { SpotifyController } from './spotify.controller';
import { SpotifyApiService } from './spotify-api.service';
import { OauthProviderService } from './oauth-provider.service';
import { OauthStateService } from './oauth-state.service';
import { ImapMailService } from './imap-mail.service';
import { CryptoService } from '@/ai/crypto';
import { AcessoModule } from '@/acesso/acesso.module';
import { AcessoConectores } from './acesso-conectores';

@Module({
  imports: [AcessoModule],
  controllers: [
    ConectoresController,
    SlackController,
    EmailController,
    AgendaController,
    DriveController,
    SpotifyController,
  ],
  providers: [
    AcoesConectoresService,
    ConectoresService,
    SlackOauthService,
    SlackApiService,
    OauthProviderService,
    EmailApiService,
    ImapMailService,
    AgendaApiService,
    DriveApiService,
    SpotifyApiService,
    OauthStateService,
    CryptoService,
    AcessoConectores,
  ],
  exports: [
    AcoesConectoresService,
    ConectoresService,
    SlackApiService,
    OauthProviderService,
    EmailApiService,
    ImapMailService,
    AgendaApiService,
    DriveApiService,
    SpotifyApiService,
  ],
})
export class ConectoresModule {}
