// Conexões pessoais por usuário: um membro nunca vê nem altera a conta
// (e-mail, agenda, Drive) de outro; conectores da organização seguem da empresa.
import { ForbiddenException } from '@nestjs/common';
import {
  chaveConexao,
  contaRefDe,
  ehMulticonta,
  ehPessoal,
  permissaoParaAlterar,
  titularDe,
  visiveisPara,
} from './titular';
import { ConectoresService } from './conectores.service';
import { OauthStateService } from './oauth-state.service';
import { OauthProviderService } from './oauth-provider.service';
import { AcessoConectores } from './acesso-conectores';
import { RolesService } from '@/acesso/roles.service';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';

const crypto = {
  encrypt: (v: string) => `cif(${v})`,
  decrypt: (v: string) => v.replace(/^cif\((.*)\)$/, '$1'),
};
const config = {
  get: (k: string, padrao?: string) =>
    ({ ENCRYPTION_KEY: 'segredo-de-teste', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs' })[k] ?? padrao,
};

describe('titular', () => {
  it('pessoais: Gmail, Outlook, Agenda e Drive; o resto é da organização', () => {
    expect(['gmail', 'outlook', 'google-calendar', 'google-drive'].every(ehPessoal)).toBe(true);
    expect(['slack', 'teams', 'zapier', 'gupy'].some(ehPessoal)).toBe(false);
  });

  it('a chave única inclui o titular: usuário nas pessoais, "" nas da organização', () => {
    expect(chaveConexao('e1', 'gmail', 'u1')).toEqual({
      empresaId_connectorId_titular_contaRef: { empresaId: 'e1', connectorId: 'gmail', titular: 'u1', contaRef: '' },
    });
    expect(chaveConexao('e1', 'zapier', 'u1')).toEqual({
      empresaId_connectorId_titular_contaRef: { empresaId: 'e1', connectorId: 'zapier', titular: '', contaRef: '' },
    });
    expect(() => titularDe('gmail', null)).toThrow(/exige o usuário/);
  });

  it('multiconta: a chave leva a conta (e-mail em minúsculas) só em Gmail, Outlook e IMAP', () => {
    expect(chaveConexao('e1', 'gmail', 'u1', ' Ana@Ex.com ')).toEqual({
      empresaId_connectorId_titular_contaRef: {
        empresaId: 'e1',
        connectorId: 'gmail',
        titular: 'u1',
        contaRef: 'ana@ex.com',
      },
    });
    expect(chaveConexao('e1', 'imap', 'u1', 'eu@proton.me').empresaId_connectorId_titular_contaRef.contaRef).toBe(
      'eu@proton.me',
    );
    // Agenda e Drive continuam com uma conexão só: a conta é ignorada.
    expect(
      chaveConexao('e1', 'google-calendar', 'u1', 'ana@ex.com').empresaId_connectorId_titular_contaRef.contaRef,
    ).toBe('');
    expect(ehMulticonta('gmail') && ehMulticonta('imap') && !ehMulticonta('google-drive')).toBe(true);
    expect(contaRefDe('zapier', 'x@y.com')).toBe('');
  });

  it('visibilidade: organização + as SUAS pessoais; sem usuário (MCP), só organização', () => {
    expect(visiveisPara('e1', 'u1')).toEqual({ empresaId: 'e1', OR: [{ titular: '' }, { titular: 'u1' }] });
    expect(visiveisPara('e1', null)).toEqual({ empresaId: 'e1', OR: [{ titular: '' }] });
  });

  it('permissão para alterar: pessoal = conectores.visualizar; organização = conectores.configurar', () => {
    expect(permissaoParaAlterar('gmail')).toBe('conectores.visualizar');
    expect(permissaoParaAlterar('zapier')).toBe('conectores.configurar');
  });
});

describe('ConectoresService com titular', () => {
  function montar() {
    const prisma = {
      empresaConector: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(0),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const oauth = { revogarGoogle: jest.fn().mockResolvedValue(undefined) };
    const service = new ConectoresService(prisma as never, crypto as never, oauth as never, {} as never);
    return { service, prisma, oauth };
  }

  it('list lê só o que o usuário vê', async () => {
    const { service, prisma } = montar();
    await service.list('e1', 'u1');
    expect(prisma.empresaConector.findMany).toHaveBeenCalledWith({
      where: { empresaId: 'e1', OR: [{ titular: '' }, { titular: 'u1' }] },
      orderBy: { criadoEm: 'asc' },
    });
  });

  it('list agrupa várias contas do mesmo conector', async () => {
    const { service, prisma } = montar();
    const linha = (contaRef: string, teamName: string, criadoEm: string) => ({
      id: contaRef,
      connectorId: 'gmail',
      contaRef,
      teamName,
      criadoEm: new Date(criadoEm),
      accessTokenEncrypted: 'cif(t)',
      credenciaisEncrypted: null,
      credenciaisAtualizadoEm: null,
    });
    prisma.empresaConector.findMany.mockResolvedValue([
      linha('a@x.com', 'a@x.com', '2026-01-01'),
      linha('b@x.com', 'b@x.com', '2026-02-01'),
    ]);
    const gmail = (await service.list('e1', 'u1')).find((c) => c.id === 'gmail')!;
    expect(gmail.connected).toBe(true);
    expect(gmail.workspace).toBe('a@x.com');
    expect(gmail.contas.map((c) => c.conta)).toEqual(['a@x.com', 'b@x.com']);
  });

  it('connect pessoal grava com o titular e o usuário', async () => {
    const { service, prisma } = montar();
    await service.connect('e1', 'u1', 'gmail', 'app');
    expect(prisma.empresaConector.upsert).toHaveBeenCalledWith({
      where: chaveConexao('e1', 'gmail', 'u1'),
      create: { empresaId: 'e1', connectorId: 'gmail', origem: 'app', titular: 'u1', usuarioId: 'u1' },
      update: {},
    });
  });

  it('connect da organização grava sem usuário', async () => {
    const { service, prisma } = montar();
    await service.connect('e1', 'u1', 'zapier', 'app');
    expect(prisma.empresaConector.upsert.mock.calls[0][0].create).toMatchObject({ titular: '', usuarioId: null });
  });

  const contaGoogle = { id: 'v1', contaRef: 'ana@x.com', teamName: 'ana@x.com', accessTokenEncrypted: 'cif(t)' };

  it('disconnect Google: conta e revoga só a concessão DESTE usuário', async () => {
    const { service, prisma, oauth } = montar();
    prisma.empresaConector.findMany.mockResolvedValueOnce([contaGoogle]);
    await service.disconnect('e1', 'u1', 'gmail');
    expect(prisma.empresaConector.count.mock.calls[0][0].where).toMatchObject({
      empresaId: 'e1',
      titular: 'u1',
      teamName: 'ana@x.com',
      id: { notIn: ['v1'] },
    });
    expect(oauth.revogarGoogle).toHaveBeenCalledWith('e1', 'u1', 'gmail', 'ana@x.com');
    expect(prisma.empresaConector.deleteMany).toHaveBeenCalledWith({
      where: { empresaId: 'e1', connectorId: 'gmail', titular: 'u1' },
    });
  });

  it('disconnect de UMA conta Gmail apaga só ela', async () => {
    const { service, prisma } = montar();
    prisma.empresaConector.findMany.mockResolvedValueOnce([contaGoogle]);
    await service.disconnect('e1', 'u1', 'gmail', 'Ana@x.com');
    expect(prisma.empresaConector.findMany.mock.calls[0][0].where).toEqual({
      empresaId: 'e1',
      connectorId: 'gmail',
      titular: 'u1',
      contaRef: 'ana@x.com',
    });
    expect(prisma.empresaConector.deleteMany).toHaveBeenCalledWith({
      where: { empresaId: 'e1', connectorId: 'gmail', titular: 'u1', contaRef: 'ana@x.com' },
    });
  });

  it('disconnect Google com outro Google da mesma conta ativo: não revoga', async () => {
    const { service, prisma, oauth } = montar();
    prisma.empresaConector.findMany.mockResolvedValueOnce([contaGoogle]);
    prisma.empresaConector.count.mockResolvedValue(1);
    await service.disconnect('e1', 'u1', 'gmail');
    expect(oauth.revogarGoogle).not.toHaveBeenCalled();
  });

  it('get de conector pessoal sem usuário (MCP) aparece desconectado, sem consultar', async () => {
    const { service, prisma } = montar();
    const r = await service.get('e1', null, 'gmail');
    expect(r.connected).toBe(false);
    expect(prisma.empresaConector.findMany).not.toHaveBeenCalled();
  });
});

describe('OAuth: o dono viaja no state assinado', () => {
  const state = new OauthStateService(config as never, crypto as never);

  it('assina e devolve o usuário', () => {
    const s = state.sign('e1', 'gmail', 'verif', 'u1');
    expect(state.verify(s)).toEqual({ empresaId: 'e1', connectorId: 'gmail', codeVerifier: 'verif', usuarioId: 'u1' });
  });

  it('trocar o usuário no payload quebra a assinatura', () => {
    const [payload, mac] = state.sign('e1', 'gmail', undefined, 'u1').split('.');
    const adulterado = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), u: 'u2' }),
    ).toString('base64url');
    expect(() => state.verify(`${adulterado}.${mac}`)).toThrow(/adulterado/);
  });

  function provedor() {
    const prisma = {
      empresaConector: {
        upsert: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };
    const svc = new OauthProviderService(config as never, prisma as never, crypto as never, state);
    return { svc, prisma };
  }

  it('callback de conta pessoal sem dono no state (link antigo) é recusado, sem gravar', async () => {
    const { svc, prisma } = provedor();
    const antigo = state.sign('e1', 'gmail', 'verif');
    await expect(svc.handleCallback('code', antigo, 'email')).rejects.toThrow(/Autorização antiga/);
    expect(prisma.empresaConector.upsert).not.toHaveBeenCalled();
  });

  it('getAccessToken lê só a conexão do usuário pedido', async () => {
    const { svc, prisma } = provedor();
    prisma.empresaConector.findUnique.mockResolvedValue(null);
    // Conta pedida: busca exatamente aquela conta DESTE usuário.
    await expect(svc.getAccessToken('e1', 'u2', 'gmail', 'email', 'b@x.com')).rejects.toThrow(
      /ainda não foi autorizado na sua conta/,
    );
    expect(prisma.empresaConector.findUnique).toHaveBeenCalledWith({
      where: chaveConexao('e1', 'gmail', 'u2', 'b@x.com'),
    });
    // Sem conta: a primeira conta conectada DESTE usuário.
    prisma.empresaConector.findFirst.mockResolvedValue(null);
    await expect(svc.getAccessToken('e1', 'u2', 'gmail', 'email')).rejects.toThrow(/ainda não foi autorizado/);
    expect(prisma.empresaConector.findFirst.mock.calls[0][0]).toMatchObject({
      where: { empresaId: 'e1', connectorId: 'gmail', titular: 'u2' },
      orderBy: { criadoEm: 'asc' },
    });
    // Agenda: conexão única, sem conta.
    prisma.empresaConector.findUnique.mockClear();
    await expect(svc.getAccessToken('e1', 'u2', 'google-calendar', 'agenda')).rejects.toThrow();
    expect(prisma.empresaConector.findUnique).toHaveBeenCalledWith({
      where: chaveConexao('e1', 'google-calendar', 'u2'),
    });
  });

  it('callback grava cada conta Gmail na sua linha (contaRef = e-mail)', async () => {
    const { svc, prisma } = provedor();
    const fetchOriginal = global.fetch;
    global.fetch = jest.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'at',
            refresh_token: 'rt',
            expires_in: 3600,
            scope: 'openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
          }),
        );
      }
      return new Response(JSON.stringify({ sub: 'g1', email: 'Bia@X.com' }));
    }) as typeof fetch;
    try {
      const s = state.sign('e1', 'gmail', 'verif', 'u1');
      await expect(svc.handleCallback('code', s, 'email')).resolves.toBe('Bia@X.com');
      const arg = prisma.empresaConector.upsert.mock.calls[0][0];
      expect(arg.where).toEqual(chaveConexao('e1', 'gmail', 'u1', 'bia@x.com'));
      expect(arg.create).toMatchObject({ contaRef: 'bia@x.com', teamName: 'Bia@X.com', titular: 'u1' });
    } finally {
      global.fetch = fetchOriginal;
    }
  });

  it('"Adicionar outra conta" pede o seletor de contas', () => {
    const { svc } = provedor();
    const normal = new URL(svc.buildAuthorizeUrl('e1', 'u1', 'gmail', 'email'));
    expect(normal.searchParams.get('prompt')).toBe('consent');
    const nova = new URL(svc.buildAuthorizeUrl('e1', 'u1', 'gmail', 'email', undefined, { adicionarConta: true }));
    expect(nova.searchParams.get('prompt')).toBe('consent select_account');
  });

  it('URL de autorização carrega o usuário no state', () => {
    const { svc } = provedor();
    const url = new URL(svc.buildAuthorizeUrl('e1', 'u1', 'gmail', 'email'));
    expect(state.verify(url.searchParams.get('state')!).usuarioId).toBe('u1');
  });
});

