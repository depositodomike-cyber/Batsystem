// Ferramentas financeiras do Alfred: registradas com permissão válida, sem
// conexão não inventam números, avisam dado velho e respeitam a autonomia.
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import type { FinanceiroService } from '@/financeiro/financeiro.service';
import { FerramentasFinanceiro } from './financeiro';
import { RegistroFerramentasService } from './registro.service';
import type { ContextoFerramenta } from './ferramenta';

const ctx: ContextoFerramenta = {
  user: { id: 'u1', empresaId: 'e1', email: 'x@y.z', role: 'owner' } as AuthenticatedUser,
  organizacaoId: null,
  repositorioId: null,
};

function finFalso(over: Record<string, unknown> = {}) {
  return {
    status: jest.fn(async () => ({
      conexoes: [{ status: 'ativa', nomeInstituicao: 'Banco' }],
      sincronizadoEm: new Date().toISOString(),
      desatualizado: false,
    })),
    patrimonio: jest.fn(async () => ({ observado: { saldoContas: 1000, obrigacoes: 200, investimentos: 0, patrimonio: 800 }, investimentos: [], historico: [] })),
    alertas: jest.fn(async () => []),
    preferencias: jest.fn(async () => ({ nivelAutonomia: 'observacao' })),
    criarMeta: jest.fn(async () => ({ id: 'm1' })),
    categorias: jest.fn(async () => []),
    ...over,
  } as unknown as FinanceiroService;
}

const ferramenta = (f: FerramentasFinanceiro, nome: string) => f.todas().find((x) => x.nome === nome)!;

describe('FerramentasFinanceiro', () => {
  it('entram no registro (categoria financeiro, só uma escrita, com resumo)', () => {
    const fin = new FerramentasFinanceiro(finFalso());
    const vazio = { todas: () => [] } as never;
    const reg = new RegistroFerramentasService(vazio, vazio, vazio, vazio, vazio, undefined, undefined, undefined, fin);
    const perfis = reg.perfis().filter((p) => p.nome.startsWith('financeiro_'));
    expect(perfis.length).toBe(9);
    expect(perfis.filter((p) => p.risco !== 'leitura').map((p) => p.nome)).toEqual(['financeiro_criar_meta']);
    expect(reg.classificacao('financeiro_saldo')?.categoria).toBe('financeiro');
  });

  it('sem conexão: erro explicável, nenhum número', async () => {
    const fin = new FerramentasFinanceiro(finFalso({ status: jest.fn(async () => ({ conexoes: [], sincronizadoEm: null, desatualizado: false })) }));
    await expect(ferramenta(fin, 'financeiro_saldo').executar({}, ctx)).rejects.toThrow('ainda não conectou');
  });

  it('cita a fonte e avisa quando o dado está velho', async () => {
    const fin = new FerramentasFinanceiro(
      finFalso({
        status: jest.fn(async () => ({ conexoes: [{ status: 'ativa' }], sincronizadoEm: '2026-01-01T00:00:00Z', desatualizado: true })),
      }),
    );
    const r = await ferramenta(fin, 'financeiro_saldo').executar({}, ctx);
    expect(r.conteudo).toContain('Fonte: Meu Pluggy');
    expect(r.conteudo).toContain('AVISO: dados com mais de 12 h');
    expect(r.conteudo).toContain('R$');
  });

  it('criar meta exige autonomia "organização"', async () => {
    const f = finFalso();
    const fin = new FerramentasFinanceiro(f);
    const meta = ferramenta(fin, 'financeiro_criar_meta');
    await expect(meta.executar({ tipo: 'meta', titulo: 'Reserva', valorAlvo: 1000 }, ctx)).rejects.toThrow('Observação');
    expect(f.criarMeta).not.toHaveBeenCalled();
    (f.preferencias as jest.Mock).mockResolvedValue({ nivelAutonomia: 'organizacao' });
    await expect(meta.executar({ tipo: 'meta', titulo: 'Reserva', valorAlvo: 1000 }, ctx)).resolves.toMatchObject({ conteudo: expect.stringContaining('m1') });
  });
});
