import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { OauthProviderService } from './oauth-provider.service';
import { getProviderJson } from './provider-fetch';
import { ImapMailService } from './imap-mail.service';
import {
  htmlParaTexto,
  limiteEmails,
  parseRemetente,
  type EmailItem,
  type PaginaEmails,
} from './email-formato';

// Reexportados: briefing, orquestrador e o controller importam daqui.
export type { EmailItem, PaginaEmails } from './email-formato';

/** Requisições simultâneas ao provedor (evita 429 do Gmail). */
const CONCORRENCIA = 8;

/**
 * Prefixo aceito como cursor do Outlook. O cursor é o `@odata.nextLink` que
 * o próprio Graph devolveu; como ele volta pelo navegador, só seguimos links
 * desta mesma rota — o token do usuário nunca vai para outro host.
 */
const OUTLOOK_INBOX = 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages';

/**
 * Labels de sistema do Gmail que não interessam como "marcador" na UI —
 * estado (lido/importante) e caixas já representados de outra forma.
 */
const GMAIL_LABELS_IGNORADAS = new Set([
  'INBOX',
  'UNREAD',
  'STARRED',
  'IMPORTANT',
  'SENT',
  'DRAFT',
  'SPAM',
  'TRASH',
  'CHAT',
]);

const GMAIL_CATEGORIAS: Record<string, string> = {
  CATEGORY_PERSONAL: 'Principal',
  CATEGORY_SOCIAL: 'Social',
  CATEGORY_PROMOTIONS: 'Promoções',
  CATEGORY_UPDATES: 'Atualizações',
  CATEGORY_FORUMS: 'Fóruns',
};

/** Roda `tarefas` em lotes para não estourar o rate limit do provedor. */
async function emLotes<T, R>(
  itens: T[],
  tamanho: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const resultado: R[] = [];
  for (let i = 0; i < itens.length; i += tamanho) {
    resultado.push(...(await Promise.all(itens.slice(i, i + tamanho).map(fn))));
  }
  return resultado;
}

// ---------- tipos crus dos provedores ----------

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

interface GmailMessage {
  id: string;
  snippet?: string;
  internalDate?: string;
  labelIds?: string[];
  payload?: GmailPart;
}

interface GraphMessage {
  id: string;
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  isRead?: boolean;
  hasAttachments?: boolean;
  categories?: string[];
  from?: { emailAddress?: { name?: string; address?: string } };
  toRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  body?: { contentType?: string; content?: string };
}

/** Opções de uma página da caixa de entrada. */
export interface OpcoesCaixa {
  /** Padrão 25, máximo 50. */
  limite?: number;
  /** `proximaPagina` da página anterior; ausente = mais recentes. */
  cursor?: string | null;
  /** Qual conta (e-mail) do conector; ausente = a primeira conectada. */
  conta?: string | null;
}

/**
 * Leitura da caixa de entrada real do usuário: Gmail e Outlook com o token
 * OAuth guardado pelo OauthProviderService (que renova sozinho quando
 * expira); IMAP (inclusive Proton Mail Bridge) pelo ImapMailService.
 *
 * Gmail exige um GET por mensagem (a listagem devolve só ids), então a
 * listagem é feita em lotes; o Graph devolve tudo numa requisição só.
 */
@Injectable()
export class EmailApiService {
  private readonly logger = new Logger(EmailApiService.name);

  constructor(
    private readonly oauth: OauthProviderService,
    private readonly imap: ImapMailService,
  ) {}

  /**
   * Últimos e-mails da caixa de entrada (primeira conta do provedor), do mais
   * recente para o mais antigo. Atalho para briefing e orquestrador, que não
   * paginam.
   */
  async listInbox(
    empresaId: string,
    /** Dono da conexão: a caixa é pessoal. */
    usuarioId: string,
    provedor: string,
    limite?: number,
  ): Promise<EmailItem[]> {
    const pagina = await this.listInboxPagina(empresaId, usuarioId, provedor, { limite });
    return pagina.emails;
  }

