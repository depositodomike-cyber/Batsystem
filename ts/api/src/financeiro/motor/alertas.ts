// Alertas financeiros (o "radar" do Financeiro): regras fixas sobre dados já
// calculados. Cada alerta diz de onde saiu; nada aqui chama IA.
import type { StatusConexao } from '../tipos';
import { centavosParaReais, DIA_MS } from './comum';
import type { ResumoMes } from './indicadores';
import type { Projecao } from './projecao';

export type NivelAlerta = 'atencao' | 'importante' | 'informativo';

export interface AlertaFinanceiro {
  /** Estável entre cálculos (para a interface não repetir avisos). */
  id: string;
  tipo:
    | 'fatura_vencendo'
    | 'saldo_projetado_baixo'
    | 'gasto_acima_da_media'
    | 'recorrencia_nova'
    | 'conexao_expirando'
    | 'conexao_com_problema'
    | 'dados_desatualizados';
  nivel: NivelAlerta;
  titulo: string;
  texto: string;
  /** Data relevante (vencimento, expiração), ISO. */
  data?: string;
  natureza: 'observado' | 'estimado';
}

export interface EntradaAlertas {
  hoje: Date;
  conexoes: {
    id: string;
    nome: string;
    status: StatusConexao;
    consentimentoExpiraEm: Date | null;
    ultimaSincronizacao: Date | null;
  }[];
  faturas: { contaId: string; conta: string; vencimento: Date; totalCentavos: number }[];
  projecoes: Projecao[];
  limiteSaldoCentavos: number;
  /** Mês atual (parcial) e média dos 3 meses fechados por categoria. */
  mesAtual: ResumoMes | null;
  mediaCategorias: Map<string | null, number>;
  nomesCategorias: Map<string, string>;
  recorrenciasNovas: { chave: string; descricao: string; valorCentavos: number }[];
}

const brl = (c: number) =>
  centavosParaReais(c).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * Cobranças recorrentes que merecem o aviso "nova": saídas detectadas DEPOIS
 * do lote da primeira análise (`primeiraDeteccaoMs` = a recorrência mais
 * antiga do titular). O que já existia no histórico ao conectar não é novo
 * (RG-01: usar a data da conexão marcava tudo como novo).
 */
export function recorrenciasNovasParaAlerta(
  candidatas: { chave: string; descricao: string; valorCentavos: number; criadoEm: Date }[],
  primeiraDeteccaoMs: number,
): { chave: string; descricao: string; valorCentavos: number }[] {
  return candidatas
    .filter((r) => r.valorCentavos < 0 && r.criadoEm.getTime() - primeiraDeteccaoMs > DIA_MS)
    .map(({ chave, descricao, valorCentavos }) => ({ chave, descricao, valorCentavos }));
}

export const DIAS_FATURA = 5;
export const DIAS_CONSENTIMENTO = 30;
export const HORAS_DESATUALIZADO = 48;

