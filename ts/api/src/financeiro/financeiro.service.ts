// Consultas e operações do Financeiro, sempre no escopo do titular
// (empresaId + usuarioId do JWT). Respostas em reais com 2 casas; cada bloco
// diz se o número é observado (extrato) ou estimado (cálculo).
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { CryptoService } from '@/ai/crypto';
import { AuditoriaFinanceiraService } from './auditoria-financeira.service';
import { AnaliseFinanceiraService, type Escopo } from './analise.service';
import { hashIdExterno, SincronizacaoFinanceiraService } from './sincronizacao.service';
import { ErroProvedor, PROVEDOR_FINANCEIRO, type ProvedorFinanceiro } from './provedores/provedor-financeiro';
import {
  centavosParaDecimal,
  centavosParaReais,
  chaveDescricao,
  DIA_MS,
  FUSO_PADRAO,
  mesAnterior,
  mesLocal,
  paraCentavos,
} from './motor/comum';
import { CATEGORIA } from './motor/categorizacao';
import { resumoDoMes, serieMensal, mensalEquivalente } from './motor/indicadores';
import { calcularAlertas, recorrenciasNovasParaAlerta, type AlertaFinanceiro } from './motor/alertas';
import type { Projecao } from './motor/projecao';
import type { StatusConexao } from './tipos';

/** Tela aberta com dado mais velho que isto sugere sincronizar. */
export const HORAS_SUGERIR_SINCRONIZACAO = 6;
/** O Alfred avisa que o dado pode estar velho a partir disto. */
export const HORAS_DADO_VELHO = 12;

const reais = centavosParaReais;
const dec = (v: { toString(): string } | null | undefined) => (v == null ? null : reais(paraCentavos(v)));

export interface FiltroTransacoes {
  de?: string;
  ate?: string;
  contaId?: string;
  categoriaId?: string;
  tipo?: string;
  valorMin?: number;
  valorMax?: number;
  busca?: string;
  status?: string;
  pagina?: number;
  porPagina?: number;
}

@Injectable()
export class FinanceiroService {
  private readonly logger = new Logger(FinanceiroService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService,
    private readonly auditoria: AuditoriaFinanceiraService,
    private readonly analise: AnaliseFinanceiraService,
    private readonly sync: SincronizacaoFinanceiraService,
    @Inject(PROVEDOR_FINANCEIRO) private readonly provedor: ProvedorFinanceiro,
  ) {}

  // ------------------------------------------------------------ conexões

