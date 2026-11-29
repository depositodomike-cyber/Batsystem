// Recorrências com critério verificável. Descrição parecida NÃO basta: é
// preciso ≥3 ocorrências, intervalo regular (mediana numa periodicidade
// conhecida e desvio baixo), valor estável e a série ainda ativa. Parcelas
// vêm do próprio banco (parcela X de Y) e não precisam de histórico.
import type { TransacaoMotor } from '../tipos';
import { CATEGORIA } from './categorizacao';
import { chaveDescricao, DIA_MS, desvioPadrao, mediana } from './comum';

export const MIN_OCORRENCIAS = 3;
export const VARIACAO_VALOR_MAX = 0.15;

const PERIODICIDADES = [
  { dias: 7, min: 5, max: 9, desvioMax: 2 },
  { dias: 14, min: 12, max: 16, desvioMax: 3 },
  { dias: 30, min: 26, max: 35, desvioMax: 5 },
  { dias: 365, min: 350, max: 380, desvioMax: 15 },
];

export type TipoRecorrencia = 'assinatura' | 'conta' | 'receita' | 'parcela';

export interface Recorrencia {
  chave: string;
  descricao: string;
  categoriaId: string | null;
  tipo: TipoRecorrencia;
  /** Centavos com sinal (negativo = saída). */
  valorMedioCentavos: number;
  periodicidadeDias: number;
  ultimaOcorrencia: Date;
  proximaPrevista: Date;
  ocorrencias: number;
  confianca: number;
  criterios: Record<string, unknown>;
}

function maisComum<T>(xs: T[]): T | null {
  const cont = new Map<T, number>();
  for (const x of xs) cont.set(x, (cont.get(x) ?? 0) + 1);
  let melhor: T | null = null;
  let n = 0;
  for (const [k, v] of cont) if (v > n) [melhor, n] = [k, v];
  return melhor;
}

export function detectarRecorrencias(transacoes: readonly TransacaoMotor[], hoje: Date): Recorrencia[] {
  const validas = transacoes.filter(
    (t) => t.status !== 'removida' && (t.tipo === 'receita' || t.tipo === 'despesa') && t.valorCentavos !== 0,
  );
  const out: Recorrencia[] = [];

  // ---- parcelas informadas pelo banco ----
  const parceladas = new Map<string, TransacaoMotor[]>();
  for (const t of validas) {
    if (!t.totalParcelas || t.totalParcelas < 2 || !t.parcela) continue;
    const chave = `parcela:${chaveDescricao(t.descricaoNormalizada)}:${t.totalParcelas}:${Math.abs(t.valorCentavos)}`;
    parceladas.set(chave, [...(parceladas.get(chave) ?? []), t]);
  }
  for (const [chave, lista] of parceladas) {
    const ultima = lista.reduce((a, b) => ((b.parcela ?? 0) > (a.parcela ?? 0) ? b : a));
    const restantes = (ultima.totalParcelas ?? 0) - (ultima.parcela ?? 0);
    if (restantes <= 0) continue;
    out.push({
      chave,
      descricao: ultima.descricaoNormalizada,
      categoriaId: ultima.categoriaId,
      tipo: 'parcela',
      valorMedioCentavos: ultima.valorCentavos,
      periodicidadeDias: 30,
      ultimaOcorrencia: ultima.data,
      proximaPrevista: new Date(ultima.data.getTime() + 30 * DIA_MS),
      ocorrencias: ultima.parcela ?? 1,
      confianca: 0.95,
      criterios: { fonte: 'parcela informada pelo banco', parcela: ultima.parcela, totalParcelas: ultima.totalParcelas, restantes },
    });
  }

  // ---- séries por descrição ----
  const grupos = new Map<string, TransacaoMotor[]>();
  for (const t of validas) {
    if (t.totalParcelas && t.totalParcelas >= 2) continue;
    const base = chaveDescricao(t.descricaoNormalizada);
    if (base.length < 3) continue;
    const chave = `${t.valorCentavos > 0 ? 'entrada' : 'saida'}:${base}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), t]);
  }

  for (const [chave, lista] of grupos) {
    // Uma ocorrência por dia (duas compras no mesmo dia não são duas parcelas da série).
    const porDia = new Map<string, TransacaoMotor>();
    for (const t of lista.sort((a, b) => a.data.getTime() - b.data.getTime())) {
      porDia.set(t.data.toISOString().slice(0, 10), t);
    }
    const serie = [...porDia.values()];
    if (serie.length < MIN_OCORRENCIAS) continue;

    const intervalos = serie.slice(1).map((t, i) => (t.data.getTime() - serie[i].data.getTime()) / DIA_MS);
    const med = mediana(intervalos);
    const desvio = desvioPadrao(intervalos);
    const per = PERIODICIDADES.find((p) => med >= p.min && med <= p.max);
    if (!per || desvio > per.desvioMax) continue;

    const valores = serie.map((t) => Math.abs(t.valorCentavos));
    const valorMed = mediana(valores);
    const variacao = valorMed ? (Math.max(...valores) - Math.min(...valores)) / valorMed : 1;
    if (variacao > VARIACAO_VALOR_MAX) continue;

    const ultima = serie[serie.length - 1];
    const atraso = (hoje.getTime() - ultima.data.getTime()) / DIA_MS;
    if (atraso > per.dias * 2 + per.desvioMax) continue; // a série parou

    const entrada = ultima.valorCentavos > 0;
    const categoriaId = maisComum(serie.map((t) => t.categoriaId).filter((c): c is string => !!c));
    const tipo: TipoRecorrencia = entrada ? 'receita' : categoriaId === CATEGORIA.assinaturas ? 'assinatura' : 'conta';
    const confianca = Math.max(0.5, Math.min(0.95, 0.55 + 0.1 * serie.length - desvio / (per.desvioMax * 4) - variacao));

    out.push({
      chave,
      descricao: chave.split(':')[1],
      categoriaId,
      tipo,
      valorMedioCentavos: Math.round(entrada ? valorMed : -valorMed),
      periodicidadeDias: per.dias,
      ultimaOcorrencia: ultima.data,
      proximaPrevista: new Date(ultima.data.getTime() + per.dias * DIA_MS),
      ocorrencias: serie.length,
      confianca: Math.round(confianca * 100) / 100,
      criterios: {
        intervaloMedianoDias: Math.round(med * 10) / 10,
        desvioDias: Math.round(desvio * 10) / 10,
        variacaoValor: Math.round(variacao * 1000) / 1000,
        ocorrencias: serie.length,
      },
    });
  }
  return out;
}

/** Ocorrências previstas de uma recorrência entre `de` (exclusivo) e `ate`. */
export function ocorrenciasNaJanela(r: Recorrencia, de: Date, ate: Date): Date[] {
  const datas: Date[] = [];
  let d = r.proximaPrevista.getTime();
  const passo = r.periodicidadeDias * DIA_MS;
  // Atrasada (prevista antes de hoje): conta uma vez, ainda deve acontecer.
  if (d <= de.getTime()) d = de.getTime() + DIA_MS;
  let limite = r.tipo === 'parcela' ? Number(r.criterios.restantes ?? 0) : Infinity;
  while (d <= ate.getTime() && limite > 0) {
    datas.push(new Date(d));
    d += passo;
    limite--;
  }
  return datas;
}