  /** Uma página da caixa de entrada; `proximaPagina` leva aos mais antigos. */
  async listInboxPagina(
    empresaId: string,
    usuarioId: string,
    provedor: string,
    opcoes: OpcoesCaixa = {},
  ): Promise<PaginaEmails> {
    const max = limiteEmails(opcoes.limite);
    const cursor = opcoes.cursor?.trim() || null;
    if (provedor === 'imap') {
      return this.imap.listar(empresaId, usuarioId, opcoes.conta ?? null, {
        limite: max,
        cursor,
      });
    }
    const token = await this.oauth.getAccessToken(
      empresaId,
      usuarioId,
      provedor,
      'email',
      opcoes.conta ?? null,
    );
    if (provedor === 'gmail') return this.listGmail(token, max, cursor);
    if (provedor === 'outlook') return this.listOutlook(token, max, cursor);
    // Provedor desconhecido já falha em getAccessToken; guarda de tipo.
    throw new BadRequestException(`Provedor "${provedor}" não lê e-mails.`);
  }

  // ---------- Gmail ----------

  private async listGmail(
    token: string,
    max: number,
    cursor: string | null,
  ): Promise<PaginaEmails> {
    const params = new URLSearchParams({ maxResults: String(max), labelIds: 'INBOX' });
    if (cursor) params.set('pageToken', cursor);
    const lista = await this.getJson<{
      messages?: { id: string }[];
      nextPageToken?: string;
    }>(
      'Gmail',
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
      token,
    );
    const proximaPagina = lista.nextPageToken ?? null;
    const ids = (lista.messages ?? []).map((m) => m.id);
    if (ids.length === 0) return { emails: [], proximaPagina };

    const labels = await this.gmailLabels(token);
    const mensagens = await emLotes(ids, CONCORRENCIA, (id) =>
      this.getJson<GmailMessage>(
        'Gmail',
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
        token,
      ).catch((err) => {
        // Uma mensagem apagada entre a listagem e o GET não pode derrubar
        // a caixa inteira — some da lista e o resto continua.
        this.logger.warn(`Gmail: falha ao ler a mensagem ${id}`);
        this.logger.warn(err);
        return null;
      }),
    );

    const emails = mensagens
      .filter((m): m is GmailMessage => m !== null)
      .map((m) => this.mapGmail(m, labels))
      .sort((a, b) => b.data.localeCompare(a.data));
    return { emails, proximaPagina };
  }

  /** id → nome legível das labels da conta (o Gmail só devolve os ids). */
  private async gmailLabels(token: string): Promise<Map<string, string>> {
    try {
      const data = await this.getJson<{
        labels?: { id: string; name: string }[];
      }>(
        'Gmail',
        'https://gmail.googleapis.com/gmail/v1/users/me/labels',
        token,
      );
      return new Map((data.labels ?? []).map((l) => [l.id, l.name]));
    } catch (err) {
      // Sem os nomes a caixa continua legível — só perde os marcadores.
      this.logger.warn('Gmail: não foi possível ler as labels da conta');
      this.logger.warn(err);
      return new Map();
    }
  }

  private mapGmail(m: GmailMessage, labels: Map<string, string>): EmailItem {
    const headers = new Map(
      (m.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]),
    );
    const { nome, email } = parseRemetente(headers.get('from') ?? '');
    const dataHeader = headers.get('date');
    const data = m.internalDate
      ? new Date(Number(m.internalDate)).toISOString()
      : new Date(dataHeader ?? Date.now()).toISOString();

    const anexos: { nome: string; tamanho: number }[] = [];
    const corpo = this.gmailCorpo(m.payload, anexos);

