// Caixa IMAP/SMTP (Proton Mail Bridge e afins) com o servidor mockado:
// imapflow e nodemailer são substituídos por uma caixa em memória.
import { BadRequestException } from '@nestjs/common';
import { ImapMailService, configDeCampos, ehLoopback, PRESET_PROTON_BRIDGE } from './imap-mail.service';

// ---------- servidor IMAP falso ----------

interface MsgFalsa {
  uid: number;
  lida: boolean;
  raw: string;
}

const servidor = {
  mensagens: [] as MsgFalsa[],
  senhaValida: 'bridge-pass',
  recusarConexao: false,
  opcoesRecebidas: [] as Record<string, unknown>[],
  buscas: [] as unknown[],
  logouts: 0,
  enviados: [] as Record<string, unknown>[],
  smtpOpcoes: [] as Record<string, unknown>[],
};

function raw(uid: number, de: string, assunto: string, data: string, corpo: string, html = false): string {
  return [
    `From: ${de}`,
    'To: eu@proton.me',
    `Subject: ${assunto}`,
    `Date: ${data}`,
    `Message-ID: <m${uid}@x>`,
    'MIME-Version: 1.0',
    `Content-Type: text/${html ? 'html' : 'plain'}; charset=utf-8`,
    '',
    corpo,
    '',
  ].join('\r\n');
}

jest.mock('imapflow', () => ({
  ImapFlow: jest.fn().mockImplementation((opcoes: Record<string, unknown>) => {
    servidor.opcoesRecebidas.push(opcoes);
    const auth = opcoes.auth as { pass: string };
    return {
      on: jest.fn(),
      connect: jest.fn(async () => {
        if (servidor.recusarConexao) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
        if (auth.pass !== servidor.senhaValida) {
          throw Object.assign(new Error('Authentication failed'), { authenticationFailed: true });
        }
      }),
      getMailboxLock: jest.fn(async () => ({ release: jest.fn() })),
      search: jest.fn(async (q: { all?: boolean; uid?: string }) => {
        servidor.buscas.push(q);
        let uids = servidor.mensagens.map((m) => m.uid);
        if (q.uid) {
          const [ini, fim] = q.uid.split(':').map(Number);
          uids = uids.filter((u) => u >= ini && u <= fim);
        }
        return uids;
      }),
      fetchAll: jest.fn(async (range: string) => {
        const pedidos = new Set(range.split(',').map(Number));
        return servidor.mensagens
          .filter((m) => pedidos.has(m.uid))
          .map((m) => ({
            uid: m.uid,
            flags: new Set(m.lida ? ['\\Seen'] : []),
            source: Buffer.from(m.raw),
          }));
      }),
      logout: jest.fn(async () => {
        servidor.logouts += 1;
      }),
      close: jest.fn(),
    };
  }),
}));

jest.mock('nodemailer', () => ({
  createTransport: jest.fn((opcoes: Record<string, unknown>) => {
    servidor.smtpOpcoes.push(opcoes);
    return {
      verify: jest.fn(async () => true),
      sendMail: jest.fn(async (msg: Record<string, unknown>) => {
        servidor.enviados.push(msg);
        return { messageId: '<enviado@x>' };
      }),
      close: jest.fn(),
    };
  }),
}));

// ---------- serviço com prisma/crypto falsos ----------

const crypto = {
  encrypt: (v: string) => `cif(${v})`,
  decrypt: (v: string) => v.replace(/^cif\((.*)\)$/s, '$1'),
};

const CAMPOS_PROTON = {
  preset: 'proton',
  host: PRESET_PROTON_BRIDGE.host,
  portaImap: String(PRESET_PROTON_BRIDGE.portaImap),
  portaSmtp: String(PRESET_PROTON_BRIDGE.portaSmtp),
  seguranca: PRESET_PROTON_BRIDGE.seguranca,
  usuario: 'eu@proton.me',
  senha: 'bridge-pass',
  certificadoLocal: 'sim',
};