  /**
   * PLUGGY_ITEM_ID (vírgulas) entra como conexão do DONO da organização na
   * primeira consulta, se ele ainda não tiver nenhuma. Nunca para membros.
   */
  private async semearDoAmbiente(e: Escopo, role: string): Promise<void> {
    if (role !== 'owner') return;
    const ids = (this.config.get<string>('PLUGGY_ITEM_ID') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length) return;
    const ja = await this.prisma.conexaoFinanceira.count({ where: { usuarioId: e.usuarioId } });
    if (ja) return;
    for (const id of ids) {
      if (!/^[\w-]{8,64}$/.test(id)) continue;
      await this.prisma.conexaoFinanceira
        .create({
          data: {
            empresaId: e.empresaId,
            usuarioId: e.usuarioId,
            provedor: 'pluggy',
            idExternoCifrado: this.crypto.encrypt(id),
            idExternoHash: hashIdExterno('pluggy', id),
          },
        })
        .catch(() => undefined);
    }
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'conexao_adicionada', { origem: 'ambiente', quantidade: ids.length });
  }

  async status(e: Escopo, role: string) {
    await this.semearDoAmbiente(e, role);
    const conexoes = await this.listarConexoes(e);
    const ultima = conexoes
      .map((c) => c.ultimaSincronizacao)
      .filter((d): d is string => !!d)
      .sort()
      .at(0);
    const idadeH = ultima ? (Date.now() - new Date(ultima).getTime()) / 3_600_000 : null;
    return {
      configurado: this.provedor.configurado(),
      provedor: 'Meu Pluggy',
      conexoes,
      /** A sincronização mais ANTIGA entre as conexões (o dado mais velho mostrado). */
      sincronizadoEm: ultima ?? null,
      sugerirSincronizacao:
        conexoes.length > 0 && (idadeH === null || idadeH > HORAS_SUGERIR_SINCRONIZACAO) && !conexoes.some((c) => c.sincronizando),
      desatualizado: idadeH !== null && idadeH > HORAS_DADO_VELHO,
    };
  }

  async listarConexoes(e: Escopo) {
    const linhas = await this.prisma.conexaoFinanceira.findMany({
      where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
      orderBy: { criadoEm: 'asc' },
      include: { _count: { select: { contas: true } } },
    });
    return linhas.map((c) => ({
      id: c.id,
      provedor: c.provedor,
      nomeInstituicao: c.nomeInstituicao,
      status: c.status as StatusConexao,
      sincronizando: this.sync.emSincronizacao(c.id) || c.status === 'sincronizando',
      mensagem: c.ultimoErro,
      consentimentoExpiraEm: c.consentimentoExpiraEm?.toISOString() ?? null,
      atualizadoNoProvedor: c.atualizadoNoProvedor?.toISOString() ?? null,
      ultimaSincronizacao: c.ultimaSincronizacao?.toISOString() ?? null,
      contas: c._count.contas,
      criadoEm: c.criadoEm.toISOString(),
    }));
  }

  async adicionarConexao(e: Escopo, itemIdBruto: string) {
    const itemId = itemIdBruto.trim();
    if (!/^[\w-]{8,64}$/.test(itemId)) throw new BadRequestException('Item ID inválido. Copie o id do item no Demo do dashboard da Pluggy.');
    const hash = hashIdExterno('pluggy', itemId);
    if (await this.prisma.conexaoFinanceira.findFirst({ where: { usuarioId: e.usuarioId, idExternoHash: hash } })) {
      throw new ConflictException('Este item já está conectado.');
    }
    // Valida antes de gravar: credenciais do Oracle e existência do item.
    let nome: string | null = null;
    try {
      nome = (await this.provedor.obterConexao(itemId)).nomeInstituicao;
    } catch (err) {
      if (err instanceof ErroProvedor) throw new BadRequestException(err.message);
      throw err;
    }
    const c = await this.prisma.conexaoFinanceira.create({
      data: {
        empresaId: e.empresaId,
        usuarioId: e.usuarioId,
        provedor: 'pluggy',
        idExternoCifrado: this.crypto.encrypt(itemId),
        idExternoHash: hash,
        nomeInstituicao: nome,
      },
    });
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'conexao_adicionada', { origem: 'interface' }, c.id);
    return { id: c.id };
  }

  /** Remove a conexão e TODOS os dados dela no Oracle (contas, transações...). */
  async removerConexao(e: Escopo, id: string) {
    const c = await this.prisma.conexaoFinanceira.findFirst({ where: { id, usuarioId: e.usuarioId, empresaId: e.empresaId } });
    if (!c) throw new NotFoundException('Conexão não encontrada.');
    await this.prisma.conexaoFinanceira.delete({ where: { id } });
    await this.analise.recalcular(e);
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'conexao_removida', {}, id);
    return { ok: true };
  }

  async sincronizar(e: Escopo, id?: string) {
    if (id) {
      const c = await this.prisma.conexaoFinanceira.findFirst({ where: { id, usuarioId: e.usuarioId, empresaId: e.empresaId } });
      if (!c) throw new NotFoundException('Conexão não encontrada.');
      const r = await this.sync.sincronizar(e, id);
      return { resultados: [this.semRecorrencias(r)] };
    }
    const rs = await this.sync.sincronizarTodas(e);
    return { resultados: rs.map((r) => this.semRecorrencias(r)) };
  }

  private semRecorrencias<T extends { recorrenciasNovas: unknown[] }>(r: T) {
    const { recorrenciasNovas, ...resto } = r;
    return { ...resto, recorrenciasNovas: recorrenciasNovas.length };
  }

  // ------------------------------------------------------------ contas

  async contas(e: Escopo) {
    const linhas = await this.prisma.contaFinanceira.findMany({
      where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
      include: {
        conexao: { select: { id: true, nomeInstituicao: true, status: true, ultimaSincronizacao: true } },
        faturas: { orderBy: { vencimento: 'desc' }, take: 6 },
      },
      orderBy: [{ tipo: 'asc' }, { nome: 'asc' }],
    });
    return linhas.map((c) => {
      const credito = (c.dadosCredito ?? null) as Record<string, number | string> | null;
      return {
        id: c.id,
        nome: c.nome,
        tipo: c.tipo,
        moeda: c.moeda,
        saldo: dec(c.saldo),
        numeroMascarado: c.numeroMascarado,
        instituicao: c.conexao.nomeInstituicao,
        conexaoId: c.conexao.id,
        conexaoStatus: c.conexao.status,
        ultimaSincronizacao: c.conexao.ultimaSincronizacao?.toISOString() ?? null,
        credito: credito
          ? {
              limite: typeof credito.limiteCentavos === 'number' ? reais(credito.limiteCentavos) : null,
              limiteDisponivel: typeof credito.limiteDisponivelCentavos === 'number' ? reais(credito.limiteDisponivelCentavos) : null,
              fechamento: (credito.fechamento as string) ?? null,
              vencimento: (credito.vencimento as string) ?? null,
              pagamentoMinimo:
                typeof credito.pagamentoMinimoCentavos === 'number' ? reais(credito.pagamentoMinimoCentavos) : null,
            }
          : null,
        faturas: c.faturas.map((f) => ({
          id: f.id,
          vencimento: f.vencimento.toISOString(),
          total: dec(f.total),
          minimo: dec(f.minimo),
        })),
      };
    });
  }

  // ------------------------------------------------------------ transações

  async transacoes(e: Escopo, f: FiltroTransacoes) {
    const porPagina = Math.min(200, Math.max(1, f.porPagina ?? 50));
    const pagina = Math.max(1, f.pagina ?? 1);
    const where: Prisma.TransacaoFinanceiraWhereInput = {
      usuarioId: e.usuarioId,
      empresaId: e.empresaId,
      status: f.status === 'removida' ? 'removida' : f.status === 'pendente' ? 'pendente' : { not: 'removida' },
    };
    if (f.de || f.ate) where.data = { ...(f.de ? { gte: new Date(f.de) } : {}), ...(f.ate ? { lte: new Date(f.ate) } : {}) };
    if (f.contaId) where.contaId = f.contaId;
    if (f.categoriaId === 'nenhuma') where.categoriaId = null;
    else if (f.categoriaId) where.categoriaId = f.categoriaId;
    if (f.tipo && ['receita', 'despesa', 'transferencia_interna', 'pagamento_fatura'].includes(f.tipo)) {
      where.tipo = f.tipo as Prisma.TransacaoFinanceiraWhereInput['tipo'];
    }
    if (f.busca?.trim()) where.descricao = { contains: f.busca.trim(), mode: 'insensitive' };
    // Filtro de valor no valor absoluto (o titular pensa em "gastos acima de R$ 100").
    if (f.valorMin != null || f.valorMax != null) {
      const min = f.valorMin ?? 0;
      const max = f.valorMax;
      const faixa = (sinal: 1 | -1): Prisma.DecimalFilter =>
        sinal === 1
          ? { gte: centavosParaDecimal(min * 100), ...(max != null ? { lte: centavosParaDecimal(max * 100) } : {}) }
          : { lte: centavosParaDecimal(-min * 100), ...(max != null ? { gte: centavosParaDecimal(-max * 100) } : {}) };
      where.OR = [{ valor: faixa(1) }, { valor: faixa(-1) }];
    }
    const [total, linhas] = await Promise.all([
      this.prisma.transacaoFinanceira.count({ where }),
      this.prisma.transacaoFinanceira.findMany({
        where,
        orderBy: [{ data: 'desc' }, { id: 'asc' }],
        skip: (pagina - 1) * porPagina,
        take: porPagina,
        include: {
          conta: { select: { id: true, nome: true, tipo: true, conexao: { select: { nomeInstituicao: true } } } },
          categoria: { select: { id: true, nome: true } },
        },
      }),
    ]);
    return {
      total,
      pagina,
      porPagina,
      transacoes: linhas.map((t) => ({
        id: t.id,
        descricao: t.descricao,
        valor: dec(t.valor),
        moeda: t.moeda,
        data: t.data.toISOString(),
        tipo: t.tipo,
        status: t.status,
        conta: { id: t.conta.id, nome: t.conta.nome, tipo: t.conta.tipo },
        instituicao: t.conta.conexao.nomeInstituicao,
        categoria: t.categoria ? { id: t.categoria.id, nome: t.categoria.nome } : null,
        categoriaOrigem: t.categoriaOrigem,
        confianca: t.confianca,
        parcela: t.parcela,
        totalParcelas: t.totalParcelas,
      })),
    };
  }

  /**
   * Correção manual de categoria. Vira regra aprendida para a mesma
   * descrição; `aplicarSemelhantes` corrige também as já gravadas (exceto
   * as que o titular escolheu à mão).
   */
  async alterarCategoria(e: Escopo, id: string, categoriaId: string | null, aplicarSemelhantes: boolean) {
    const t = await this.prisma.transacaoFinanceira.findFirst({
      where: { id, usuarioId: e.usuarioId, empresaId: e.empresaId },
      include: { conta: { select: { tipo: true } } },
    });
    if (!t) throw new NotFoundException('Movimentação não encontrada.');
    if (categoriaId) await this.categoriaVisivel(e, categoriaId);

    const tipoNovo = (valor: number, contaTipo: string) =>
      categoriaId === CATEGORIA.transferencias
        ? 'transferencia_interna'
        : contaTipo === 'cartao_credito'
          ? 'despesa'
          : valor >= 0
            ? 'receita'
            : 'despesa';

    await this.prisma.transacaoFinanceira.update({
      where: { id },
      data: {
        categoriaId,
        categoriaOrigem: 'manual',
        confianca: 1,
        tipo:
          categoriaId === CATEGORIA.transferencias || t.tipo === 'transferencia_interna'
            ? tipoNovo(paraCentavos(t.valor), t.conta.tipo)
            : t.tipo,
      },
    });

    let semelhantes = 0;
    const chave = chaveDescricao(t.descricaoNormalizada);
    if (chave && categoriaId) {
      await this.prisma.regraCategoriaFinanceira.upsert({
        where: { usuarioId_padrao: { usuarioId: e.usuarioId, padrao: chave } },
        create: { empresaId: e.empresaId, usuarioId: e.usuarioId, padrao: chave, categoriaId },
        update: { categoriaId },
      });
      if (aplicarSemelhantes) {
        const candidatas = await this.prisma.transacaoFinanceira.findMany({
          where: { usuarioId: e.usuarioId, id: { not: id }, categoriaOrigem: { not: 'manual' } },
          select: { id: true, descricaoNormalizada: true },
        });
        const alvo = candidatas.filter((c) => chaveDescricao(c.descricaoNormalizada) === chave).map((c) => c.id);
        if (alvo.length) {
          const r = await this.prisma.transacaoFinanceira.updateMany({
            where: { id: { in: alvo } },
            data: { categoriaId, categoriaOrigem: 'regra', confianca: 0.95 },
          });
          semelhantes = r.count;
        }
      }
    } else if (chave && !categoriaId) {
      await this.prisma.regraCategoriaFinanceira.deleteMany({ where: { usuarioId: e.usuarioId, padrao: chave } });
    }
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'categoria_alterada', { semelhantes });
    await this.analise.recalcular(e);
    return { ok: true, semelhantes };
  }

  // ------------------------------------------------------------ categorias

  private async categoriaVisivel(e: Escopo, categoriaId: string) {
    const c = await this.prisma.categoriaFinanceira.findFirst({
      where: { id: categoriaId, OR: [{ usuarioId: null }, { usuarioId: e.usuarioId }] },
    });
    if (!c) throw new BadRequestException('Categoria inválida.');
    return c;
  }

  async categorias(e: Escopo) {
    const linhas = await this.prisma.categoriaFinanceira.findMany({
      where: { OR: [{ usuarioId: null }, { usuarioId: e.usuarioId }] },
      orderBy: [{ personalizada: 'asc' }, { nome: 'asc' }],
    });
    return linhas.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, paiId: c.paiId, origem: c.origem, personalizada: c.personalizada }));
  }

  async criarCategoria(e: Escopo, nome: string, tipo: string, paiId?: string) {
    if (paiId) await this.categoriaVisivel(e, paiId);
    const existe = await this.prisma.categoriaFinanceira.findFirst({
      where: { nome: { equals: nome.trim(), mode: 'insensitive' }, OR: [{ usuarioId: null }, { usuarioId: e.usuarioId }] },
    });
    if (existe) throw new ConflictException('Já existe uma categoria com esse nome.');
    const c = await this.prisma.categoriaFinanceira.create({
      data: {
        empresaId: e.empresaId,
        usuarioId: e.usuarioId,
        nome: nome.trim(),
        tipo,
        paiId: paiId ?? null,
        origem: 'usuario',
        personalizada: true,
      },
    });
    return { id: c.id };
  }

  private async nomesCategorias(e: Escopo): Promise<Map<string, string>> {
    return new Map((await this.categorias(e)).map((c) => [c.id, c.nome]));
  }

  // ------------------------------------------------------------ análise

  async resumo(e: Escopo, mes?: string) {
    const hoje = new Date();
    const alvo = mes && /^\d{4}-\d{2}$/.test(mes) ? mes : mesLocal(hoje);
    const [tx, ind, nomes, rec] = await Promise.all([
      this.analise.transacoesMotor(e.usuarioId),
      this.analise.indicadores(e.usuarioId, hoje),
      this.nomesCategorias(e),
      this.analise.recorrencias(e.usuarioId),
    ]);
    const doMes = resumoDoMes(tx, alvo);
    const serie = serieMensal(tx, mesLocal(hoje), 12);
    const nomeCat = (id: string | null) => (id ? nomes.get(id) ?? 'Outra' : 'Não categorizada');
    return {
      mes: alvo,
      observado: {
        receitas: reais(doMes.receitas),
        despesas: reais(doMes.despesas),
        resultado: reais(doMes.resultado),
        pendentes: { receitas: reais(doMes.pendentes.receitas), despesas: reais(doMes.pendentes.despesas) },
        quantidade: doMes.quantidade,
        porCategoria: doMes.porCategoria.map((c) => ({
          categoriaId: c.categoriaId,
          nome: nomeCat(c.categoriaId),
          total: reais(c.total),
          quantidade: c.quantidade,
        })),
        saldoConsolidado: reais(ind.saldoConsolidado),
        obrigacoes: reais(ind.obrigacoes),
        investimentos: reais(ind.investimentos),
        patrimonio: reais(ind.patrimonio),
      },
      estimado: {
        despesasRecorrentesMensais: reais(ind.despesasRecorrentesMensais),
        receitaMedia3m: reais(ind.receitaMedia3m),
        comprometimentoRenda: ind.comprometimentoRenda,
        capacidadeEconomiaMensal: reais(ind.capacidadeEconomiaMensal),
        evolucaoDespesas: ind.evolucaoDespesas,
        mesesComHistorico: ind.mesesComHistorico,
        recorrencias: rec.length,
      },
      serie: serie.map((m) => ({ mes: m.mes, receitas: reais(m.receitas), despesas: reais(m.despesas), resultado: reais(m.resultado) })),
    };
  }

  async gastosPorCategoria(e: Escopo, meses = 3) {
    const hoje = new Date();
    const [tx, nomes] = await Promise.all([this.analise.transacoesMotor(e.usuarioId), this.nomesCategorias(e)]);
    const atual = mesLocal(hoje);
    const lista = serieMensal(tx, atual, Math.min(12, Math.max(1, meses)));
    const totais = new Map<string | null, number>();
    for (const m of lista) for (const c of m.porCategoria) totais.set(c.categoriaId, (totais.get(c.categoriaId) ?? 0) + c.total);
    return {
      de: lista[0].mes,
      ate: atual,
      categorias: [...totais.entries()]
        .map(([id, total]) => ({ categoriaId: id, nome: id ? nomes.get(id) ?? 'Outra' : 'Não categorizada', total: reais(total) }))
        .sort((a, b) => b.total - a.total),
    };
  }

  async recorrencias(e: Escopo) {
    const [rec, nomes] = await Promise.all([this.analise.recorrencias(e.usuarioId), this.nomesCategorias(e)]);
    return rec
      .map((r) => ({
        chave: r.chave,
        descricao: r.descricao,
        categoria: r.categoriaId ? nomes.get(r.categoriaId) ?? null : null,
        tipo: r.tipo,
        valorMedio: reais(r.valorMedioCentavos),
        mensalEquivalente: r.valorMedioCentavos < 0 ? reais(mensalEquivalente(r)) : null,
        periodicidadeDias: r.periodicidadeDias,
        ultimaOcorrencia: r.ultimaOcorrencia.toISOString(),
        proximaPrevista: r.proximaPrevista.toISOString(),
        ocorrencias: r.ocorrencias,
        confianca: r.confianca,
        criterios: r.criterios,
      }))
      .sort((a, b) => a.valorMedio - b.valorMedio);
  }

  async patrimonio(e: Escopo) {
    const [pos, invest, historico] = await Promise.all([
      this.analise.posicao(e.usuarioId),
      this.prisma.investimentoFinanceiro.findMany({
        where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
        include: { conexao: { select: { nomeInstituicao: true } } },
        orderBy: { saldo: 'desc' },
      }),
      this.prisma.snapshotFinanceiro.findMany({
        where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
        orderBy: { data: 'asc' },
        take: 400,
      }),
    ]);
    return {
      observado: {
        saldoContas: reais(pos.saldoContas),
        investimentos: reais(pos.investimentos),
        obrigacoes: reais(pos.obrigacoes),
        patrimonio: reais(pos.saldoContas + pos.investimentos - pos.obrigacoes),
      },
      investimentos: invest.map((i) => ({
        id: i.id,
        nome: i.nome,
        tipo: i.tipo,
        subtipo: i.subtipo,
        saldo: dec(i.saldo),
        moeda: i.moeda,
        instituicao: i.conexao.nomeInstituicao,
        dataReferencia: i.dataReferencia?.toISOString() ?? null,
      })),
      obrigacoes: pos.faturas.map((f) => ({ conta: f.conta, vencimento: f.vencimento.toISOString(), total: reais(f.totalCentavos) })),
      historico: historico.map((s) => ({
        data: s.data.toISOString().slice(0, 10),
        patrimonio: dec(s.patrimonio),
        saldoContas: dec(s.saldoConsolidado),
        investimentos: dec(s.investimentos),
        obrigacoes: dec(s.obrigacoes),
      })),
    };
  }

  async projecoes(e: Escopo) {
    const linhas = await this.prisma.projecaoFinanceira.findMany({
      where: { usuarioId: e.usuarioId, empresaId: e.empresaId },
      orderBy: { horizonteDias: 'asc' },
    });
    return linhas.map((p) => {
      const extra = (p.premissas ?? {}) as Record<string, unknown>;
      return {
        horizonteDias: p.horizonteDias,
        saldoInicial: dec(p.saldoInicial),
        saldoProjetado: dec(p.saldoProjetado),
        entradasPrevistas: reais(Number(extra.entradasPrevistas ?? 0)),
        saidasRecorrentes: reais(Number(extra.saidasRecorrentes ?? 0)),
        saidasVariaveis: reais(Number(extra.saidasVariaveis ?? 0)),
        faturasAVencer: reais(Number(extra.faturasAVencer ?? 0)),
        premissas: (extra.premissas as string[]) ?? [],
        confianca: p.confianca,
        geradaEm: p.geradaEm.toISOString(),
        natureza: 'estimado' as const,
      };
    });
  }

  async alertas(e: Escopo): Promise<AlertaFinanceiro[]> {
    const hoje = new Date();
    const [conexoes, pos, tx, prefs, nomes, projs] = await Promise.all([
      this.prisma.conexaoFinanceira.findMany({ where: { usuarioId: e.usuarioId, empresaId: e.empresaId } }),
      this.analise.posicao(e.usuarioId),
      this.analise.transacoesMotor(e.usuarioId),
      this.preferencias(e),
      this.nomesCategorias(e),
      this.prisma.projecaoFinanceira.findMany({ where: { usuarioId: e.usuarioId } }),
    ]);
    if (!conexoes.length) return [];
    const atual = mesLocal(hoje);
    const fechados = serieMensal(tx, mesAnterior(atual), 3).filter((m) => m.quantidade > 0);
    const media = new Map<string | null, number>();
    for (const m of fechados) for (const c of m.porCategoria) media.set(c.categoriaId, (media.get(c.categoriaId) ?? 0) + c.total / fechados.length);
    const novasDesde = new Date(hoje.getTime() - 7 * DIA_MS);
    const [recNovas, maisAntiga] = await Promise.all([
      this.prisma.recorrenciaFinanceira.findMany({ where: { usuarioId: e.usuarioId, criadoEm: { gte: novasDesde } } }),
      this.prisma.recorrenciaFinanceira.findFirst({ where: { usuarioId: e.usuarioId }, orderBy: { criadoEm: 'asc' }, select: { criadoEm: true } }),
    ]);
    // O lote da primeira análise não é "novo": só o que surgiu depois dele.
    const primeira = maisAntiga?.criadoEm.getTime() ?? Infinity;
    return calcularAlertas({
      hoje,
      conexoes: conexoes.map((c) => ({
        id: c.id,
        nome: c.nomeInstituicao ?? 'Banco',
        status: c.status as StatusConexao,
        consentimentoExpiraEm: c.consentimentoExpiraEm,
        ultimaSincronizacao: c.ultimaSincronizacao,
      })),
      faturas: pos.faturas,
      projecoes: projs.map(
        (p): Projecao => ({
          horizonteDias: p.horizonteDias,
          saldoInicial: paraCentavos(p.saldoInicial),
          saldoProjetado: paraCentavos(p.saldoProjetado),
          entradasPrevistas: 0,
          saidasRecorrentes: 0,
          saidasVariaveis: 0,
          faturasAVencer: 0,
          confianca: p.confianca,
          premissas: [],
        }),
      ),
      limiteSaldoCentavos: Math.round(prefs.limiteAlertaSaldo * 100),
      mesAtual: resumoDoMes(tx, atual),
      mediaCategorias: media,
      nomesCategorias: nomes,
      recorrenciasNovas: recorrenciasNovasParaAlerta(
        recNovas.map((r) => ({ chave: r.chave, descricao: r.descricao, valorCentavos: paraCentavos(r.valorMedio), criadoEm: r.criadoEm })),
        primeira,
      ),
    });
  }

  // ------------------------------------------------------------ metas

  async metas(e: Escopo) {
    const [linhas, tx] = await Promise.all([
      this.prisma.metaFinanceira.findMany({ where: { usuarioId: e.usuarioId, empresaId: e.empresaId }, orderBy: { criadoEm: 'asc' } }),
      this.analise.transacoesMotor(e.usuarioId, 40),
    ]);
    const doMes = resumoDoMes(tx, mesLocal(new Date()));
    const pos = await this.analise.posicao(e.usuarioId);
    return linhas.map((m) => {
      const alvo = paraCentavos(m.valorAlvo);
      const atual =
        m.tipo === 'orcamento'
          ? doMes.porCategoria.find((c) => c.categoriaId === m.categoriaId)?.total ?? 0
          : pos.saldoContas + pos.investimentos;
      return {
        id: m.id,
        tipo: m.tipo,
        titulo: m.titulo,
        valorAlvo: reais(alvo),
        prazo: m.prazo?.toISOString() ?? null,
        categoriaId: m.categoriaId,
        atual: reais(atual),
        progresso: alvo > 0 ? Math.round((atual / alvo) * 1000) / 1000 : null,
        natureza: 'observado' as const,
      };
    });
  }

  async criarMeta(e: Escopo, d: { tipo: string; titulo: string; valorAlvo: number; prazo?: string | null; categoriaId?: string | null }) {
    if (d.tipo === 'orcamento' && !d.categoriaId) throw new BadRequestException('Orçamento precisa de uma categoria.');
    if (d.categoriaId) await this.categoriaVisivel(e, d.categoriaId);
    const m = await this.prisma.metaFinanceira.create({
      data: {
        empresaId: e.empresaId,
        usuarioId: e.usuarioId,
        tipo: d.tipo,
        titulo: d.titulo.trim().slice(0, 160),
        valorAlvo: centavosParaDecimal(Math.round(d.valorAlvo * 100)),
        prazo: d.prazo ? new Date(d.prazo) : null,
        categoriaId: d.categoriaId ?? null,
      },
    });
    return { id: m.id };
  }

  async atualizarMeta(e: Escopo, id: string, d: { titulo?: string; valorAlvo?: number; prazo?: string | null }) {
    const m = await this.prisma.metaFinanceira.findFirst({ where: { id, usuarioId: e.usuarioId, empresaId: e.empresaId } });
    if (!m) throw new NotFoundException('Meta não encontrada.');
    await this.prisma.metaFinanceira.update({
      where: { id },
      data: {
        ...(d.titulo ? { titulo: d.titulo.trim().slice(0, 160) } : {}),
        ...(d.valorAlvo != null ? { valorAlvo: centavosParaDecimal(Math.round(d.valorAlvo * 100)) } : {}),
        ...(d.prazo !== undefined ? { prazo: d.prazo ? new Date(d.prazo) : null } : {}),
      },
    });
    return { ok: true };
  }

  async removerMeta(e: Escopo, id: string) {
    const r = await this.prisma.metaFinanceira.deleteMany({ where: { id, usuarioId: e.usuarioId, empresaId: e.empresaId } });
    if (!r.count) throw new NotFoundException('Meta não encontrada.');
    return { ok: true };
  }

  // ------------------------------------------------------------ preferências

  async preferencias(e: Escopo) {
    const p =
      (await this.prisma.preferenciasFinanceiras.findUnique({ where: { usuarioId: e.usuarioId } })) ??
      (await this.prisma.preferenciasFinanceiras.create({ data: { empresaId: e.empresaId, usuarioId: e.usuarioId } }));
    return {
      nivelAutonomia: p.nivelAutonomia,
      insightsAutomaticos: p.insightsAutomaticos,
      incluirNoResumoMatinal: p.incluirNoResumoMatinal,
      limiteAlertaSaldo: reais(paraCentavos(p.limiteAlertaSaldo)),
      /** Níveis que esta versão permite escolher (Preparação/Execução não existem ainda). */
      niveisDisponiveis: ['observacao', 'organizacao'] as const,
    };
  }

  async atualizarPreferencias(
    e: Escopo,
    d: { nivelAutonomia?: string; insightsAutomaticos?: boolean; incluirNoResumoMatinal?: boolean; limiteAlertaSaldo?: number },
  ) {
    // Barreira de autonomia: só observação/organização existem nesta etapa.
    if (d.nivelAutonomia && !['observacao', 'organizacao'].includes(d.nivelAutonomia)) {
      throw new BadRequestException('Este nível de autonomia ainda não está disponível.');
    }
    await this.preferencias(e);
    await this.prisma.preferenciasFinanceiras.update({
      where: { usuarioId: e.usuarioId },
      data: {
        ...(d.nivelAutonomia ? { nivelAutonomia: d.nivelAutonomia as 'observacao' | 'organizacao' } : {}),
        ...(d.insightsAutomaticos != null ? { insightsAutomaticos: d.insightsAutomaticos } : {}),
        ...(d.incluirNoResumoMatinal != null ? { incluirNoResumoMatinal: d.incluirNoResumoMatinal } : {}),
        ...(d.limiteAlertaSaldo != null ? { limiteAlertaSaldo: centavosParaDecimal(Math.round(d.limiteAlertaSaldo * 100)) } : {}),
      },
    });
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'preferencias_alteradas', {
      nivelAutonomia: d.nivelAutonomia ?? null,
      insightsAutomaticos: d.insightsAutomaticos ?? null,
      incluirNoResumoMatinal: d.incluirNoResumoMatinal ?? null,
    });
    return this.preferencias(e);
  }

  async registros(e: Escopo) {
    return (await this.auditoria.listar(e.usuarioId)).map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString() }));
  }

  /** Apaga tudo do titular no Financeiro (LGPD: eliminação). A trilha de auditoria fica. */
  async apagarDados(e: Escopo) {
    const w = { usuarioId: e.usuarioId, empresaId: e.empresaId };
    await this.prisma.$transaction([
      this.prisma.conexaoFinanceira.deleteMany({ where: w }), // cascata: contas, transações, investimentos, faturas
      this.prisma.regraCategoriaFinanceira.deleteMany({ where: w }),
      this.prisma.recorrenciaFinanceira.deleteMany({ where: w }),
      this.prisma.snapshotFinanceiro.deleteMany({ where: w }),
      this.prisma.projecaoFinanceira.deleteMany({ where: w }),
      this.prisma.metaFinanceira.deleteMany({ where: w }),
      this.prisma.preferenciasFinanceiras.deleteMany({ where: w }),
      this.prisma.categoriaFinanceira.deleteMany({ where: w }),
    ]);
    await this.auditoria.registrar(e.empresaId, e.usuarioId, 'dados_apagados', {});
    return { ok: true };
  }
}
