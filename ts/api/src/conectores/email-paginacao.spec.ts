// Paginação da caixa de entrada: Gmail (pageToken/nextPageToken) e Outlook
// (@odata.nextLink), com as APIs dos provedores mockadas via fetch.
import { EmailApiService } from './email-api.service';

const OUTLOOK = 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages';

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function gmailMsg(id: string, quando: number) {
  return {
    id,
    internalDate: String(quando),
    labelIds: ['INBOX', 'UNREAD'],
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: 'Ana <ana@x.com>' },
        { name: 'To', value: 'eu@x.com' },
        { name: 'Subject', value: `Assunto ${id}` },
      ],
      body: { data: Buffer.from(`corpo ${id}`).toString('base64url') },
    },
  };
}

describe('EmailApiService — paginação', () => {
  const fetchOriginal = global.fetch;
  let chamadas: string[];
  let oauth: { getAccessToken: jest.Mock };
  let imap: { listar: jest.Mock };
  let svc: EmailApiService;

  beforeEach(() => {
    chamadas = [];
    oauth = { getAccessToken: jest.fn().mockResolvedValue('tok') };
    imap = { listar: jest.fn().mockResolvedValue({ emails: [], proximaPagina: null }) };
    svc = new EmailApiService(oauth as never, imap as never);
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
  });

  function mockFetch(responder: (url: string) => Response) {
    global.fetch = jest.fn(async (url: string | URL) => {
      chamadas.push(String(url));
      return responder(String(url));
    }) as typeof fetch;
  }

  it('Gmail: primeira página devolve o nextPageToken como proximaPagina', async () => {
    mockFetch((url) => {
      if (url.includes('/messages?')) {
        return json({ messages: [{ id: 'm1' }, { id: 'm2' }], nextPageToken: 'PAG2' });
      }
      if (url.includes('/labels')) return json({ labels: [] });
      if (url.includes('/messages/m1')) return json(gmailMsg('m1', 2000));
      return json(gmailMsg('m2', 1000));
    });
    const pagina = await svc.listInboxPagina('e1', 'u1', 'gmail', { limite: 2 });
    expect(pagina.proximaPagina).toBe('PAG2');
    expect(pagina.emails.map((e) => e.id)).toEqual(['m1', 'm2']);
    expect(pagina.emails[0]).toMatchObject({ remetenteEmail: 'ana@x.com', corpo: 'corpo m1', naoLido: true });
    const lista = new URL(chamadas[0]);
    expect(lista.searchParams.get('maxResults')).toBe('2');
    expect(lista.searchParams.get('pageToken')).toBeNull();
  });

  it('Gmail: o cursor vira pageToken e a última página encerra a paginação', async () => {
    mockFetch((url) => {
      if (url.includes('/messages?')) return json({ messages: [{ id: 'm3' }] });
      if (url.includes('/labels')) return json({ labels: [] });
      return json(gmailMsg('m3', 500));
    });
    const pagina = await svc.listInboxPagina('e1', 'u1', 'gmail', { cursor: 'PAG2', conta: 'b@x.com' });
    expect(new URL(chamadas[0]).searchParams.get('pageToken')).toBe('PAG2');
    expect(pagina.proximaPagina).toBeNull();
    expect(oauth.getAccessToken).toHaveBeenCalledWith('e1', 'u1', 'gmail', 'email', 'b@x.com');
  });

  it('Outlook: segue o @odata.nextLink como cursor', async () => {
    const proximo = `${OUTLOOK}?$top=25&$skip=25`;
    mockFetch(() =>
      json({
        value: [
          {
            id: 'o1',
            subject: 'Oi',
            receivedDateTime: '2026-11-01T10:00:00Z',
            from: { emailAddress: { name: 'Bia', address: 'bia@x.com' } },
            body: { contentType: 'html', content: '<p>Olá</p>' },
            isRead: false,
          },
        ],
        '@odata.nextLink': proximo,
      }),
    );
    const p1 = await svc.listInboxPagina('e1', 'u1', 'outlook', {});
    expect(p1.proximaPagina).toBe(proximo);
    expect(p1.emails[0]).toMatchObject({ id: 'o1', corpo: 'Olá', naoLido: true });
    expect(chamadas[0].startsWith(`${OUTLOOK}?$top=25`)).toBe(true);

    chamadas = [];
    mockFetch(() => json({ value: [] }));
    const p2 = await svc.listInboxPagina('e1', 'u1', 'outlook', { cursor: proximo });
    expect(chamadas[0]).toBe(proximo);
    expect(p2.proximaPagina).toBeNull();
  });

  it('Outlook: cursor fora da rota da caixa é recusado (o token não sai do Graph)', async () => {
    mockFetch(() => json({ value: [] }));
    await expect(
      svc.listInboxPagina('e1', 'u1', 'outlook', { cursor: 'https://evil.example/?x=1' }),
    ).rejects.toThrow(/Página inválida/);
    expect(chamadas).toHaveLength(0);
  });

  it('listInbox (briefing/orquestrador) segue devolvendo só a lista', async () => {
    mockFetch((url) => {
      if (url.includes('/messages?')) return json({ messages: [{ id: 'm1' }], nextPageToken: 'X' });
      if (url.includes('/labels')) return json({ labels: [] });
      return json(gmailMsg('m1', 1));
    });
    const emails = await svc.listInbox('e1', 'u1', 'gmail', 30);
    expect(Array.isArray(emails)).toBe(true);
    expect(emails).toHaveLength(1);
  });

  it('IMAP é delegado ao ImapMailService com conta e cursor', async () => {
    await svc.listInboxPagina('e1', 'u1', 'imap', { conta: 'eu@proton.me', cursor: '40', limite: 10 });
    expect(imap.listar).toHaveBeenCalledWith('e1', 'u1', 'eu@proton.me', { limite: 10, cursor: '40' });
    expect(oauth.getAccessToken).not.toHaveBeenCalled();
  });
});
