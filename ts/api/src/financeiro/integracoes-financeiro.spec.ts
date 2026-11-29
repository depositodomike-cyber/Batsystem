// Pontes com o Resumo Matinal: sem conexão (ou desligado) o briefing não muda;
// a frase financeira é montada por regra.
import { BriefingService } from '@/briefing/briefing.service';
import type { BriefingDados } from '@/briefing/briefing.tipos';
import { fraseBriefing, type IntegracoesFinanceiroService } from './integracoes-financeiro.service';
import type { AlertaFinanceiro } from './motor/alertas';

const dadosBase = (): BriefingDados => ({
  versao: 1,
  periodo: 'manha',
  data: '2026-11-28',
  fuso: 'America/Sao_Paulo',
  geradoEm: '2026-11-28T10:00:00Z',
  nome: null,
  idioma: 'pt',
  fontes: { agenda: { status: 'ok' } },
  clima: null,
  sintese: '',
  agenda: [],
  comunicacoes: [],
  projetos: [],
  noticias: [],
  insights: [],
  roteiro: [],
});

type ComAnexo = { anexarFinanceiro(d: BriefingDados, e: string, u: string): Promise<void> };

describe('Resumo Matinal × Financeiro', () => {
  it('sem o serviço financeiro, o briefing fica idêntico', async () => {
    const svc = new BriefingService({} as never, {} as never, {} as never) as unknown as ComAnexo;
    const d = dadosBase();
    await svc.anexarFinanceiro(d, 'e', 'u');
    expect(d).toEqual(dadosBase());
  });

  it('sem conexão financeira (null), o briefing fica idêntico', async () => {
    const fin = { resumoParaBriefing: jest.fn(async () => null) } as unknown as IntegracoesFinanceiroService;
    const svc = new BriefingService({} as never, {} as never, {} as never, fin) as unknown as ComAnexo;
    const d = dadosBase();
    await svc.anexarFinanceiro(d, 'e', 'u');
    expect(d).toEqual(dadosBase());
  });

  it('falha no financeiro vira aviso na fonte, sem derrubar o briefing', async () => {
    const fin = { resumoParaBriefing: jest.fn(async () => { throw new Error('x'); }) } as unknown as IntegracoesFinanceiroService;
    const svc = new BriefingService({} as never, {} as never, {} as never, fin) as unknown as ComAnexo;
    const d = dadosBase();
    await svc.anexarFinanceiro(d, 'e', 'u');
    expect(d.financeiro).toBeUndefined();
    expect(d.fontes.financeiro?.status).toBe('erro');
  });

  it('com conexão, anexa o bloco e marca a fonte', async () => {
    const resumo = { atualizadoEm: '2026-11-28T08:00:00Z', desatualizado: false, saldoConsolidado: 10, saldoProjetado7d: 5, alertas: [], frase: 'ok' };
    const fin = { resumoParaBriefing: jest.fn(async () => resumo) } as unknown as IntegracoesFinanceiroService;
    const svc = new BriefingService({} as never, {} as never, {} as never, fin) as unknown as ComAnexo;
    const d = dadosBase();
    await svc.anexarFinanceiro(d, 'e', 'u');
    expect(d.financeiro).toEqual(resumo);
    expect(d.fontes.financeiro?.status).toBe('ok');
  });
});

describe('fraseBriefing', () => {
  const a = (tipo: AlertaFinanceiro['tipo'], titulo = ''): AlertaFinanceiro => ({ id: tipo + titulo, tipo, nivel: 'importante', titulo, texto: '', natureza: 'observado' });
  it('faturas e saldo projetado', () => {
    expect(fraseBriefing([a('fatura_vencendo', '1'), a('fatura_vencendo', '2'), a('saldo_projetado_baixo', 'Saldo projetado em 7 dias')], -100)).toMatch(
      /^Você tem 2 faturas próximas do vencimento e seu saldo projetado para os próximos 7 dias \(.*\) exige atenção\.$/,
    );
  });
  it('sem alertas', () => {
    expect(fraseBriefing([], null)).toBe('Nenhum alerta financeiro relevante hoje.');
  });
});
