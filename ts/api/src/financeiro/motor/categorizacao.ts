// Categorização determinística (o plano gratuito do Meu Pluggy não traz
// `category`/`merchant`). Ordem: regra aprendida do titular → transferência →
// MCC do cartão → palavras-chave. Abaixo de CONFIANCA_MINIMA a transação fica
// "não categorizada" — nunca chutamos.
import type { TipoTransacao } from '../tipos';
import { chaveDescricao } from './comum';

export const CONFIANCA_MINIMA = 0.6;

/** Ids fixos das categorias do sistema (semeadas na migration). */
export const CATEGORIA = {
  alimentacao: 'catfin_alimentacao',
  transporte: 'catfin_transporte',
  moradia: 'catfin_moradia',
  saude: 'catfin_saude',
  educacao: 'catfin_educacao',
  lazer: 'catfin_lazer',
  compras: 'catfin_compras',
  assinaturas: 'catfin_assinaturas',
  transferencias: 'catfin_transferencias',
  receitas: 'catfin_receitas',
  investimentos: 'catfin_investimentos',
  outros: 'catfin_outros',
} as const;

export type ChaveCategoria = keyof typeof CATEGORIA;

export interface Categorizacao {
  categoriaId: string | null;
  confianca: number;
  origem: 'regra' | 'nenhuma';
  /** Por que esta categoria (para a interface explicar). */
  motivo: string;
}

const MCC: [RegExp, ChaveCategoria][] = [
  [/^(5411|5412|5422|5441|5451|5462|5499|5811|5812|5813|5814)$/, 'alimentacao'],
  [/^(4111|4112|4121|4131|4784|5541|5542|5172|7523|7512|3\d{3})$/, 'transporte'],
  [/^(4900|6513|5211|5251|5712|5722)$/, 'moradia'],
  [/^(5912|5122|8011|8021|8031|8041|8042|8043|8049|8050|8062|8071|8099)$/, 'saude'],
  [/^(8211|8220|8241|8244|8249|8299|5942|5943)$/, 'educacao'],
  [/^(7832|7841|7911|7922|7929|7932|7933|7941|7991|7992|7994|7996|7997|7998|7999|4722|7011)$/, 'lazer'],
  [/^(4899|5815|5816|5817|5818|5968)$/, 'assinaturas'],
  [/^(5310|5311|5331|5399|5611|5621|5631|5641|5651|5655|5661|5691|5699|5732|5734|5945|5977|5999|5947|5732)$/, 'compras'],
];

/** Palavras-chave (descrição normalizada). Mais específicas primeiro. */
const PALAVRAS: [RegExp, ChaveCategoria, number][] = [
  [/\b(netflix|spotify|disney|hbo|max|prime video|amazon prime|youtube premium|deezer|globoplay|paramount|apple com bill|icloud|google one|chatgpt|openai|anthropic|claude|microsoft|adobe|dropbox|canva)\b/, 'assinaturas', 0.85],
  [/\b(ifood|rappi|ze delivery|uber eats|mcdonalds|burger king|subway|habibs|outback|padaria|restaurante|lanchonete|pizzaria|supermercado|mercado|carrefour|pao de acucar|assai|atacadao|extra|hortifruti|acougue|sorveteria|cafe|cafeteria|starbucks)\b/, 'alimentacao', 0.8],
  [/\b(uber|99app|99 pop|cabify|taxi|posto|shell|ipiranga|petrobras|br mania|combustivel|estacionamento|estapar|sem parar|conectcar|veloe|pedagio|metro|cptm|bilhete unico|onibus|latam|gol linhas|azul linhas|localiza|movida|unidas)\b/, 'transporte', 0.8],
  [/\b(aluguel|condominio|iptu|enel|light|cemig|copel|celesc|sabesp|cedae|copasa|comgas|naturgy|energia|eletropaulo|agua e esgoto|vivo fibra|claro net|net servicos|internet)\b/, 'moradia', 0.8],
  [/\b(farmacia|drogaria|drogasil|droga raia|pague menos|panvel|hospital|clinica|laboratorio|fleury|dasa|unimed|amil|sulamerica saude|bradesco saude|hapvida|odonto|dentista|medico|psicolog)\b/, 'saude', 0.8],
  [/\b(escola|colegio|faculdade|universidade|curso|udemy|alura|coursera|livraria|mensalidade escolar|ensino)\b/, 'educacao', 0.75],
  [/\b(cinema|cinemark|ingresso|sympla|eventim|show|teatro|parque|hotel|airbnb|booking|decolar|viagem|bar|balada|steam|playstation|xbox|nintendo)\b/, 'lazer', 0.75],
  [/\b(amazon|mercado livre|mercadolivre|magalu|magazine luiza|americanas|shopee|aliexpress|shein|casas bahia|renner|riachuelo|zara|centauro|netshoes|kabum|leroy merlin|loja)\b/, 'compras', 0.7],
  [/\b(aplicacao|resgate|cdb|lci|lca|tesouro direto|tesouro|investimento|corretora|xp investimentos|btg|nuinvest|previdencia)\b/, 'investimentos', 0.8],
];