    return {
      id: m.id,
      remetenteNome: nome || email || '(sem remetente)',
      remetenteEmail: email,
      para: headers.get('to') ?? '',
      assunto: headers.get('subject') ?? '(sem assunto)',
      data,
      corpo: corpo || (m.snippet ?? ''),
      ...(anexos.length ? { anexos } : {}),
      marcadores: (m.labelIds ?? [])
        .filter((id) => !GMAIL_LABELS_IGNORADAS.has(id))
        .map((id) => GMAIL_CATEGORIAS[id] ?? labels.get(id) ?? null)
        .filter((n): n is string => !!n),
      naoLido: (m.labelIds ?? []).includes('UNREAD'),
    };
  }

  /**
   * Percorre o MIME em profundidade coletando anexos e o melhor corpo:
   * text/plain quando existe, senão o text/html convertido.
   */
  private gmailCorpo(
    part: GmailPart | undefined,
    anexos: { nome: string; tamanho: number }[],
  ): string {
    if (!part) return '';
    let texto = '';
    let html = '';

    const visitar = (p: GmailPart) => {
      if (p.filename) {
        anexos.push({ nome: p.filename, tamanho: p.body?.size ?? 0 });
        return; // anexo não entra no corpo, mesmo sendo text/*
      }
      const conteudo = p.body?.data
        ? Buffer.from(p.body.data, 'base64url').toString('utf8')
        : '';
      if (p.mimeType === 'text/plain' && !texto) texto = conteudo;
      else if (p.mimeType === 'text/html' && !html) html = conteudo;
      for (const filho of p.parts ?? []) visitar(filho);
    };
    visitar(part);

    return (texto || htmlParaTexto(html)).trim();
  }

  // ---------- Outlook (Microsoft Graph) ----------

  private async listOutlook(
    token: string,
    max: number,
    cursor: string | null,
  ): Promise<PaginaEmails> {
    if (cursor && !cursor.startsWith(`${OUTLOOK_INBOX}?`)) {
      throw new BadRequestException('Página inválida da caixa do Outlook.');
    }
    const url =
      cursor ??
      `${OUTLOOK_INBOX}?$top=${max}&$orderby=receivedDateTime desc` +
        '&$select=id,subject,from,toRecipients,receivedDateTime,bodyPreview,body,hasAttachments,categories,isRead';
    const data = await this.getJson<{
      value?: GraphMessage[];
      '@odata.nextLink'?: string;
    }>('Outlook', url, token);
    const mensagens = data.value ?? [];
    const proximo = data['@odata.nextLink'];
    // O Graph devolve o link absoluto; qualquer coisa fora da rota da caixa
    // é descartada (não viraria cursor aceito de qualquer forma).
    const proximaPagina =
      proximo && proximo.startsWith(`${OUTLOOK_INBOX}?`) ? proximo : null;

    // Só quem tem anexo paga a requisição extra (o Graph não traz na lista).
    const anexosPorId = new Map<string, { nome: string; tamanho: number }[]>();
    const comAnexo = mensagens.filter((m) => m.hasAttachments).map((m) => m.id);
    await emLotes(comAnexo, CONCORRENCIA, async (id) => {
      try {
        const res = await this.getJson<{
          value?: { name?: string; size?: number }[];
        }>(
          'Outlook',
          `https://graph.microsoft.com/v1.0/me/messages/${id}/attachments?$select=name,size`,
          token,
        );
        anexosPorId.set(
          id,
          (res.value ?? []).map((a) => ({
            nome: a.name ?? 'anexo',
            tamanho: a.size ?? 0,
          })),
        );
      } catch (err) {
        this.logger.warn(`Outlook: falha ao listar anexos de ${id}`);
        this.logger.warn(err);
      }
    });

    return {
      emails: mensagens.map((m) => this.mapOutlook(m, anexosPorId.get(m.id))),
      proximaPagina,
    };
  }

  private mapOutlook(
    m: GraphMessage,
    anexos: { nome: string; tamanho: number }[] | undefined,
  ): EmailItem {
    const de = m.from?.emailAddress ?? {};
    const bruto = m.body?.content ?? '';
    const corpo =
      m.body?.contentType?.toLowerCase() === 'html'
        ? htmlParaTexto(bruto)
        : bruto.trim();

    return {
      id: m.id,
      remetenteNome: de.name || de.address || '(sem remetente)',
      remetenteEmail: de.address ?? '',
      para: (m.toRecipients ?? [])
        .map((t) => t.emailAddress?.address ?? '')
        .filter(Boolean)
        .join(', '),
      assunto: m.subject || '(sem assunto)',
      data: new Date(m.receivedDateTime ?? Date.now()).toISOString(),
      corpo: corpo || (m.bodyPreview ?? ''),
      ...(anexos?.length ? { anexos } : {}),
      marcadores: m.categories ?? [],
      naoLido: m.isRead === false,
    };
  }

  // ---------- infra ----------

  /** GET autenticado na API do provedor (erros já traduzidos para a UI). */
  private getJson<T>(label: string, url: string, token: string): Promise<T> {
    return getProviderJson<T>(
      { logger: this.logger, label, recurso: 'à caixa de entrada' },
      url,
      token,
    );
  }
}
