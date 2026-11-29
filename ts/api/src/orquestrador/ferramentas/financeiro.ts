// Ferramentas financeiras do Alfred. Leem SÓ o banco local do Oracle (dados
// já consolidados do Meu Pluggy) — nunca chamam o banco a cada pergunta — e
// devolvem números calculados pelo motor determinístico, com a origem e a
// idade do dado. Nenhuma ferramenta move dinheiro, muda permissões ou o
// nível de autonomia: isso só existe na interface, pelo próprio titular.
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { FinanceiroService, HORAS_DADO_VELHO } from '@/financeiro/financeiro.service';
import { definirFerramenta, ErroFerramenta, type ContextoFerramenta, type Ferramenta } from './ferramenta';

const brl = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (v: number | null | undefined) => (v == null ? 'sem base' : `${Math.round(v * 100)}%`);
const dataBr = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

const CACHE = { ttlMs: 60_000 };

@Injectable()
export class FerramentasFinanceiro {
  constructor(private readonly fin: FinanceiroService) {}

  private escopo(ctx: ContextoFerramenta) {
    return { empresaId: ctx.user.empresaId, usuarioId: ctx.user.id };
  }

  /** Cabeçalho comum: origem, idade e estado do dado. Sem conexão = erro explicável. */
  private async cabecalho(ctx: ContextoFerramenta): Promise<string> {
    const s = await this.fin.status(this.escopo(ctx), ctx.user.role);
    if (!s.conexoes.length) {
      throw new ErroFerramenta(
        'O usuário ainda não conectou nenhuma conta no Financeiro do Oracle (Meu Pluggy). Explique isso e sugira abrir Financeiro > Configurações. Não invente valores.',
      );
    }
    const problemas = s.conexoes
      .filter((c) => ['expirada', 'revogada', 'erro'].includes(c.status))
      .map((c) => `${c.nomeInstituicao ?? 'banco'}: ${c.status}`);
    const linhas = [
      `Fonte: Meu Pluggy, consolidado no banco local do Oracle. Sincronizado em: ${dataBr(s.sincronizadoEm)}.`,
    ];
    if (s.desatualizado) linhas.push(`AVISO: dados com mais de ${HORAS_DADO_VELHO} h — diga isso ao usuário.`);
    if (problemas.length) linhas.push(`AVISO: conexões com problema (${problemas.join('; ')}); os números podem estar incompletos.`);
    linhas.push('Valores "observados" vêm do extrato; "estimados" são cálculos. Não apresente estimativa como garantia.');
    return linhas.join('\n');
  }

  todas(): Ferramenta[] {
    return [
      this.saldo(),
      this.contas(),
      this.transacoes(),
      this.resumoMensal(),
      this.despesasPorCategoria(),
      this.recorrencias(),
      this.projecao(),
      this.patrimonio(),
      this.criarMeta(),
    ] as Ferramenta[];
  }

  private saldo() {
    return definirFerramenta({
      nome: 'financeiro_saldo',
      descricao: 'Saldo consolidado das contas bancárias do usuário, faturas de cartão em aberto e alertas financeiros atuais.',
      esquema: z.object({}),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (_e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const [p, alertas] = await Promise.all([this.fin.patrimonio(this.escopo(ctx)), this.fin.alertas(this.escopo(ctx))]);
        const o = p.observado;
        return {
          conteudo: [
            cab,
            `Saldo nas contas (observado): ${brl(o.saldoContas)}.`,
            `Faturas de cartão em aberto (observado): ${brl(o.obrigacoes)}.`,
            alertas.length
              ? `Alertas:\n${alertas.slice(0, 6).map((a) => `- [${a.nivel}] ${a.titulo} — ${a.texto}`).join('\n')}`
              : 'Sem alertas financeiros.',
          ].join('\n'),
        };
      },
    });
  }

