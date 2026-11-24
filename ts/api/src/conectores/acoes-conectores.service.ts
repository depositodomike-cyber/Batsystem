import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { OauthProviderService } from './oauth-provider.service';
import { capacidadesAgenda, segmentoId, type CapacidadeAgenda, type CapacidadesAgenda } from './agenda-capacidades';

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
  /** Agenda de destino (padrão: a principal). */
  calendarioId?: string;
  /** Cria uma sala do Google Meet. */
  comMeet?: boolean;
  /** Na edição: avisa os convidados atuais da mudança. */
  avisarConvidados?: boolean;
}

export interface NovaAgenda {
  nome: string;
  descricao?: string;
  /** Fuso IANA (ex.: America/Sao_Paulo). */
  fuso?: string;
  /** #rrggbb — só com o escopo da lista de agendas. */
  cor?: string;
}

const GCAL = 'https://www.googleapis.com/calendar/v3';

function urlEvento(calendarioId: string, eventoId: string): string {
  return `${GCAL}/calendars/${segmentoId(calendarioId || 'primary')}/events/${segmentoId(eventoId)}`;
}

/** Campos do evento no formato do Google (só os informados). */
export function corpoEvento(e: Partial<NovoEvento>, edicao = false): Record<string, unknown> {
  // Na edição, trocar entre dia inteiro e horário exige zerar o outro campo.
  const quando = (v: string) =>
    e.diaInteiro
      ? { date: v.slice(0, 10), ...(edicao ? { dateTime: null } : {}) }
      : { dateTime: v, ...(edicao ? { date: null } : {}) };
  return {
    ...(e.titulo !== undefined ? { summary: e.titulo } : {}),
    ...(e.descricao !== undefined ? { description: e.descricao } : {}),
    ...(e.local !== undefined ? { location: e.local } : {}),
    ...(e.inicio ? { start: quando(e.inicio) } : {}),
    ...(e.fim ? { end: quando(e.fim) } : {}),
    ...(e.participantes ? { attendees: e.participantes.map((email) => ({ email })) } : {}),
    ...(e.comMeet
      ? {
          conferenceData: {
            createRequest: {
              requestId: `oracle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
        }
      : {}),
  };
}

/** Frase única para conexões antigas, autorizadas antes do escopo de escrita. */
const RECONECTAR =
  'reconecte a conta em Conectores e aceite a nova permissão de envio/criação';

@Injectable()
export class AcoesConectoresService {
  private readonly logger = new Logger(AcoesConectoresService.name);

  constructor(
    private readonly oauth: OauthProviderService,
    private readonly prisma: PrismaService,
  ) {}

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
  ): Promise<{ id: string | null; link: string | null }> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'eventos');
    const participantes = evento.participantes ?? [];
    // Com convidados, o Google manda os convites — o resumo da aprovação avisa.
    const envio = participantes.length ? 'all' : 'none';
    const cal = segmentoId(evento.calendarioId || 'primary');
    const criado = await this.chamar<{ id?: string; htmlLink?: string }>(
      'Google Agenda',
      `${GCAL}/calendars/${cal}/events?sendUpdates=${envio}${evento.comMeet ? '&conferenceDataVersion=1' : ''}`,
      token,
      corpoEvento(evento),
    );
    return { id: criado?.id ?? null, link: criado?.htmlLink ?? null };
  }

  /**
   * Altera só os campos informados. Com `etagEsperado`, o Google recusa (412)
   * se o evento mudou desde que a pessoa o viu — nada é sobrescrito às cegas.
   */
  async editarEvento(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    eventoId: string,
    campos: Partial<NovoEvento>,
    etagEsperado?: string,
  ): Promise<{ link: string | null }> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'eventos');
    const avisar = campos.participantes?.length || campos.avisarConvidados ? 'all' : 'none';
    const editado = await this.requisitar<{ htmlLink?: string }>(
      'Google Agenda',
      `${urlEvento(calendarioId, eventoId)}?sendUpdates=${avisar}${campos.comMeet ? '&conferenceDataVersion=1' : ''}`,
      token,
      'PATCH',
      corpoEvento(campos, true),
      etagEsperado,
    );
    return { link: editado?.htmlLink ?? null };
  }

  async excluirEvento(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    eventoId: string,
    opcoes: { etagEsperado?: string; avisarConvidados?: boolean } = {},
  ): Promise<void> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'eventos');
    await this.requisitar(
      'Google Agenda',
      `${urlEvento(calendarioId, eventoId)}?sendUpdates=${opcoes.avisarConvidados ? 'all' : 'none'}`,
      token,
      'DELETE',
      undefined,
      opcoes.etagEsperado,
    );
  }

  /** Resposta ao convite: muda SÓ a linha da própria pessoa entre os convidados. */
  async responderConvite(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    eventoId: string,
    resposta: 'accepted' | 'declined' | 'tentative',
  ): Promise<void> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'eventos');
    const evento = await this.ler<{
      etag?: string;
      attendees?: { email?: string; self?: boolean; responseStatus?: string }[];
    }>('Google Agenda', urlEvento(calendarioId, eventoId), token);
    const convidados = evento.attendees ?? [];
    if (!convidados.some((a) => a.self)) {
      throw new BadRequestException('Você não é convidado deste evento.');
    }
    await this.requisitar(
      'Google Agenda',
      `${urlEvento(calendarioId, eventoId)}?sendUpdates=all`,
      token,
      'PATCH',
      { attendees: convidados.map((a) => (a.self ? { ...a, responseStatus: resposta } : a)) },
      // Lido agora: se o organizador mexer na lista entre a leitura e a
      // escrita, não sobrescrevemos a mudança dele.
      evento.etag,
    );
  }

  /** Nova agenda (calendário secundário). Fica registrada como criada pelo Oracle. */
  async criarAgenda(
    empresaId: string,
    usuarioId: string,
    agenda: NovaAgenda,
  ): Promise<{ id: string }> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'criarAgendas');
    const criada = await this.chamar<{ id: string }>('Google Agenda', `${GCAL}/calendars`, token, {
      summary: agenda.nome,
      ...(agenda.descricao ? { description: agenda.descricao } : {}),
      ...(agenda.fuso ? { timeZone: agenda.fuso } : {}),
    });
    await this.prisma.agendaCriada.upsert({
      where: { empresaId_usuarioId_calendarioId: { empresaId, usuarioId, calendarioId: criada.id } },
      create: { empresaId, usuarioId, calendarioId: criada.id },
      update: {},
    });
    if (agenda.cor && (await this.capacidades(empresaId, usuarioId)).lista) {
      await this.ajustarNaLista(empresaId, usuarioId, criada.id, { cor: agenda.cor }).catch((err) =>
        this.logger.warn(`Cor da agenda nova não aplicada: ${String(err)}`),
      );
    }
    return { id: criada.id };
  }

  async editarAgenda(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    agenda: Partial<NovaAgenda>,
  ): Promise<void> {
    const mudaAgenda = agenda.nome !== undefined || agenda.descricao !== undefined || !!agenda.fuso;
    if (mudaAgenda) {
      const token = await this.tokenAgenda(empresaId, usuarioId, 'criarAgendas');
      await this.exigirCriadaPeloOracle(empresaId, usuarioId, calendarioId);
      await this.requisitar(
        'Google Agenda',
        `${GCAL}/calendars/${segmentoId(calendarioId)}`,
        token,
        'PATCH',
        {
          ...(agenda.nome !== undefined ? { summary: agenda.nome } : {}),
          ...(agenda.descricao !== undefined ? { description: agenda.descricao } : {}),
          ...(agenda.fuso ? { timeZone: agenda.fuso } : {}),
        },
      );
    }
    // A cor é da LISTA da pessoa: vale para qualquer agenda (escopo próprio).
    if (agenda.cor) await this.ajustarNaLista(empresaId, usuarioId, calendarioId, { cor: agenda.cor });
  }

  async excluirAgenda(empresaId: string, usuarioId: string, calendarioId: string): Promise<void> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'criarAgendas');
    await this.exigirCriadaPeloOracle(empresaId, usuarioId, calendarioId);
    await this.requisitar('Google Agenda', `${GCAL}/calendars/${segmentoId(calendarioId)}`, token, 'DELETE');
    await this.prisma.agendaCriada.deleteMany({ where: { empresaId, usuarioId, calendarioId } });
  }

  /** Cor e visibilidade da agenda na lista da pessoa (não muda a agenda em si). */
  async ajustarNaLista(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    ajuste: { cor?: string; oculta?: boolean },
  ): Promise<void> {
    const token = await this.tokenAgenda(empresaId, usuarioId, 'lista');
    await this.requisitar(
      'Google Agenda',
      `${GCAL}/users/me/calendarList/${segmentoId(calendarioId)}${ajuste.cor ? '?colorRgbFormat=true' : ''}`,
      token,
      'PATCH',
      {
        ...(ajuste.cor ? { backgroundColor: ajuste.cor, foregroundColor: '#ffffff' } : {}),
        ...(ajuste.oculta !== undefined ? { hidden: ajuste.oculta } : {}),
      },
    );
  }

  /** O que a conexão desta pessoa permite (escopos concedidos). */
  async capacidades(empresaId: string, usuarioId: string): Promise<CapacidadesAgenda> {
    return capacidadesAgenda(
      await this.oauth.escoposConcedidos(empresaId, usuarioId, 'google-calendar', 'agenda'),
    );
  }

  /** Token da agenda, só se a conexão tiver o escopo da ação. */
  private async tokenAgenda(empresaId: string, usuarioId: string, precisa: CapacidadeAgenda): Promise<string> {
    const token = await this.oauth.getAccessToken(empresaId, usuarioId, 'google-calendar', 'agenda');
    if (!(await this.capacidades(empresaId, usuarioId))[precisa]) {
      throw new ForbiddenException(`A conexão do Google Agenda não tem permissão para isso: ${RECONECTAR}.`);
    }
    return token;
  }

  private async exigirCriadaPeloOracle(empresaId: string, usuarioId: string, calendarioId: string): Promise<void> {
    const criada = await this.prisma.agendaCriada.findUnique({
      where: { empresaId_usuarioId_calendarioId: { empresaId, usuarioId, calendarioId } },
    });
    if (!criada) {
      throw new ForbiddenException('Esta agenda não foi criada pelo Oracle; altere-a no Google Agenda.');
    }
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
    metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    corpo?: unknown,
    /** Só aplica se a versão (etag) ainda for esta. */
    seVersao?: string,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: metodo,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(seVersao ? { 'If-Match': seVersao } : {}),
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
      if (res.status === 404 || res.status === 410) throw new BadRequestException(`O ${label} não encontrou o item pedido.`);
      if (res.status === 412) {
        throw new ConflictException(`O item mudou no ${label} desde que você o viu; nada foi alterado. Atualize e tente de novo.`);
      }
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
