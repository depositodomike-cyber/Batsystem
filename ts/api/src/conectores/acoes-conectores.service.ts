import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OauthProviderService } from './oauth-provider.service';

/**
 * ESCRITAS nas contas pessoais conectadas: enviar/responder e-mail (Gmail,
 * Outlook) e criar evento (Google Agenda). Só o orquestrador chama isto, e
 * sempre depois da aprovação humana dos parâmetros exatos (ver
 * orquestrador/ferramentas/acoes.ts e PoliticaExecucaoService).
 *
 * Cada chamada usa a conexão de QUEM pede: o token vem de
 * `getAccessToken(empresaId, usuarioId, …)`.
 */

export type ProvedorEmail = 'gmail' | 'outlook';

export interface NovoEmail {
  para: string[];
  cc?: string[];
  assunto: string;
  corpo: string;
}

export interface OriginalEmail {
  /** Remetente (From). */
  de: string;
  /** Para onde a resposta vai: Reply-To, quando existe, senão From. */
  responderPara: string;
  assunto: string;
  threadId?: string;
  messageId?: string;
  references?: string;
}

export interface NovoEvento {
  titulo: string;
  /** ISO 8601 com fuso (ou AAAA-MM-DD quando dia inteiro). */
  inicio: string;
  fim: string;
  diaInteiro?: boolean;
  descricao?: string;
  local?: string;
  participantes?: string[];
}

/** Frase única para conexões antigas, autorizadas antes do escopo de escrita. */
const RECONECTAR =
  'reconecte a conta em Conectores e aceite a nova permissão de envio/criação';

@Injectable()
export class AcoesConectoresService {
  private readonly logger = new Logger(AcoesConectoresService.name);

  constructor(private readonly oauth: OauthProviderService) {}

  // ---------------------------------------------------------------- e-mail

  async enviarEmail(
    empresaId: string,
    usuarioId: string,
    provedor: ProvedorEmail,
    email: NovoEmail,
  ): Promise<void> {
    const token = await this.oauth.getAccessToken(empresaId, usuarioId, provedor, 'email');
    if (provedor === 'gmail') {
      await this.chamar('Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', token, {
        raw: montarMime({ ...email }),
      });
      return;
    }
    await this.chamar('Outlook', 'https://graph.microsoft.com/v1.0/me/sendMail', token, {
      message: {
        subject: email.assunto,
        body: { contentType: 'Text', content: email.corpo },
        toRecipients: email.para.map(destinatarioGraph),
        ccRecipients: (email.cc ?? []).map(destinatarioGraph),
      },
      saveToSentItems: true,
    });
  }

