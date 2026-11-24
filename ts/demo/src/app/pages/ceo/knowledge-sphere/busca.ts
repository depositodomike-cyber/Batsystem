import { slugTag } from "../grafo-tags";
import type { SphereCluster } from "./modelo";

/**
 * Busca da Knowledge Sphere: só tags/entidades (nunca o texto das notas), sem
 * acento nem caixa — o mesmo `slugTag` que funde as tags no modelo do grafo.
 */
export function buscarTags(clusters: SphereCluster[], termo: string): number[] {
  const q = slugTag(termo);
  if (!q) return [];
  const out: { i: number; pos: number; n: number }[] = [];
  clusters.forEach((c, i) => {
    const pos = slugTag(c.titulo).indexOf(q);
    if (pos >= 0) out.push({ i, pos, n: c.conteudos.length });
  });
  // Começa-com primeiro, depois os mais recorrentes.
  return out.sort((a, b) => a.pos - b.pos || b.n - a.n).map((o) => o.i);
}