describe('quem pode alterar conexões', () => {
  const membro = { id: 'u1', empresaId: 'e1', role: 'membro', email: '' } as AuthenticatedUser;

  function acesso(ctx: { convidado: boolean; permissoes: string[] }) {
    const roles = new RolesService(
      ...([] as unknown as ConstructorParameters<typeof RolesService>),
    ) as RolesService & { contextoDeAutorizacao: jest.Mock };
    roles.contextoDeAutorizacao = jest.fn().mockResolvedValue(ctx);
    return new AcessoConectores(roles);
  }

  it('membro com conectores.visualizar conecta a própria conta, mas não um conector da organização', async () => {
    const a = acesso({ convidado: false, permissoes: ['conectores.visualizar'] });
    await expect(a.exigirPodeAlterar(membro, 'gmail')).resolves.toBeUndefined();
    await expect(a.exigirPodeAlterar(membro, 'zapier')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('convidado não conecta nem a própria conta', async () => {
    const a = acesso({ convidado: true, permissoes: ['ia.usar'] });
    await expect(a.exigirPodeAlterar({ ...membro, role: 'owner' }, 'gmail')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('owner/admin alteram conectores da organização', async () => {
    const a = acesso({ convidado: false, permissoes: [] });
    await expect(a.exigirPodeAlterar({ ...membro, role: 'admin' }, 'zapier')).resolves.toBeUndefined();
  });
});