function montar(campos: Record<string, string> = CAMPOS_PROTON) {
  const vinculo = {
    id: 'v1',
    contaRef: 'eu@proton.me',
    teamName: 'eu@proton.me',
    credenciaisEncrypted: crypto.encrypt(JSON.stringify(campos)),
  };
  const prisma = {
    empresaConector: {
      findUnique: jest.fn().mockResolvedValue(vinculo),
      findFirst: jest.fn().mockResolvedValue(vinculo),
      findMany: jest.fn().mockResolvedValue([vinculo]),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  return { svc: new ImapMailService(prisma as never, crypto as never), prisma };
}

beforeEach(() => {
  servidor.mensagens = [];
  for (let uid = 1; uid <= 7; uid++) {
    servidor.mensagens.push({
      uid,
      lida: uid % 2 === 0,
      raw: raw(
        uid,
        `"Remetente ${uid}" <r${uid}@x.com>`,
        `Assunto ${uid}`,
        new Date(Date.UTC(2026, 10, uid)).toUTCString(),
        uid === 7 ? '<p>Olá <b>HTML</b></p>' : `Corpo ${uid}`,
        uid === 7,
      ),
    });
  }
  servidor.recusarConexao = false;
  servidor.opcoesRecebidas = [];
  servidor.buscas = [];
  servidor.logouts = 0;
  servidor.enviados = [];
  servidor.smtpOpcoes = [];
});

describe('configuração IMAP', () => {
  it('preset do Proton Bridge: 127.0.0.1, 1143/1025, STARTTLS', () => {
    const cfg = configDeCampos(CAMPOS_PROTON);
    expect(cfg).toMatchObject({
      host: '127.0.0.1',
      portaImap: 1143,
      portaSmtp: 1025,
      seguranca: 'starttls',
      certificadoLocal: true,
    });
  });

  it('confiar em certificado autoassinado só em loopback', () => {
    expect(ehLoopback('127.0.0.1') && ehLoopback('localhost') && ehLoopback('[::1]')).toBe(true);
    expect(ehLoopback('imap.gmail.com') || ehLoopback('10.0.0.1')).toBe(false);
    expect(() => configDeCampos({ ...CAMPOS_PROTON, host: 'imap.exemplo.com' })).toThrow(
      /certificado local/,
    );
  });

  it('porta e segurança inválidas são recusadas', () => {
    expect(() => configDeCampos({ ...CAMPOS_PROTON, portaImap: '99999' })).toThrow(BadRequestException);
    expect(() => configDeCampos({ ...CAMPOS_PROTON, seguranca: 'nenhuma' })).toThrow(/STARTTLS ou TLS/);
  });
});

describe('ImapMailService com servidor mockado', () => {
  it('lista a INBOX da mais nova para a mais antiga e pagina por UID', async () => {
    const { svc } = montar();
    const p1 = await svc.listar('e1', 'u1', null, { limite: 3, cursor: null });
    expect(p1.emails.map((e) => e.id)).toEqual(['7', '6', '5']);
    expect(p1.proximaPagina).toBe('5');
    expect(p1.emails[0]).toMatchObject({
      remetenteNome: 'Remetente 7',
      remetenteEmail: 'r7@x.com',
      para: 'eu@proton.me',
      assunto: 'Assunto 7',
      corpo: 'Olá HTML',
      naoLido: true,
    });
    expect(p1.emails[1].naoLido).toBe(false);

    const p2 = await svc.listar('e1', 'u1', null, { limite: 3, cursor: p1.proximaPagina });
    expect(servidor.buscas[1]).toEqual({ uid: '1:4' });
    expect(p2.emails.map((e) => e.id)).toEqual(['4', '3', '2']);
    expect(p2.proximaPagina).toBe('2');

    const p3 = await svc.listar('e1', 'u1', null, { limite: 3, cursor: p2.proximaPagina });
    expect(p3.emails.map((e) => e.id)).toEqual(['1']);
    expect(p3.proximaPagina).toBeNull();
    // Cada requisição fecha a conexão.
    expect(servidor.logouts).toBe(3);
  });

  it('conecta com STARTTLS obrigatório e aceita o certificado do Bridge local', async () => {
    const { svc } = montar();
    await svc.listar('e1', 'u1', 'eu@proton.me', { limite: 5, cursor: null });
    expect(servidor.opcoesRecebidas[0]).toMatchObject({
      host: '127.0.0.1',
      port: 1143,
      secure: false,
      doSTARTTLS: true,
      tls: { rejectUnauthorized: false },
    });
  });

  it('servidor remoto com TLS valida o certificado', async () => {
    const { svc } = montar({
      host: 'imap.exemplo.com',
      portaImap: '993',
      seguranca: 'tls',
      usuario: 'eu@exemplo.com',
      senha: 'bridge-pass',
    });
    await svc.listar('e1', 'u1', null, { limite: 1, cursor: null });
    const opcoes = servidor.opcoesRecebidas[0] as { secure: boolean; tls: Record<string, unknown> };
    expect(opcoes.secure).toBe(true);
    expect(opcoes.tls.rejectUnauthorized).toBeUndefined();
  });

  it('testar: senha errada e Bridge fechado viram mensagens legíveis', async () => {
    const { svc } = montar();
    await expect(svc.testar(configDeCampos({ ...CAMPOS_PROTON, senha: 'errada' }))).rejects.toThrow(
      /senha que o Bridge mostra/,
    );
    servidor.recusarConexao = true;
    await expect(svc.testar(configDeCampos(CAMPOS_PROTON))).rejects.toThrow(/Proton Mail Bridge está aberto/);
  });

  it('enviar usa o SMTP da conta (porta 1025, STARTTLS)', async () => {
    const { svc } = montar();
    const r = await svc.enviar('e1', 'u1', 'eu@proton.me', {
      para: 'ana@x.com',
      assunto: 'Oi',
      texto: 'Tudo bem?',
    });
    expect(r.messageId).toBe('<enviado@x>');
    expect(servidor.smtpOpcoes[0]).toMatchObject({ host: '127.0.0.1', port: 1025, secure: false, requireTLS: true });
    expect(servidor.enviados[0]).toMatchObject({ from: 'eu@proton.me', to: 'ana@x.com', subject: 'Oi', text: 'Tudo bem?' });
  });

  it('enviar sem porta SMTP explica o que falta', async () => {
    const { svc } = montar({ ...CAMPOS_PROTON, portaSmtp: '' });
    await expect(
      svc.enviar('e1', 'u1', null, { para: 'ana@x.com', assunto: 'x', texto: 'y' }),
    ).rejects.toThrow(/porta SMTP/);
  });

  it('sincronizar faz login de novo e atualiza o rótulo da conta', async () => {
    const { svc, prisma } = montar();
    const r = await svc.sincronizar('e1', 'u1', 'EU@proton.me');
    expect(r).toEqual([{ conta: 'eu@proton.me', ok: true }]);
    expect(prisma.empresaConector.findMany.mock.calls[0][0].where).toMatchObject({
      connectorId: 'imap',
      titular: 'u1',
      contaRef: 'eu@proton.me',
    });
    expect(prisma.empresaConector.update).toHaveBeenCalledWith({
      where: { id: 'v1' },
      data: { teamName: 'eu@proton.me' },
    });
  });

  it('sem conta conectada, avisa no formato que o front reconhece', async () => {
    const { svc, prisma } = montar();
    prisma.empresaConector.findFirst.mockResolvedValue(null);
    await expect(svc.listar('e1', 'u1', null, { limite: 5, cursor: null })).rejects.toThrow(
      /ainda não foi autorizado/,
    );
  });
});
