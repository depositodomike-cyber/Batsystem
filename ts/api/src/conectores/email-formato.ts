// Formato comum dos e-mails, seja qual for o provedor (Gmail, Outlook, IMAP).
// Fica fora do EmailApiService para o serviço IMAP reutilizar sem import
// circular.

/**
 * Um e-mail da caixa de entrada, já normalizado. É exatamente o contrato que
 * a página /<produto>/email consome (ts/demo/src/app/data/emails.ts) — Gmail,
 * Outlook e IMAP são traduzidos para cá, então a UI não sabe de qual provedor
 * veio.
 */
export interface EmailItem {
  id: string;
  remetenteNome: string;
  remetenteEmail: string;
  para: string;
  assunto: string;
  /** ISO 8601. */
  data: string;
  /** Corpo em texto puro. */
  corpo: string;
  anexos?: { nome: string; tamanho: number }[];
  /** Marcadores do provedor (labels do Gmail, categorias do Outlook). */
  marcadores?: string[];
  /** Ainda não lido na caixa do provedor. */
  naoLido?: boolean;
}

/**
 * Uma página da caixa de entrada. `proximaPagina` é opaco para quem chama:
 * pageToken no Gmail, @odata.nextLink no Outlook, UID no IMAP. `null` quando
 * não há e-mails mais antigos.
 */
export interface PaginaEmails {
  emails: EmailItem[];
  proximaPagina: string | null;
}

/** "Camila Ferraz <camila@x.com>" → nome e e-mail separados. */
export function parseRemetente(raw: string): { nome: string; email: string } {
  const valor = (raw ?? '').trim();
  const match = /^(.*?)\s*<([^>]+)>$/.exec(valor);
  if (match) {
    const nome = match[1].replace(/^"|"$/g, '').trim();
    const email = match[2].trim();
    return { nome: nome || email, email };
  }
  return { nome: valor, email: valor };
}

/** HTML → texto legível (o corpo da UI é texto puro com quebras de linha). */
export function htmlParaTexto(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Teto de mensagens por requisição — o Gmail cobra um GET por mensagem. */
export const LIMITE_MAX_EMAILS = 50;
export const LIMITE_PADRAO_EMAILS = 25;

/** Limite pedido, saneado para 1..LIMITE_MAX_EMAILS. */
export function limiteEmails(limite?: number): number {
  return Math.min(
    Math.max(1, Math.trunc(limite ?? LIMITE_PADRAO_EMAILS) || LIMITE_PADRAO_EMAILS),
    LIMITE_MAX_EMAILS,
  );
}