export function calcularAlertas(e: EntradaAlertas): AlertaFinanceiro[] {
  const out: AlertaFinanceiro[] = [];
  const agora = e.hoje.getTime();

  for (const c of e.conexoes) {
    if (c.status === 'expirada' || c.status === 'revogada' || c.status === 'erro') {
      out.push({
        id: `conexao:${c.id}:${c.status}`,
        tipo: 'conexao_com_problema',
        nivel: 'atencao',
        titulo: `${c.nome}: conexão ${c.status === 'erro' ? 'com falha' : c.status}`,
        texto:
          c.status === 'erro'
            ? 'A última sincronização falhou. Os dados mostrados podem estar incompletos.'
            : 'Renove a autorização no Meu Pluggy para voltar a receber dados deste banco.',
        natureza: 'observado',
      });
      continue;
    }
    if (c.consentimentoExpiraEm) {
      const dias = (c.consentimentoExpiraEm.getTime() - agora) / DIA_MS;
      if (dias >= 0 && dias <= DIAS_CONSENTIMENTO) {
        out.push({
          id: `consentimento:${c.id}`,
          tipo: 'conexao_expirando',
          nivel: 'importante',
          titulo: `Autorização de ${c.nome} expira em ${Math.ceil(dias)} dia(s)`,
          texto: 'Renove no Meu Pluggy antes do prazo para não perder a sincronização.',
          data: c.consentimentoExpiraEm.toISOString(),
          natureza: 'observado',
        });
      }
    }
    const idadeH = c.ultimaSincronizacao ? (agora - c.ultimaSincronizacao.getTime()) / 3_600_000 : Infinity;
    if (idadeH > HORAS_DESATUALIZADO && c.status !== 'pendente') {
      out.push({
        id: `desatualizado:${c.id}`,
        tipo: 'dados_desatualizados',
        nivel: 'informativo',
        titulo: `${c.nome}: dados com mais de ${HORAS_DESATUALIZADO} h`,
        texto: 'Sincronize para atualizar. O Meu Pluggy atualiza cada banco uma vez por dia.',
        natureza: 'observado',
      });
    }
  }

  for (const f of e.faturas) {
    const dias = (f.vencimento.getTime() - agora) / DIA_MS;
    if (f.totalCentavos > 0 && dias >= -1 && dias <= DIAS_FATURA) {
      out.push({
        id: `fatura:${f.contaId}:${f.vencimento.toISOString().slice(0, 10)}`,
        tipo: 'fatura_vencendo',
        nivel: dias <= 2 ? 'atencao' : 'importante',
        titulo: `Fatura ${f.conta} vence em ${dataBr(f.vencimento)}`,
        texto: `Valor em aberto: ${brl(f.totalCentavos)}.`,
        data: f.vencimento.toISOString(),
        natureza: 'observado',
      });
    }
  }

  for (const p of e.projecoes.filter((x) => x.horizonteDias === 7 || x.horizonteDias === 30)) {
    if (p.saldoProjetado < e.limiteSaldoCentavos) {
      out.push({
        id: `projecao:${p.horizonteDias}`,
        tipo: 'saldo_projetado_baixo',
        nivel: p.horizonteDias === 7 ? 'atencao' : 'importante',
        titulo: `Saldo projetado em ${p.horizonteDias} dias: ${brl(p.saldoProjetado)}`,
        texto: `Abaixo do seu limite de alerta (${brl(e.limiteSaldoCentavos)}). Estimativa com confiança ${Math.round(p.confianca * 100)}% — veja as premissas em Planejamento.`,
        natureza: 'estimado',
      });
    }
  }

  if (e.mesAtual) {
    for (const c of e.mesAtual.porCategoria) {
      const media = e.mediaCategorias.get(c.categoriaId) ?? 0;
      if (media >= 10_000 && c.total > media * 1.5) {
        const nome = c.categoriaId ? e.nomesCategorias.get(c.categoriaId) ?? 'Categoria' : 'Não categorizada';
        out.push({
          id: `categoria:${c.categoriaId ?? 'nenhuma'}:${e.mesAtual.mes}`,
          tipo: 'gasto_acima_da_media',
          nivel: 'importante',
          titulo: `${nome}: ${brl(c.total)} neste mês`,
          texto: `${Math.round((c.total / media - 1) * 100)}% acima da média dos últimos 3 meses (${brl(media)}).`,
          natureza: 'observado',
        });
      }
    }
  }

  for (const r of e.recorrenciasNovas) {
    out.push({
      id: `recorrencia:${r.chave}`,
      tipo: 'recorrencia_nova',
      nivel: 'informativo',
      titulo: `Nova cobrança recorrente: ${r.descricao}`,
      texto: `Cerca de ${brl(Math.abs(r.valorCentavos))} por ocorrência.`,
      natureza: 'estimado',
    });
  }

  const ordem: Record<NivelAlerta, number> = { atencao: 0, importante: 1, informativo: 2 };
  return out.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}
