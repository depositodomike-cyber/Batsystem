import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { metaDoModelo } from '@/ai/alfred/catalogo-modelos';
import { DESCONHECIDO, type ProvedorLlm } from '@/ai/alfred/tipos';
import { assinaturaChamada } from '@/orquestrador/diagnostico';

// Observabilidade do consumo de IA: de onde vêm os tokens e o custo, por
// execução, fonte, agente e etapa, e os indicadores de eficiência do período.
//
// Regras:
// - Tudo é lido do log de decisões do Alfred (`decisoes_modelo_ia`), onde cada
//   chamada é registrada UMA vez, na origem — somar não conta duas vezes.
// - Custo é sempre ESTIMADO pelo preço local (catálogo com fonte e data):
//   nenhum provedor usado hoje devolve o custo real da chamada. Por isso a
//   resposta traz `origemCusto: 'estimado'` e nunca um "custo real" inventado.
// - Tokens de cache/raciocínio só entram quando o provedor os informou; a taxa
//   de cache é calculada só sobre as chamadas que informaram.
// - O log guarda 30 dias: períodos mais longos não existem.

const UM_DIA = 24 * 3600 * 1000;
export const PERIODOS = { '24h': UM_DIA, '7d': 7 * UM_DIA, '30d': 30 * UM_DIA } as const;
export type Periodo = keyof typeof PERIODOS;

/** Linha do log de decisões com o que os agregados usam. */
interface LinhaDecisao {
  execucaoId: string | null;
  fonte: string;
  provider: string | null;
  model: string | null;
  status: string;
  tokensEntrada: number;
  tokensSaida: number;
  tokensCacheLeitura: number | null;
  tokensCacheEscrita: number | null;
  tokensRaciocinio: number | null;
  latenciaMs: number | null;
  custoEstimadoUsd: unknown;
  etapa: string | null;
  agente: string | null;
  agentePai: string | null;
  chamadasFerramenta: number | null;
  gratuito: boolean;
}

export interface Agregado {
  chamadas: number;
  falhas: number;
  tokensEntrada: number;
  tokensSaida: number;
  /** Nulos quando nenhuma chamada do grupo informou o dado. */
  tokensCacheLeitura: number | null;
  tokensCacheEscrita: number | null;
  tokensRaciocinio: number | null;
  /** Soma das estimativas das chamadas com preço conhecido. */
  custoEstimadoUsd: number;
  /** Chamadas ok cujo preço é desconhecido (ficam fora do custo). */
  semPreco: number;
  latenciaMediaMs: number | null;
}

const SELECAO_DECISAO = {
  execucaoId: true,
  fonte: true,
  provider: true,
  model: true,
  status: true,
  tokensEntrada: true,
  tokensSaida: true,
  tokensCacheLeitura: true,
  tokensCacheEscrita: true,
  tokensRaciocinio: true,
  latenciaMs: true,
  custoEstimadoUsd: true,
  etapa: true,
  agente: true,
  agentePai: true,
  chamadasFerramenta: true,
  gratuito: true,
} as const;

function somaOuNulo(atual: number | null, v: number | null): number | null {
  if (v == null) return atual;
  return (atual ?? 0) + v;
}

/** Agrega linhas do log (ok somam tokens/custo; `falhou` só conta falhas). */
export function agregar(linhas: LinhaDecisao[]): Agregado {
  const a: Agregado = {
    chamadas: 0,
    falhas: 0,
    tokensEntrada: 0,
    tokensSaida: 0,
    tokensCacheLeitura: null,
    tokensCacheEscrita: null,
    tokensRaciocinio: null,
    custoEstimadoUsd: 0,
    semPreco: 0,
    latenciaMediaMs: null,
  };
  let latTotal = 0;
  let latN = 0;
  for (const l of linhas) {
    if (l.latenciaMs != null) {
      latTotal += l.latenciaMs;
      latN++;
    }
    if (l.status !== 'ok') {
      if (l.status === 'falhou') a.falhas++;
      continue;
    }
    a.chamadas++;
    a.tokensEntrada += l.tokensEntrada;
    a.tokensSaida += l.tokensSaida;
    a.tokensCacheLeitura = somaOuNulo(a.tokensCacheLeitura, l.tokensCacheLeitura);
    a.tokensCacheEscrita = somaOuNulo(a.tokensCacheEscrita, l.tokensCacheEscrita);
    a.tokensRaciocinio = somaOuNulo(a.tokensRaciocinio, l.tokensRaciocinio);
    if (l.custoEstimadoUsd == null) a.semPreco++;
    else a.custoEstimadoUsd += Number(l.custoEstimadoUsd);
  }
  a.custoEstimadoUsd = Number(a.custoEstimadoUsd.toFixed(6));
  a.latenciaMediaMs = latN ? Math.round(latTotal / latN) : null;
  return a;
}

