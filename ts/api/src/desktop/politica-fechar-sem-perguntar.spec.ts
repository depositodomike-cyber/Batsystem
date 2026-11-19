// "Não perguntar de novo" ao fechar um app: só entra pela aprovação humana
// no chat (lembrarFechar), só para app autorizado; pela tela só se remove.
import { PoliticaDesktopService } from './politica-desktop.service';

const SPOTIFY = 'a'.repeat(16);
const WORD = 'b'.repeat(16);
const ESTRANHO = 'c'.repeat(16);

function montar(atual: { apps: string[]; fecharSemPerguntar: string[] }) {
  const linha = { id: 'p1', permissoes: {}, ...atual };
  const prisma = {
    politicaDesktop: {
      upsert: jest.fn().mockResolvedValue(linha),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...linha, ...data })),
    },
  };
  return { svc: new PoliticaDesktopService(prisma as never), prisma };
}

describe('PoliticaDesktopService — fechar sem perguntar', () => {
  it('lembra só app autorizado', async () => {
    const { svc, prisma } = montar({ apps: [SPOTIFY], fecharSemPerguntar: [] });
    await expect(svc.lembrarFechar('e1', 'u1', ESTRANHO)).resolves.toBe(false);
    expect(prisma.politicaDesktop.update).not.toHaveBeenCalled();
    await expect(svc.lembrarFechar('e1', 'u1', SPOTIFY)).resolves.toBe(true);
    expect(prisma.politicaDesktop.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { fecharSemPerguntar: [SPOTIFY] },
    });
  });

  it('dispensa só vale enquanto o app continua autorizado', async () => {
    const { svc } = montar({ apps: [WORD], fecharSemPerguntar: [SPOTIFY, WORD] });
    await expect(svc.fecharSemPerguntar('e1', 'u1', SPOTIFY)).resolves.toBe(false);
    await expect(svc.fecharSemPerguntar('e1', 'u1', WORD)).resolves.toBe(true);
  });

  it('pela tela só remove: incluir um app novo é ignorado', async () => {
    const { svc, prisma } = montar({ apps: [SPOTIFY, WORD], fecharSemPerguntar: [SPOTIFY] });
    await svc.alterar('e1', 'u1', { fecharSemPerguntar: [SPOTIFY, WORD] });
    expect(prisma.politicaDesktop.update.mock.calls[0][0].data.fecharSemPerguntar).toBeUndefined();
    await svc.alterar('e1', 'u1', { fecharSemPerguntar: [] });
    expect(prisma.politicaDesktop.update.mock.calls[1][0].data.fecharSemPerguntar).toEqual([]);
  });

  it('desautorizar o app também tira a dispensa', async () => {
    const { svc, prisma } = montar({ apps: [SPOTIFY, WORD], fecharSemPerguntar: [SPOTIFY, WORD] });
    await svc.alterar('e1', 'u1', { apps: [WORD] });
    expect(prisma.politicaDesktop.update.mock.calls[0][0].data.fecharSemPerguntar).toEqual([WORD]);
  });
});
