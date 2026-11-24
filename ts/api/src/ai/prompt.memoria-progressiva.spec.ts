// Recuperação progressiva da memória (usada pelo orquestrador): o padrão é a
// busca de sempre; `ampla` e `pagina` aprofundam sem limitar a investigação.
import { PromptService } from './prompt.service';
import { ORCAMENTO_MEMORIA_AMPLO } from './prompt/framework';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';

const user = { id: 'u1', empresaId: 'e1' } as AuthenticatedUser;
const nota = (i: number) => ({ titulo: `Nota ${i}`, conteudo: `moto revisão ${i} ` + 'texto '.repeat(400), path: `n${i}.md` });

function montar() {
  const vault = { search: jest.fn(async (_e: string, _r: string, _q: string, k: number) => Array.from({ length: k }, (_, i) => nota(i + 1))) };
  const repositorioOrg = { search: jest.fn().mockResolvedValue([]) };
  const perfil = { trechosRelevantes: jest.fn().mockResolvedValue([]) };
  const s = new PromptService({} as never, vault as never, repositorioOrg as never, {} as never, perfil as never);
  return { s, vault, repositorioOrg };
}

describe('recuperarMemoria progressiva', () => {
  it('padrão: mesma chamada e orçamento de sempre', async () => {
    const { s, vault, repositorioOrg } = montar();
    const r = await s.recuperarMemoria(user, 'org', 'repo', 'moto');
    expect(vault.search).toHaveBeenCalledWith('e1', 'repo', 'moto', 8);
    expect(repositorioOrg.search).toHaveBeenCalledWith('e1', 'org', 'moto');
    expect(r.titulos).toHaveLength(6);
    expect(r.bloco.length).toBeLessThanOrEqual(5200);
  });

  it('ampla: mais notas e trechos maiores', async () => {
    const { s, vault } = montar();
    const r = await s.recuperarMemoria(user, 'org', 'repo', 'moto', { profundidade: 'ampla' });
    expect(vault.search.mock.calls[0][3]).toBe(ORCAMENTO_MEMORIA_AMPLO.maxNotas + 2);
    expect(r.titulos.length).toBeGreaterThan(6);
    expect(r.bloco.length).toBeGreaterThan(5200);
  });

  it('pagina 2: traz as notas seguintes, só o que casa (sem o fallback de recentes)', async () => {
    const { s, vault } = montar();
    const r = await s.recuperarMemoria(user, 'org', 'repo', 'moto', { pagina: 2 });
    expect(vault.search).toHaveBeenCalledWith('e1', 'repo', 'moto', 14, { semFallback: true });
    expect(r.titulos[0]).toBe('Nota 7');
  });
});