  /**
   * O e-mail que vai ser respondido: quem o enviou, para onde a resposta VAI
   * (Reply-To, quando existe, senão From) e o assunto. Lido ANTES da aprovação
   * para o dono ver o destino real (GH-03) e de novo na execução.
   */
  async lerOriginal(
    empresaId: string,
    usuarioId: string,
    provedor: ProvedorEmail,
    mensagemId: string,
  ): Promise<OriginalEmail> {
    const token = await this.oauth.getAccessToken(empresaId, usuarioId, provedor, 'email');
    const id = encodeURIComponent(mensagemId);
    if (provedor === 'gmail') {
      const original = await this.ler<{
        threadId?: string;
        payload?: { headers?: { name: string; value: string }[] };
      }>(
        'Gmail',
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata` +
          '&metadataHeaders=Message-ID&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Reply-To&metadataHeaders=References',
        token,
      );
      const h = (nome: string) =>
        cabecalho(original.payload?.headers?.find((x) => x.name.toLowerCase() === nome.toLowerCase())?.value ?? '');
      const de = h('From');
      const responderPara = h('Reply-To') || de;
      if (!responderPara) throw new BadRequestException('Não achei o remetente do e-mail original.');
      return {
        de,
        responderPara,
        assunto: h('Subject'),
        threadId: original.threadId,
        messageId: h('Message-ID') || undefined,
        references: h('References') || undefined,
      };
    }
    const original = await this.ler<{
      subject?: string;
      from?: { emailAddress?: { address?: string; name?: string } };
      replyTo?: { emailAddress?: { address?: string } }[];
    }>('Outlook', `https://graph.microsoft.com/v1.0/me/messages/${id}?$select=subject,from,replyTo`, token);
    const de = original.from?.emailAddress?.address ?? '';
    // O /reply do Graph respeita o replyTo: é para lá que a resposta vai.
    const replyTo = (original.replyTo ?? []).map((r) => r.emailAddress?.address).filter(Boolean).join(', ');
    const responderPara = replyTo || de;
    if (!responderPara) throw new BadRequestException('Não achei o remetente do e-mail original.');
    return { de: cabecalho(de), responderPara: cabecalho(responderPara), assunto: cabecalho(original.subject ?? '') };
  }

  /**
   * Responde a um e-mail da caixa (mesma conversa). `destinoAprovado` é o
   * destino que o dono viu na aprovação: se o e-mail original mudou desde
   * então, nada é enviado.
   */
  async responderEmail(
    empresaId: string,
    usuarioId: string,
    provedor: ProvedorEmail,
    mensagemId: string,
    corpo: string,
    destinoAprovado: string,
  ): Promise<{ para: string; assunto: string }> {
    const original = await this.lerOriginal(empresaId, usuarioId, provedor, mensagemId);
    if (original.responderPara !== destinoAprovado) {
      throw new BadRequestException('O destinatário da resposta mudou desde a aprovação; nada foi enviado.');
    }
    const token = await this.oauth.getAccessToken(empresaId, usuarioId, provedor, 'email');
    const assunto = /^re:/i.test(original.assunto) ? original.assunto : `Re: ${original.assunto}`;
    if (provedor === 'gmail') {
      await this.chamar('Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', token, {
        raw: montarMime({
          para: [original.responderPara],
          assunto,
          corpo,
          ...(original.messageId
            ? {
                inReplyTo: original.messageId,
                references: `${original.references ?? ''} ${original.messageId}`.trim(),
              }
            : {}),
        }),
        ...(original.threadId ? { threadId: original.threadId } : {}),
      });
      return { para: original.responderPara, assunto };
    }
    await this.chamar(
      'Outlook',
      `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(mensagemId)}/reply`,
      token,
      { comment: corpo },
    );
    return { para: original.responderPara, assunto };
  }

  // ---------------------------------------------------------------- agenda

  async criarEvento(
    empresaId: string,
    usuarioId: string,
    evento: NovoEvento,
  ): Promise<{ link: string | null }> {
    const token = await this.oauth.getAccessToken(empresaId, usuarioId, 'google-calendar', 'agenda');
    const participantes = evento.participantes ?? [];
    // Com convidados, o Google manda os convites — o resumo da aprovação avisa.
    const envio = participantes.length ? 'all' : 'none';
    const quando = (v: string) => (evento.diaInteiro ? { date: v.slice(0, 10) } : { dateTime: v });
    const criado = await this.chamar<{ htmlLink?: string }>(
      'Google Agenda',
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=${envio}`,
      token,
      {
        summary: evento.titulo,
        ...(evento.descricao ? { description: evento.descricao } : {}),
        ...(evento.local ? { location: evento.local } : {}),
        start: quando(evento.inicio),
        end: quando(evento.fim),
        ...(participantes.length ? { attendees: participantes.map((email) => ({ email })) } : {}),
      },
    );
    return { link: criado?.htmlLink ?? null };
  }

  // ---------------------------------------------------------------- HTTP

  private async ler<T>(label: string, url: string, token: string): Promise<T> {
    return this.requisitar<T>(label, url, token, 'GET');
  }

  private async chamar<T = unknown>(label: string, url: string, token: string, corpo: unknown): Promise<T> {
    return this.requisitar<T>(label, url, token, 'POST', corpo);
  }

  private async requisitar<T>(
    label: string,
    url: string,
    token: string,
    metodo: 'GET' | 'POST',
    corpo?: unknown,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
      });
    } catch (err) {
      this.logger.error(err);
      throw new ServiceUnavailableException(`Falha ao falar com o ${label}. Tente novamente.`);
    }
    if (!res.ok) {
      const detalhe = await res.text().catch(() => '');
      // O corpo de erro pode citar dados da conta: fica só no log.
      this.logger.warn(`${label} ${res.status} em ${url.split('?')[0]}: ${detalhe.slice(0, 300)}`);
      if (res.status === 401 || res.status === 403) {
        throw new BadRequestException(`O ${label} recusou a ação: ${RECONECTAR}.`);
      }
      if (res.status === 404) throw new BadRequestException(`O ${label} não encontrou o item pedido.`);
      if (res.status === 400) throw new BadRequestException(`O ${label} recusou os dados enviados.`);
      throw new ServiceUnavailableException(`O ${label} falhou (${res.status}). Tente novamente.`);
    }
    // sendMail e reply do Graph devolvem 202 sem corpo.
    const texto = await res.text().catch(() => '');
    return (texto ? JSON.parse(texto) : undefined) as T;
  }
}

function destinatarioGraph(endereco: string) {
  return { emailAddress: { address: endereco } };
}

/** Cabeçalho seguro: sem quebra de linha (evita injeção de cabeçalhos). */
function cabecalho(v: string): string {
  return v.replace(/[\r\n]+/g, ' ').trim();
}

/** Assunto com acentos em RFC 2047 (UTF-8, base64). */
function assuntoMime(assunto: string): string {
  const limpo = cabecalho(assunto);
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(limpo) ? limpo : `=?UTF-8?B?${Buffer.from(limpo, 'utf8').toString('base64')}?=`;
}

/** Mensagem RFC 822 em texto puro, codificada em base64url (formato do Gmail). */
export function montarMime(m: {
  para: string[];
  cc?: string[];
  assunto: string;
  corpo: string;
  inReplyTo?: string;
  references?: string;
}): string {
  const linhas = [
    `To: ${cabecalho(m.para.join(', '))}`,
    ...(m.cc?.length ? [`Cc: ${cabecalho(m.cc.join(', '))}`] : []),
    `Subject: ${assuntoMime(m.assunto)}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${cabecalho(m.inReplyTo)}`] : []),
    ...(m.references ? [`References: ${cabecalho(m.references)}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(m.corpo, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n'),
  ];
  return Buffer.from(linhas.join('\r\n'), 'utf8').toString('base64url');
}
