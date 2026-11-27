// ----------------------------------------------------------------------
// Foco vindo do chat — puro (sem React, sem canvas), roda em `node --test`.
//
// Quando o usuário procura uma nota ou tag pelo chat com o Grafo ou a
// Knowledge Sphere abertos, a tela marca o que foi procurado e, se forem
// vários itens separados, mostra como eles se ligam (menor caminho entre eles).
//
// O chat só conhece TÍTULOS (as fontes da resposta) e o texto da pergunta; o
// grafo é indexado por path/id. Este módulo faz a ponte:
//   resolverFoco  → quais notas (paths) e entidades (ids) o chat apontou;
//   conectarAlvos → nós e arestas que ligam esses alvos no grafo visível.
// ----------------------------------------------------------------------

import { mencionaRotulo, normalizarTexto } from "./grafo-tags";

/** O que o chat manda para o grafo (ver utils/memoriaBusca.ts). */
export interface FocoChat {
  /** Títulos das notas usadas na resposta. */
  titulos: string[];
  /** Texto da pergunta — é onde aparecem as tags procuradas. */
  consulta: string;
}

/** Nó mínimo de que o resolvedor precisa (compatível com GNode). */
export interface NoFoco {
  id: string;
  kind: string;
  titulo: string;
  conteudos?: string[];
}

/** Alvos já traduzidos para o vocabulário do grafo. */
export interface AlvosFoco {
  /** Paths de notas (mesmo id do nó `nota` e de `ItemContexto.path`). */
  notas: string[];
  /** Ids de entidades/hubs (tag, pessoa, projeto, categoria, tag-hub). */
  entidades: string[];
}

const KINDS_ENTIDADE = new Set(["tag", "pessoa", "projeto", "categoria", "tag-hub"]);

/** Título comparável: sem acento/caixa, sem "#" e espaços colapsados. */
function chave(t: string): string {
  return normalizarTexto(t).replace(/^#/, "").replace(/\s+/g, " ").trim();
}

/**
 * Traduz o que o chat apontou para notas e entidades do grafo.
 *
 * - Notas: título da fonte igual ao título do nó `nota`/`pessoa` ou ao título
 *   de um item do inventário (que cobre notas fora da camada visível).
 * - Entidades: rótulo que aparece como palavra inteira na pergunta. Rótulos
 *   curtos (< 3 letras) não casam, para "IA" não acender metade do grafo.
 */
export function resolverFoco(
  nos: readonly NoFoco[],
  foco: FocoChat,
  itens: Iterable<{ path: string; titulo: string }> = [],
): AlvosFoco {
  const titulos = new Set(foco.titulos.map(chave).filter(Boolean));
  const notas = new Set<string>();
  if (titulos.size) {
    for (const it of itens) if (titulos.has(chave(it.titulo))) notas.add(it.path);
    for (const n of nos) {
      if ((n.kind === "nota" || n.kind === "pessoa") && titulos.has(chave(n.titulo)))
        notas.add(n.id);
    }
  }

  const texto = normalizarTexto(foco.consulta).replace(/#/g, " ");
  const entidades: string[] = [];
  if (texto.trim()) {
    for (const n of nos) {
      if (!KINDS_ENTIDADE.has(n.kind)) continue;
      if (mencionaRotulo(texto, chave(n.titulo))) entidades.push(n.id);
    }
  }
  // A pessoa citada pelo nome entra como entidade; se também veio como nota
  // (o .md dela), não precisa aparecer duas vezes.
  return {
    notas: [...notas].filter((p) => !entidades.includes(p)),
    entidades,
  };
}

/**
 * Para notas que não estão visíveis como nó: as entidades que as mencionam,
 * as mais conectadas primeiro, no máximo `teto` por nota.
 */
export function entidadesDaNota(
  nos: readonly NoFoco[],
  path: string,
  grau: (id: string) => number,
  teto = 3,
): string[] {
  return nos
    .filter((n) => KINDS_ENTIDADE.has(n.kind) && n.conteudos?.includes(path))
    .sort((a, b) => grau(b.id) - grau(a.id))
    .slice(0, teto)
    .map((n) => n.id);
}

/** Chave estável de uma aresta não direcionada. */
export function chaveAresta(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/** Menor caminho (BFS, sem pesos) de `a` até `b`; null se desconexos. */
export function menorCaminho(
  adj: ReadonlyMap<string, readonly string[]>,
  a: string,
  b: string,
  maxPassos = 6,
): string[] | null {
  if (a === b) return [a];
  const pai = new Map<string, string>([[a, a]]);
  let fronteira = [a];
  for (let passo = 0; passo < maxPassos && fronteira.length; passo++) {
    const prox: string[] = [];
    for (const u of fronteira) {
      for (const v of adj.get(u) ?? []) {
        if (pai.has(v)) continue;
        pai.set(v, u);
        if (v === b) {
          const caminho = [b];
          let x = b;
          while (x !== a) {
            x = pai.get(x)!;
            caminho.push(x);
          }
          return caminho.reverse();
        }
        prox.push(v);
      }
    }
    fronteira = prox;
  }
  return null;
}

/**
 * Liga os alvos entre si: une os menores caminhos de cada alvo até o mais
 * próximo dos já conectados (uma árvore aproximada, barata e legível).
 * Com um alvo só, devolve ele e os vizinhos diretos — o mesmo que um clique.
 */
export function conectarAlvos(
  adj: ReadonlyMap<string, readonly string[]>,
  alvos: readonly string[],
): { nos: Set<string>; arestas: Set<string> } {
  const nos = new Set<string>();
  const arestas = new Set<string>();
  const unicos = [...new Set(alvos)].filter((id) => adj.has(id));
  if (!unicos.length) return { nos, arestas };
  if (unicos.length === 1) {
    const [a] = unicos;
    nos.add(a);
    for (const v of adj.get(a) ?? []) {
      nos.add(v);
      arestas.add(chaveAresta(a, v));
    }
    return { nos, arestas };
  }
  const conectados = [unicos[0]];
  nos.add(unicos[0]);
  for (const alvo of unicos.slice(1)) {
    nos.add(alvo);
    let melhor: string[] | null = null;
    for (const c of conectados) {
      const cam = menorCaminho(adj, c, alvo);
      if (cam && (!melhor || cam.length < melhor.length)) melhor = cam;
    }
    conectados.push(alvo);
    if (!melhor) continue;
    for (let i = 0; i < melhor.length; i++) {
      nos.add(melhor[i]);
      if (i > 0) arestas.add(chaveAresta(melhor[i - 1], melhor[i]));
    }
  }
  return { nos, arestas };
}

/** Lista de adjacência a partir de pares (só os pares passados contam). */
export function montarAdjacencia(
  ids: Iterable<string>,
  pares: Iterable<readonly [string, string]>,
): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const id of ids) adj.set(id, []);
  for (const [a, b] of pares) {
    if (a === b || !adj.has(a) || !adj.has(b)) continue;
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  return adj;
}