const SALARIO = /\b(salario|folha|proventos|pro labore|prolabore|remuneracao|pagamento de salario|holerite)\b/;

/**
 * Categoria de uma transação. `regras` vem das correções manuais do titular
 * (chave da descrição → categoriaId).
 */
export function categorizar(
  normalizada: string,
  tipo: TipoTransacao,
  valorCentavos: number,
  mcc: string | null,
  regras: ReadonlyMap<string, string>,
): Categorizacao {
  const chave = chaveDescricao(normalizada);
  const aprendida = chave ? regras.get(chave) : undefined;
  if (aprendida) {
    return { categoriaId: aprendida, confianca: 0.95, origem: 'regra', motivo: 'regra aprendida de correção manual' };
  }

  if (tipo === 'transferencia_interna' || tipo === 'pagamento_fatura') {
    const inv = PALAVRAS.find(([re, cat]) => cat === 'investimentos' && re.test(normalizada));
    return inv
      ? { categoriaId: CATEGORIA.investimentos, confianca: 0.85, origem: 'regra', motivo: 'movimentação de investimento' }
      : { categoriaId: CATEGORIA.transferencias, confianca: 0.9, origem: 'regra', motivo: 'movimentação entre contas próprias' };
  }

  if (tipo === 'receita' && valorCentavos > 0) {
    if (SALARIO.test(normalizada)) {
      return { categoriaId: CATEGORIA.receitas, confianca: 0.9, origem: 'regra', motivo: 'salário' };
    }
    const inv = PALAVRAS.find(([re, cat]) => cat === 'investimentos' && re.test(normalizada));
    if (inv) return { categoriaId: CATEGORIA.investimentos, confianca: 0.8, origem: 'regra', motivo: 'resgate de investimento' };
    return { categoriaId: CATEGORIA.receitas, confianca: 0.7, origem: 'regra', motivo: 'entrada de dinheiro' };
  }

  if (mcc) {
    const porMcc = MCC.find(([re]) => re.test(mcc));
    if (porMcc) {
      return { categoriaId: CATEGORIA[porMcc[1]], confianca: 0.85, origem: 'regra', motivo: `código do estabelecimento (MCC ${mcc})` };
    }
  }

  for (const [re, cat, conf] of PALAVRAS) {
    if (re.test(normalizada)) {
      return { categoriaId: CATEGORIA[cat], confianca: conf, origem: 'regra', motivo: 'palavra-chave na descrição' };
    }
  }

  return { categoriaId: null, confianca: 0, origem: 'nenhuma', motivo: 'sem evidência suficiente' };
}

/** Garante o piso de confiança: abaixo dele, sem categoria. */
export function aplicarPiso(c: Categorizacao): Categorizacao {
  return c.confianca >= CONFIANCA_MINIMA ? c : { categoriaId: null, confianca: c.confianca, origem: 'nenhuma', motivo: c.motivo };
}