  private contas() {
    return definirFerramenta({
      nome: 'financeiro_contas',
      descricao: 'Lista as contas e cartões conectados (instituição, tipo, saldo, limite, vencimento) e o estado de cada conexão.',
      esquema: z.object({}),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (_e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const contas = await this.fin.contas(this.escopo(ctx));
        const linhas = contas.map((c) => {
          const base = `- ${c.instituicao ?? 'Banco'} · ${c.nome}${c.numeroMascarado ? ` (final ${c.numeroMascarado})` : ''} · ${c.tipo}`;
          if (c.tipo === 'cartao_credito') {
            return `${base} · fatura atual ${brl(c.saldo)} · limite disponível ${brl(c.credito?.limiteDisponivel)} · vence ${c.credito?.vencimento?.slice(0, 10) ?? '—'}`;
          }
          return `${base} · saldo ${brl(c.saldo)}`;
        });
        return { conteudo: `${cab}\n${linhas.join('\n') || 'Nenhuma conta.'}` };
      },
    });
  }

  private transacoes() {
    return definirFerramenta({
      nome: 'financeiro_transacoes',
      descricao:
        'Busca movimentações do usuário com filtros (período, texto, tipo, categoria). Devolve no máximo 50, mais recentes primeiro, com o total encontrado. ' +
        'Para totais e médias prefira financeiro_resumo_mensal ou financeiro_despesas_por_categoria.',
      esquema: z
        .object({
          de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Data inicial AAAA-MM-DD (padrão: 30 dias atrás).'),
          ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Data final AAAA-MM-DD (padrão: hoje).'),
          busca: z.string().trim().max(80).optional().describe('Texto na descrição (ex.: "ifood").'),
          tipo: z.enum(['receita', 'despesa', 'transferencia_interna', 'pagamento_fatura']).optional(),
          categoria: z.string().trim().max(40).optional().describe('Nome da categoria (ex.: "Alimentação").'),
          limite: z.number().int().min(1).max(50).optional(),
        })
        .strict(),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const esc = this.escopo(ctx);
        let categoriaId: string | undefined;
        if (e.categoria) {
          const cats = await this.fin.categorias(esc);
          const alvo = e.categoria.toLowerCase();
          categoriaId = cats.find((c) => c.nome.toLowerCase() === alvo)?.id;
          if (!categoriaId && /^n[aã]o categoriz/.test(alvo)) categoriaId = 'nenhuma';
          if (!categoriaId) throw new ErroFerramenta(`Categoria desconhecida. Use uma destas: ${cats.map((c) => c.nome).join(', ')}.`);
        }
        const hoje = new Date();
        const de = e.de ?? new Date(hoje.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
        const r = await this.fin.transacoes(esc, {
          de: `${de}T00:00:00-03:00`,
          ate: e.ate ? `${e.ate}T23:59:59-03:00` : undefined,
          busca: e.busca,
          tipo: e.tipo,
          categoriaId,
          porPagina: e.limite ?? 30,
        });
        const linhas = r.transacoes.map(
          (t) =>
            `- ${t.data.slice(0, 10)} · ${brl(t.valor)} · ${t.descricao} · ${t.categoria?.nome ?? 'Não categorizada'} · ${t.tipo}${t.status === 'pendente' ? ' (pendente)' : ''} · ${t.conta.nome}`,
        );
        return {
          conteudo: `${cab}\nPeríodo: ${de} a ${e.ate ?? 'hoje'}. Encontradas: ${r.total} (mostrando ${linhas.length}). Valores negativos = saídas.\n${linhas.join('\n') || 'Nenhuma movimentação.'}`,
        };
      },
    });
  }

