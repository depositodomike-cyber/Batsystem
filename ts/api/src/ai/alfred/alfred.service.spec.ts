import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { AlfredService } from './alfred.service';
import { analisarTarefa } from './analisador';

function montar(teto?: string) {
  const prisma = {
    preferenciaModeloIa: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({}),
    },
    aiConnection: { count: jest.fn().mockResolvedValue(1) },
    aiCredential: { count: jest.fn().mockResolvedValue(0) },
  };
  const connections = { listPublic: jest.fn().mockResolvedValue([]) };
  const alfred = new AlfredService(
    prisma as never,
    {} as never,
    connections as never,
    { get: jest.fn(() => teto) } as never,
  );
  return { alfred, prisma };
}

const analise = analisarTarefa({
  fonte: 'chat',
  system: 's',
  textos: ['oi'],
  maxTokens: 100,
  diretrizesAplicadas: false,
  ferramentas: [],
  resultadosDeFerramentas: [],
  precisaWeb: false,
});

describe('AlfredService', () => {
  it('sem preferência gravada, o modo é a fila (comportamento original)', async () => {
    const { alfred } = montar();
    await expect(alfred.preferencia('u1')).resolves.toEqual({
      modo: 'fila',
      connectionId: null,
      freeSensiveis: 'perguntar',
    });
  });

  it('falha de banco ao ler a preferência = fila', async () => {
    const { alfred, prisma } = montar();
    prisma.preferenciaModeloIa.findUnique.mockRejectedValue(new Error('tabela ausente'));
    await expect(alfred.preferencia('u1')).resolves.toMatchObject({ modo: 'fila' });
  });

  it('opções informam se o Alfred Free está disponível (chave OpenRouter)', async () => {
    const { alfred, prisma } = montar();
    prisma.aiCredential.count.mockResolvedValue(1);
    await expect(alfred.opcoes('e1', 'u1')).resolves.toMatchObject({ alfredFreeDisponivel: true });
  });

  it('manual exige uma conexão da própria empresa', async () => {
    const { alfred, prisma } = montar();
    prisma.aiConnection.count.mockResolvedValue(0);
    await expect(alfred.definir('e1', 'u1', { modo: 'manual', connectionId: 'outra' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(alfred.definir('e1', 'u1', { modo: 'manual' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.preferenciaModeloIa.upsert).not.toHaveBeenCalled();
  });

  it('grava a política de dados sensíveis do Alfred Free e recusa valor inválido', async () => {
    const { alfred, prisma } = montar();
    await alfred.definir('e1', 'u1', { modo: 'alfred_free', freeSensiveis: 'livre' });
    expect(prisma.preferenciaModeloIa.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { modo: 'alfred_free', connectionId: null, freeSensiveis: 'livre' } }),
    );
    await expect(
      alfred.definir('e1', 'u1', { modo: 'alfred_free', freeSensiveis: 'tanto-faz' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sem preferência gravada, a política padrão é perguntar', async () => {
    const { alfred } = montar();
    await expect(alfred.preferencia('u1')).resolves.toMatchObject({ freeSensiveis: 'perguntar' });
  });

  it('modo inválido é recusado; modos automáticos não guardam conexão', async () => {
    const { alfred, prisma } = montar();
    await expect(alfred.definir('e1', 'u1', { modo: 'turbo' })).rejects.toBeInstanceOf(BadRequestException);
    await alfred.definir('e1', 'u1', { modo: 'alfred', connectionId: 'k1' });
    expect(prisma.preferenciaModeloIa.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { modo: 'alfred', connectionId: null } }),
    );
  });

  it('teto de custo por execução: bloqueia a próxima chamada ao estourar', async () => {
    const { alfred } = montar('0.01');
    const fila = jest.fn().mockResolvedValue([]);
    await alfred.planejar({ empresaId: 'e1', usuarioId: 'u1', analise, execucaoId: 'x1', fila });
    alfred.contabilizar('x1', 0.02);
    await expect(
      alfred.planejar({ empresaId: 'e1', usuarioId: 'u1', analise, execucaoId: 'x1', fila }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    // Outra execução não é afetada.
    await expect(
      alfred.planejar({ empresaId: 'e1', usuarioId: 'u1', analise, execucaoId: 'x2', fila }),
    ).resolves.toMatchObject({ modo: 'fila' });
  });

  it('sem teto configurado, nada é contabilizado nem bloqueado', async () => {
    const { alfred } = montar();
    alfred.contabilizar('x1', 999);
    await expect(
      alfred.planejar({ empresaId: 'e1', usuarioId: 'u1', analise, execucaoId: 'x1', fila: async () => [] }),
    ).resolves.toMatchObject({ modo: 'fila' });
  });
});
