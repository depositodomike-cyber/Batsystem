// Descoberta PROGRESSIVA de ferramentas no loop do executor (atrás de flag).
//
// Em vez de mandar todas as definições a cada turno, o executor oferece:
// 1. as essenciais (memória);
// 2. as que o PLANO citou e as que já aparecem no histórico (a Anthropic exige
//    as definições das chamadas antigas);
// 3. as categorias que o próprio modelo pediu com `carregar_ferramentas`.
// O conjunto só cresce dentro da execução. Permissão e política não mudam:
// a lista parte do que o usuário pode usar, e cada chamada é conferida.
//
// Troca medida no benchmark (docs/oracle-eficiencia.md): menos tokens de
// definição por turno, mas cada carga muda o prefixo em cache e um pedido de
// carga custa um turno a mais. Por isso fica desligada por padrão.
import type { DefinicaoFerramenta, MensagemComFerramentas } from '@/ai/tool-use';
import { DESCRICAO_CATEGORIA, type CategoriaFerramenta, type NivelFerramenta } from './ferramentas/ferramenta';

export const NOME_CARREGAR = 'carregar_ferramentas';

export interface Classificacao {
  categoria: CategoriaFerramenta;
  nivel: NivelFerramenta;
}

/** Nomes das ferramentas já chamadas no histórico. */
export function chamadasNoHistorico(mensagens: MensagemComFerramentas[]): Set<string> {
  const nomes = new Set<string>();
  for (const m of mensagens) for (const b of m.blocos) if (b.tipo === 'chamada') nomes.add(b.nome);
  return nomes;
}

/**
 * Divide as ferramentas permitidas entre visíveis neste turno e escondidas.
 * A ordem das visíveis segue a ordem das permitidas (prefixo estável).
 */
export function selecionarFerramentas(p: {
  permitidas: string[];
  classificar: (nome: string) => Classificacao | undefined;
  doPlano: string[];
  noHistorico: Set<string>;
  carregadas: string[];
}): { visiveis: string[]; escondidas: Map<CategoriaFerramenta, string[]> } {
  const plano = new Set(p.doPlano);
  const carregadas = new Set(p.carregadas);
  const visiveis: string[] = [];
  const escondidas = new Map<CategoriaFerramenta, string[]>();
  for (const nome of p.permitidas) {
    const c = p.classificar(nome);
    const ver =
      !c ||
      c.nivel === 'essencial' ||
      plano.has(nome) ||
      p.noHistorico.has(nome) ||
      carregadas.has(c.categoria);
    if (ver) visiveis.push(nome);
    else escondidas.set(c.categoria, [...(escondidas.get(c.categoria) ?? []), nome]);
  }
  return { visiveis, escondidas };
}

/** Definição da meta-ferramenta, com as categorias que ainda podem ser abertas. */
export function definicaoCarregar(escondidas: Map<CategoriaFerramenta, string[]>): DefinicaoFerramenta {
  const categorias = [...escondidas.keys()].sort();
  return {
    nome: NOME_CARREGAR,
    descricao:
      'Abre mais ferramentas para esta execução quando as oferecidas não bastam. Categorias disponíveis: ' +
      categorias.map((c) => `${c} (${DESCRICAO_CATEGORIA[c]})`).join('; ') +
      '. Depois de carregar, as ferramentas da categoria ficam disponíveis no próximo passo.',
    parametros: {
      type: 'object',
      properties: { categoria: { type: 'string', enum: categorias } },
      required: ['categoria'],
      additionalProperties: false,
    },
  };
}