  private resumoMensal() {
    return definirFerramenta({
      nome: 'financeiro_resumo_mensal',
      descricao:
        'Receitas, despesas e resultado de um mês (observados), mais indicadores estimados: despesas recorrentes, comprometimento de renda, capacidade de economia, evolução de gastos e série de 12 meses.',
      esquema: z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('AAAA-MM (padrão: mês atual).') }).strict(),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const r = await this.fin.resumo(this.escopo(ctx), e.mes);
        const o = r.observado;
        const s = r.estimado;
        return {
          conteudo: [
            cab,
            `Mês ${r.mes} (observado, só confirmadas): receitas ${brl(o.receitas)}, despesas ${brl(o.despesas)}, resultado ${brl(o.resultado)} (${o.quantidade} movimentações).`,
            `Pendentes: receitas ${brl(o.pendentes.receitas)}, despesas ${brl(o.pendentes.despesas)}.`,
            `Transferências entre contas próprias e pagamentos de fatura não entram em receita/despesa.`,
            `Estimado: despesas recorrentes ${brl(s.despesasRecorrentesMensais)}/mês; receita média 3 meses ${brl(s.receitaMedia3m)}; comprometimento ${pct(s.comprometimentoRenda)}; capacidade de economia ${brl(s.capacidadeEconomiaMensal)}/mês; evolução das despesas ${pct(s.evolucaoDespesas)} (base: ${s.mesesComHistorico} mês(es)).`,
            `Série: ${r.serie.map((m) => `${m.mes} rec ${brl(m.receitas)} desp ${brl(m.despesas)}`).join('; ')}.`,
          ].join('\n'),
        };
      },
    });
  }

  private despesasPorCategoria() {
    return definirFerramenta({
      nome: 'financeiro_despesas_por_categoria',
      descricao: 'Total de despesas por categoria nos últimos N meses (inclui o mês atual).',
      esquema: z.object({ meses: z.number().int().min(1).max(12).optional().describe('Padrão: 3.') }).strict(),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const r = await this.fin.gastosPorCategoria(this.escopo(ctx), e.meses ?? 3);
        return {
          conteudo: `${cab}\nDe ${r.de} a ${r.ate} (observado):\n${r.categorias.map((c) => `- ${c.nome}: ${brl(c.total)}`).join('\n') || 'Sem despesas.'}`,
        };
      },
    });
  }

  private recorrencias() {
    return definirFerramenta({
      nome: 'financeiro_recorrencias',
      descricao: 'Assinaturas, contas mensais, parcelas e receitas recorrentes detectadas, com critério e próxima data prevista.',
      esquema: z.object({}),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (_e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const rs = await this.fin.recorrencias(this.escopo(ctx));
        const linhas = rs.map(
          (r) =>
            `- ${r.descricao} · ${r.tipo} · ${brl(r.valorMedio)} a cada ${r.periodicidadeDias} dias · próxima ~${r.proximaPrevista.slice(0, 10)} · ${r.ocorrencias} ocorrências · confiança ${pct(r.confianca)}`,
        );
        return { conteudo: `${cab}\nRecorrências (estimado a partir do histórico):\n${linhas.join('\n') || 'Nenhuma recorrência detectada com critério suficiente.'}` };
      },
    });
  }

  private projecao() {
    return definirFerramenta({
      nome: 'financeiro_projecao',
      descricao: 'Projeção do saldo em 7, 15, 30 e 90 dias com premissas e nível de confiança (estimativa, não garantia).',
      esquema: z.object({}),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (_e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const ps = await this.fin.projecoes(this.escopo(ctx));
        if (!ps.length) return { conteudo: `${cab}\nAinda não há projeção (sincronize primeiro).` };
        const linhas = ps.map(
          (p) =>
            `- ${p.horizonteDias} dias: ${brl(p.saldoProjetado)} (de ${brl(p.saldoInicial)}; +${brl(p.entradasPrevistas)} entradas previstas, −${brl(p.saidasRecorrentes)} recorrentes, −${brl(p.saidasVariaveis)} variáveis, −${brl(p.faturasAVencer)} faturas) · confiança ${pct(p.confianca)}`,
        );
        return { conteudo: `${cab}\nProjeções (estimado):\n${linhas.join('\n')}\nPremissas: ${ps[0].premissas.join(' ')}` };
      },
    });
  }

  private patrimonio() {
    return definirFerramenta({
      nome: 'financeiro_patrimonio',
      descricao: 'Patrimônio financeiro: contas + investimentos − faturas em aberto, lista de investimentos e evolução histórica.',
      esquema: z.object({}),
      risco: 'leitura',
      permissao: 'ia.usar',
      dadosExternos: true,
      cache: CACHE,
      executar: async (_e, ctx) => {
        const cab = await this.cabecalho(ctx);
        const p = await this.fin.patrimonio(this.escopo(ctx));
        const o = p.observado;
        const hist = p.historico;
        const evol =
          hist.length >= 2
            ? `Evolução: ${hist[0].data} ${brl(hist[0].patrimonio)} → ${hist[hist.length - 1].data} ${brl(hist[hist.length - 1].patrimonio)}.`
            : 'Ainda sem histórico suficiente para evolução.';
        return {
          conteudo: [
            cab,
            `Patrimônio financeiro (observado): ${brl(o.patrimonio)} = contas ${brl(o.saldoContas)} + investimentos ${brl(o.investimentos)} − faturas ${brl(o.obrigacoes)}.`,
            p.investimentos.length
              ? `Investimentos:\n${p.investimentos.slice(0, 20).map((i) => `- ${i.nome} (${i.tipo}) ${brl(i.saldo)}`).join('\n')}`
              : 'Nenhum investimento disponibilizado pelo provedor.',
            evol,
          ].join('\n'),
        };
      },
    });
  }

  private criarMeta() {
    return definirFerramenta({
      nome: 'financeiro_criar_meta',
      nivel: 'especializada',
      descricao:
        'Cria uma meta financeira (juntar um valor) ou um orçamento mensal para uma categoria no Financeiro do Oracle. É planejamento interno: não move dinheiro. ' +
        'O usuário precisa aprovar, e o nível de autonomia financeira dele precisa ser "Organização".',
      esquema: z
        .object({
          tipo: z.enum(['meta', 'orcamento']),
          titulo: z.string().trim().min(2).max(120),
          valorAlvo: z.number().positive().max(1_000_000_000).describe('Em reais.'),
          prazo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('AAAA-MM-DD (metas).'),
          categoria: z.string().trim().max(40).optional().describe('Nome da categoria (obrigatório para orçamento).'),
        })
        .strict(),
      risco: 'escrita_interna',
      permissao: 'ia.usar',
      resumir: (e) =>
        e.tipo === 'orcamento'
          ? `Criar orçamento mensal "${e.titulo}" de ${brl(e.valorAlvo)} para ${e.categoria ?? 'categoria'} no Financeiro.`
          : `Criar meta financeira "${e.titulo}" de ${brl(e.valorAlvo)}${e.prazo ? ` até ${e.prazo}` : ''} no Financeiro.`,
      executar: async (e, ctx) => {
        const esc = this.escopo(ctx);
        const prefs = await this.fin.preferencias(esc);
        if (prefs.nivelAutonomia !== 'organizacao') {
          throw new ErroFerramenta(
            'O nível de autonomia financeira do usuário é "Observação": o Oracle só consulta e analisa. Para criar metas, ele precisa mudar para "Organização" em Financeiro > Configurações. Explique isso.',
          );
        }
        let categoriaId: string | null = null;
        if (e.categoria) {
          const cats = await this.fin.categorias(esc);
          categoriaId = cats.find((c) => c.nome.toLowerCase() === e.categoria!.toLowerCase())?.id ?? null;
          if (!categoriaId) throw new ErroFerramenta(`Categoria desconhecida. Use uma destas: ${cats.map((c) => c.nome).join(', ')}.`);
        }
        const m = await this.fin.criarMeta(esc, {
          tipo: e.tipo,
          titulo: e.titulo,
          valorAlvo: e.valorAlvo,
          prazo: e.prazo ?? null,
          categoriaId,
        });
        return { conteudo: `${e.tipo === 'orcamento' ? 'Orçamento' : 'Meta'} criado(a) no Financeiro (id ${m.id}).` };
      },
    });
  }
}