function agruparPor(
  linhas: LinhaDecisao[],
  chave: (l: LinhaDecisao) => string | null,
): Record<string, Agregado> {
  const grupos = new Map<string, LinhaDecisao[]>();
  for (const l of linhas) {
    const k = chave(l);
    if (!k) continue;
    grupos.set(k, [...(grupos.get(k) ?? []), l]);
  }
  return Object.fromEntries([...grupos].map(([k, ls]) => [k, agregar(ls)]));
}

/**
 * Taxa de cache: tokens lidos do cache / entrada, só nas chamadas em que o
 * provedor informou o cache. Nulo quando nenhuma informou.
 */
export function taxaCache(linhas: LinhaDecisao[]): number | null {
  let lido = 0;
  let entrada = 0;
  for (const l of linhas) {
    if (l.status !== 'ok' || l.tokensCacheLeitura == null) continue;
    lido += l.tokensCacheLeitura;
    entrada += l.tokensEntrada;
  }
  return entrada > 0 ? Number((lido / entrada).toFixed(4)) : null;
}

/**
 * Economia estimada pelo cache do provedor: o que os tokens lidos do cache
 * custariam pelo preço normal, menos o que custaram, menos o sobrepreço da
 * gravação. Só modelos com preço de cache documentado entram.
 */
export function economiaCacheUsd(linhas: LinhaDecisao[]): number {
  let usd = 0;
  for (const l of linhas) {
    if (l.status !== 'ok' || l.gratuito || !l.provider || !l.model) continue;
    const meta = metaDoModelo(l.provider as ProvedorLlm, l.model);
    if (meta.preco === DESCONHECIDO || meta.preco.cacheLeituraPorMTok == null) continue;
    const p = meta.preco;
    usd += ((l.tokensCacheLeitura ?? 0) * (p.entradaPorMTok - (p.cacheLeituraPorMTok ?? p.entradaPorMTok))) / 1e6;
    if (p.cacheEscritaPorMTok != null) {
      usd -= ((l.tokensCacheEscrita ?? 0) * (p.cacheEscritaPorMTok - p.entradaPorMTok)) / 1e6;
    }
  }
  return Number(usd.toFixed(6));
}

