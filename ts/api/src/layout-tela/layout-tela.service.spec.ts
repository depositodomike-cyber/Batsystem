import { BadRequestException } from '@nestjs/common';
import { LayoutTelaService, LIMITE_BYTES_LAYOUT } from './layout-tela.service';

function montar() {
  const prisma = {
    layoutTela: {
      findFirst: jest.fn(),
      upsert: jest.fn().mockResolvedValue({ atualizadoEm: new Date(0) }),
    },
  };
  return { prisma, service: new LayoutTelaService(prisma as never) };
}

describe('LayoutTelaService', () => {
  it('devolve dados null quando o usuário ainda não salvou layout', async () => {
    const { prisma, service } = montar();
    prisma.layoutTela.findFirst.mockResolvedValue(null);
    await expect(service.obter('e1', 'u1', 'grafo')).resolves.toEqual({
      dados: null,
      atualizadoEm: null,
    });
    expect(prisma.layoutTela.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { empresaId: 'e1', usuarioId: 'u1', tela: 'grafo' },
      }),
    );
  });

  it('faz upsert pela chave usuário + tela', async () => {
    const { prisma, service } = montar();
    const dados = { versao: 1, instancias: [] };
    await service.salvar('e1', 'u1', 'grafo', dados);
    expect(prisma.layoutTela.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { usuarioId_tela: { usuarioId: 'u1', tela: 'grafo' } },
        create: { empresaId: 'e1', usuarioId: 'u1', tela: 'grafo', dados },
        update: { empresaId: 'e1', dados },
      }),
    );
  });

  it('recusa tela fora da whitelist', async () => {
    const { prisma, service } = montar();
    await expect(service.obter('e1', 'u1', 'dashboard')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.salvar('e1', 'u1', 'x', {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.layoutTela.upsert).not.toHaveBeenCalled();
  });

  it('recusa layout acima do limite ou que não seja objeto', async () => {
    const { prisma, service } = montar();
    const grande = { texto: 'x'.repeat(LIMITE_BYTES_LAYOUT) };
    await expect(
      service.salvar('e1', 'u1', 'grafo', grande),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.salvar('e1', 'u1', 'grafo', [] as unknown as Record<string, unknown>),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.layoutTela.upsert).not.toHaveBeenCalled();
  });
});