const media = (xs: number[]) =>
  xs.length ? Number((xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(6)) : null;

@Injectable()
export class UsoEficienciaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Composição do custo de UMA execução do usuário. */
  async custosExecucao(empresaId: string, usuarioId: string, execucaoId: string) {
    const execucao = await this.prisma.execucao.findFirst({
      where: { id: execucaoId, empresaId, usuarioId },
      select: {
        id: true,
        status: true,
        tokensEntrada: true,
        tokensSaida: true,
        chamadasIa: true,
        custoEstimadoUsd: true,
        criadoEm: true,
        concluidaEm: true,
      },
    });
    if (!execucao) throw new NotFoundException('Execução não encontrada.');

    const [linhas, etapas, auditoria] = await Promise.all([
      this.prisma.decisaoModeloIa.findMany({
        where: { execucaoId, empresaId, usuarioId },
        select: SELECAO_DECISAO,
      }),
      this.prisma.etapaExecucao.findMany({
        where: { execucaoId },
        select: { ferramenta: true, entrada: true, status: true, reaproveitada: true },
      }),
      this.prisma.registroAuditoria.findMany({
        where: { execucaoId, evento: { in: ['execucao.concluida', 'execucao.estimada'] } },
        orderBy: { criadoEm: 'desc' },
        select: { evento: true, detalhes: true },
      }),
    ]);
    const lista = Array.isArray(auditoria) ? auditoria : [];
    const detalhes = (lista.find((a) => a.evento === 'execucao.concluida')?.detalhes ?? null) as {
      diagnostico?: unknown;
      extensoesDeLimite?: number;
    } | null;
    const estimativa = (lista.find((a) => a.evento === 'execucao.estimada')?.detalhes ?? null) as {
      chamadasPrevistas?: number;
      custoPrevistoUsd?: number | null;
    } | null;

    return {
      execucaoId,
      status: execucao.status,
      origemCusto: 'estimado' as const,
      total: agregar(linhas),
      taxaCache: taxaCache(linhas),
      economiaCacheUsd: economiaCacheUsd(linhas),
      porFonte: agruparPor(linhas, (l) => l.fonte),
      porAgente: agruparPor(linhas, (l) => l.agente),
      porEtapa: agruparPor(linhas, (l) => l.etapa),
      porModelo: agruparPor(linhas, (l) => (l.provider && l.model ? `${l.provider}/${l.model}` : null)),
      ferramentas: {
        chamadas: etapas.length,
        falhas: etapas.filter((e) => e.status === 'falhou').length,
        reaproveitadas: etapas.filter((e) => e.reaproveitada).length,
        repetidas: contarRepetidas(etapas),
        delegacoes: etapas.filter((e) => e.ferramenta === 'consultar_agente').length,
      },
      orcamentoLoop: { tokensEntrada: execucao.tokensEntrada, tokensSaida: execucao.tokensSaida },
      duracaoMs: execucao.concluidaEm
        ? execucao.concluidaEm.getTime() - execucao.criadoEm.getTime()
        : null,
      diagnostico: detalhes?.diagnostico ?? null,
      extensoesDeLimite: detalhes?.extensoesDeLimite ?? 0,
      estimativa: estimativa
        ? {
            chamadasPrevistas: estimativa.chamadasPrevistas ?? null,
            custoPrevistoUsd: estimativa.custoPrevistoUsd ?? null,
          }
        : null,
      observacao:
        'A decisão de rota (direta × plano) acontece antes de a execução existir e aparece como fonte "orquestrador-rota" fora desta composição.',
    };
  }

  /** Indicadores de eficiência do usuário no período. */
  async eficiencia(empresaId: string, usuarioId: string, periodo: Periodo = '7d') {
    const desde = new Date(Date.now() - PERIODOS[periodo]);
    const [linhas, execucoes] = await Promise.all([
      this.prisma.decisaoModeloIa.findMany({
        where: { empresaId, usuarioId, criadoEm: { gte: desde } },
        select: SELECAO_DECISAO,
      }),
      this.prisma.execucao.findMany({
        where: { empresaId, usuarioId, criadoEm: { gte: desde } },
        select: {
          id: true,
          status: true,
          tokensEntrada: true,
          tokensSaida: true,
          chamadasIa: true,
          custoEstimadoUsd: true,
          criadoEm: true,
          concluidaEm: true,
        },
      }),
    ]);
    const ids = execucoes.map((e) => e.id);
    const etapas = ids.length
      ? await this.prisma.etapaExecucao.findMany({
          where: { execucaoId: { in: ids } },
          select: { execucaoId: true, ferramenta: true, entrada: true, status: true, reaproveitada: true },
        })
      : [];

    const concluidas = execucoes.filter((e) => e.status === 'concluida');
    const encerradas = execucoes.filter((e) => e.status === 'concluida' || e.status === 'falhou');
    const custosConcluidas = concluidas
      .filter((e) => e.custoEstimadoUsd != null)
      .map((e) => Number(e.custoEstimadoUsd));
    const delegacoes = etapas.filter((e) => e.ferramenta === 'consultar_agente').length;
    const porExecucao = new Map<string, typeof etapas>();
    for (const e of etapas) porExecucao.set(e.execucaoId, [...(porExecucao.get(e.execucaoId) ?? []), e]);
    const repetidas = [...porExecucao.values()].reduce((s, es) => s + contarRepetidas(es), 0);

    return {
      periodo,
      desde: desde.toISOString(),
      origemCusto: 'estimado' as const,
      chamadasIa: agregar(linhas),
      taxaCache: taxaCache(linhas),
      economiaCacheUsd: economiaCacheUsd(linhas),
      porFonte: agruparPor(linhas, (l) => l.fonte),
      porAgente: agruparPor(linhas, (l) => l.agente),
      porModelo: agruparPor(linhas, (l) => (l.provider && l.model ? `${l.provider}/${l.model}` : null)),
      execucoes: {
        total: execucoes.length,
        concluidas: concluidas.length,
        falhas: execucoes.filter((e) => e.status === 'falhou').length,
        taxaSucesso: encerradas.length ? Number((concluidas.length / encerradas.length).toFixed(4)) : null,
        // O indicador principal: quanto custa concluir uma tarefa.
        custoMedioPorConcluidaUsd: media(custosConcluidas),
        tokensMediosPorConcluida: media(concluidas.map((e) => e.tokensEntrada + e.tokensSaida)),
        chamadasIaMediasPorConcluida: media(concluidas.map((e) => e.chamadasIa)),
        duracaoMediaMs: media(
          concluidas
            .filter((e) => e.concluidaEm)
            .map((e) => e.concluidaEm!.getTime() - e.criadoEm.getTime()),
        ),
      },
      ferramentas: {
        chamadas: etapas.length,
        reaproveitadas: etapas.filter((e) => e.reaproveitada).length,
        repetidas,
        percentualRepetidas: etapas.length ? Number((repetidas / etapas.length).toFixed(4)) : null,
        delegacoesPorExecucao: execucoes.length ? Number((delegacoes / execucoes.length).toFixed(3)) : null,
        custoDelegacoesUsd: agregar(linhas.filter((l) => l.fonte === 'agente' && l.execucaoId)).custoEstimadoUsd,
      },
    };
  }
}

/** Chamadas de ferramenta idênticas (mesma ferramenta e entrada) além da primeira. */
function contarRepetidas(etapas: { ferramenta: string | null; entrada: unknown }[]): number {
  const vistas = new Set<string>();
  let repetidas = 0;
  for (const e of etapas) {
    if (!e.ferramenta) continue;
    const a = assinaturaChamada(e.ferramenta, (e.entrada ?? {}) as Record<string, unknown>);
    if (vistas.has(a)) repetidas++;
    else vistas.add(a);
  }
  return repetidas;
}
