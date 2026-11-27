// ----------------------------------------------------------------------
// Knowledge Sphere — modelo puro (sem React, sem three, sem escrita).
//
// Projeta o MESMO `Graph` que o grafo 2D desenha (construirGrafoDoVault →
// unirCamadas) numa esfera de partículas. Nada aqui classifica, renomeia ou
// grava: o corte por recorrência (MIN_RELACOES_TAG, MIN_FONTES, TETO_TAGS), as
// relações por co-ocorrência e as categorias da IA já vêm prontos. Esta camada
// só decide ONDE e COMO cada coisa aparece:
//
//   - entidade (pessoa/projeto/tag) → cluster de partículas, uma por nota que a
//     menciona (`conteudos`);
//   - entidade muito recorrente → cluster CONSOLIDADO: maior, rotulado, e com
//     teto de partículas — a representação individual redundante encolhe e
//     libera espaço na casca;
//   - nota que nenhuma entidade cobre → partícula individual solta;
//   - categoria da IA → região da esfera (e toggle de isolamento na lateral).
//
// Tipos importados só como tipo: o arquivo roda em `node --test` sem bundler.
// ----------------------------------------------------------------------

import type { EntKind, GNode, Graph } from "../memoria-grafo-modelo";
import type { CategoriasDoVault } from "@/services/api/vault";

/** Raio da esfera em unidades de cena. */
export const RAIO_ESFERA = 10;
/** Slug sintético das notas/tags que a IA ainda não classificou. */
export const SEM_ASSUNTO = "__sem-assunto__";
/** Uma entidade com pelo menos isto de notas sempre pode consolidar. */
export const MINIMO_CONSOLIDADO = 5;
/** Partículas de um cluster consolidado na visão geral (o resto só ao explorar). */
export const TETO_PARTICULAS_CONSOLIDADO = 48;
/** Conexões desenhadas na visão geral — as mais sustentadas. */
export const TETO_CONEXOES = 60;
/** Pontos da casca estrutural (não interativos) — dão forma à esfera vazia. */
export const PONTOS_CASCA = 1400;

/** Papel de cada partícula — vira atributo no shader. */
// Objeto e não `enum`: o arquivo roda em `node --test` com type stripping.
export const Papel = {
  /** Núcleo de um cluster (a entidade em si). Clicável. */
  Nucleo: 0,
  /** Nota dentro de um cluster. */
  NotaDoCluster: 1,
  /** Nota sem entidade que a cubra. Clicável. */
  NotaSolta: 2,
  /** Casca estrutural da esfera. Nunca clicável. */
  Casca: 3,
} as const;
export type Papel = (typeof Papel)[keyof typeof Papel];

export interface SphereCategoria {
  slug: string;
  label: string;
  /** Quantas entidades caem nesta categoria (para o toggle). */
  tags: number;
  /** Quantas notas soltas caem nela. */
  notas: number;
}

export interface SphereCluster {
  id: string;
  titulo: string;
  kind: EntKind;
  rotulo: string;
  notaPath?: string;
  conteudos: string[];
  /** Categorias da IA dominantes entre as notas da entidade. */
  categorias: string[];
  consolidado: boolean;
  centro: [number, number, number];
  raio: number;
}

export interface SphereConexao {
  a: number;
  b: number;
  peso: number;
  fontes: string[];
  manual?: boolean;
}

/**
 * Partículas em arrays planos (prontos para BufferAttribute). Índice `i` em
 * todos eles é a mesma partícula.
 */
export interface SphereParticulas {
  total: number;
  posicao: Float32Array; // 3 por partícula
  tamanho: Float32Array;
  brilho: Float32Array;
  fase: Float32Array;
  papel: Uint8Array;
  /** Índice do cluster dono (−1 para nota solta e casca). */
  cluster: Int32Array;
  /** Path da nota (null para núcleo e casca). */
  path: (string | null)[];
  /** Só nota de cluster consolidado: fica oculta até o cluster ser explorado. */
  excedente: Uint8Array;
  /** Categorias de cada partícula (núcleo herda do cluster). */
  categorias: string[][];
}

export interface Esfera {
  clusters: SphereCluster[];
  conexoes: SphereConexao[];
  particulas: SphereParticulas;
  categorias: SphereCategoria[];
  /** Notas a partir das quais uma entidade consolida neste vault. */
  limiar: number;
  /** Notas soltas (sem entidade). */
  notasSoltas: number;
}

// ---- Aleatoriedade determinística (layout estável entre recargas) ----

export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 — PRNG pequeno e determinístico. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type V3 = [number, number, number];

/** i-ésimo ponto da espiral de Fibonacci (unitário). */
export function fibonacci(i: number, n: number): V3 {
  if (n <= 1) return [0, 1, 0];
  const y = 1 - (i / (n - 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = Math.PI * (3 - Math.sqrt(5)) * i;
  return [Math.cos(theta) * r, y, Math.sin(theta) * r];
}

function normalizar(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Direção unitária aleatória (determinística pelo gerador). */
function direcaoAleatoria(r: () => number): V3 {
  const u = r() * 2 - 1;
  const t = r() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [s * Math.cos(t), u, s * Math.sin(t)];
}

// ---- Categoria dominante ----

/**
 * Categorias mais frequentes entre as notas de uma entidade. Empate devolve
 * todas as empatadas; nenhuma nota classificada devolve [SEM_ASSUNTO].
 */
export function categoriasDominantes(
  conteudos: string[],
  porPath: Record<string, string[]>,
): string[] {
  const contagem = new Map<string, number>();
  for (const p of conteudos) {
    for (const c of porPath[p] ?? []) contagem.set(c, (contagem.get(c) ?? 0) + 1);
  }
  if (contagem.size === 0) return [SEM_ASSUNTO];
  const max = Math.max(...contagem.values());
  return [...contagem.entries()]
    .filter(([, n]) => n === max)
    .map(([c]) => c)
    .sort();
}

/**
 * Limiar de consolidação: percentil 75 do nº de notas por entidade, nunca
 * abaixo de MINIMO_CONSOLIDADO. Relativo ao vault — num vault pequeno poucas
 * consolidam, num grande o padrão sobe junto.
 */
export function limiarConsolidacao(tamanhos: number[]): number {
  if (tamanhos.length === 0) return MINIMO_CONSOLIDADO;
  const ord = [...tamanhos].sort((a, b) => a - b);
  const p75 = ord[Math.min(ord.length - 1, Math.floor(ord.length * 0.75))];
  return Math.max(MINIMO_CONSOLIDADO, p75);
}

function raioCluster(n: number, consolidado: boolean): number {
  return consolidado
    ? Math.min(2.4, 0.7 + 0.22 * Math.sqrt(n))
    : Math.min(1.1, 0.28 + 0.14 * Math.sqrt(n));
}

const ENT_KINDS = new Set<string>(["pessoa", "projeto", "tag"]);

// ---- Montagem ----

export function montarEsfera(
  graph: Graph,
  cats: CategoriasDoVault,
  /** Todas as notas do inventário (paths). As que nenhuma entidade cobre ficam soltas. */
  notas: string[],
): Esfera {
  const porPath = cats.porPath ?? {};
  const entidades = graph.nodes.filter(
    (n): n is GNode & { kind: EntKind } => ENT_KINDS.has(n.kind),
  );
  const limiar = limiarConsolidacao(
    entidades.map((e) => e.conteudos?.length ?? 0),
  );

  // Categorias presentes: as do vocabulário da IA, na ordem dele, + "sem assunto".
  const ordemCats: string[] = cats.categorias.map((c) => c.slug);
  const rotuloCat = new Map(cats.categorias.map((c) => [c.slug, c.label]));

  const clustersBase = entidades.map((e) => {
    const conteudos = e.conteudos ?? [];
    return {
      e,
      conteudos,
      categorias: categoriasDominantes(conteudos, porPath),
      consolidado: conteudos.length >= limiar,
    };
  });

  const cobertas = new Set<string>();
  for (const c of clustersBase) for (const p of c.conteudos) cobertas.add(p);
  const soltas = notas.filter((p) => !cobertas.has(p));
  const catsDaNota = (p: string) => {
    const c = porPath[p];
    return c && c.length > 0 ? [...c].sort() : [SEM_ASSUNTO];
  };

  // Só regiões que de fato têm algo.
  const usadas = new Set<string>();
  for (const c of clustersBase) c.categorias.forEach((s) => usadas.add(s));
  for (const p of soltas) catsDaNota(p).forEach((s) => usadas.add(s));
  const slugs = [
    ...ordemCats.filter((s) => usadas.has(s)),
    ...[...usadas].filter((s) => !rotuloCat.has(s) && s !== SEM_ASSUNTO).sort(),
    ...(usadas.has(SEM_ASSUNTO) ? [SEM_ASSUNTO] : []),
  ];
  const centroCat = new Map<string, V3>();
  slugs.forEach((s, i) => {
    // Rotação fixa para a primeira região não cair exatamente no polo.
    const f = fibonacci(i + 0.5, slugs.length + 1);
    centroCat.set(s, normalizar(f));
  });

  // Direção de cada cluster: perto do centro da categoria, espalhado por hash.
  // Uma região só (vault ainda sem classificação da IA): não há assunto para
  // agrupar, então os clusters ocupam a esfera inteira em vez de um canto.
  const umaRegiao = slugs.length <= 1;
  const dirs: V3[] = clustersBase.map((c, i) => {
    if (umaRegiao) return fibonacci(i + 0.5, clustersBase.length + 1);
    const r = rng(hash(c.e.id));
    const base = c.categorias
      .map((s) => centroCat.get(s)!)
      .reduce<V3>((acc, v) => [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]], [0, 0, 0]);
    const j = direcaoAleatoria(r);
    const espalhar = 0.55;
    return normalizar([
      base[0] + j[0] * espalhar,
      base[1] + j[1] * espalhar,
      base[2] + j[2] * espalhar,
    ]);
  });
  const raios = clustersBase.map((c) =>
    raioCluster(c.conteudos.length, c.consolidado),
  );

  // Repulsão angular em poucas iterações: evita clusters sobrepostos sem
  // transformar a esfera em árvore. Determinística (sem aleatório no loop).
  for (let it = 0; it < 40; it++) {
    for (let i = 0; i < dirs.length; i++) {
      for (let k = i + 1; k < dirs.length; k++) {
        const a = dirs[i];
        const b = dirs[k];
        const d: V3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        const dist = Math.hypot(d[0], d[1], d[2]) * RAIO_ESFERA;
        const min = (raios[i] + raios[k]) * 1.15;
        if (dist >= min || dist === 0) continue;
        const f = ((min - dist) / min) * 0.08;
        dirs[i] = normalizar([a[0] + d[0] * f, a[1] + d[1] * f, a[2] + d[2] * f]);
        dirs[k] = normalizar([b[0] - d[0] * f, b[1] - d[1] * f, b[2] - d[2] * f]);
      }
    }
  }

  const clusters: SphereCluster[] = clustersBase.map((c, i) => {
    const prof = c.consolidado ? 0.9 : 0.8 + rng(hash(c.e.id) ^ 0x9e37)() * 0.18;
    const d = dirs[i];
    return {
      id: c.e.id,
      titulo: c.e.titulo,
      kind: c.e.kind,
      rotulo: c.e.rotulo ?? "",
      notaPath: c.e.notaPath,
      conteudos: c.conteudos,
      categorias: c.categorias,
      consolidado: c.consolidado,
      centro: [
        d[0] * RAIO_ESFERA * prof,
        d[1] * RAIO_ESFERA * prof,
        d[2] * RAIO_ESFERA * prof,
      ],
      raio: raios[i],
    };
  });

  // ---- Conexões: só relações reais entre entidades presentes ----
  const idx = new Map(clusters.map((c, i) => [c.id, i]));
  const conexoes: SphereConexao[] = [];
  const vistas = new Set<string>();
  for (const l of graph.links) {
    if (l.tipo !== "relacao") continue;
    const a = idx.get(l.source);
    const b = idx.get(l.target);
    if (a === undefined || b === undefined || a === b) continue;
    const chave = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    conexoes.push({
      a,
      b,
      peso: l.fontes?.length ?? 1,
      fontes: l.fontes ?? [],
      manual: l.manual,
    });
  }
  conexoes.sort((x, y) => y.peso - x.peso);

  // ---- Partículas ----
  const buf: {
    pos: number[];
    tam: number[];
    bri: number[];
    fase: number[];
    papel: number[];
    cluster: number[];
    path: (string | null)[];
    exc: number[];
    cats: string[][];
  } = { pos: [], tam: [], bri: [], fase: [], papel: [], cluster: [], path: [], exc: [], cats: [] };
  const push = (
    p: V3,
    tam: number,
    bri: number,
    fase: number,
    papel: Papel,
    cluster: number,
    path: string | null,
    exc: boolean,
    cs: string[],
  ) => {
    buf.pos.push(p[0], p[1], p[2]);
    buf.tam.push(tam);
    buf.bri.push(bri);
    buf.fase.push(fase);
    buf.papel.push(papel);
    buf.cluster.push(cluster);
    buf.path.push(path);
    buf.exc.push(exc ? 1 : 0);
    buf.cats.push(cs);
  };

  // Casca estrutural: a "forma" da esfera mesmo num vault pequeno.
  for (let i = 0; i < PONTOS_CASCA; i++) {
    const f = fibonacci(i, PONTOS_CASCA);
    push(
      [f[0] * RAIO_ESFERA * 1.04, f[1] * RAIO_ESFERA * 1.04, f[2] * RAIO_ESFERA * 1.04],
      0.6,
      0.42,
      (i * 0.618) % 1,
      Papel.Casca,
      -1,
      null,
      false,
      [],
    );
  }

  clusters.forEach((c, ci) => {
    const r = rng(hash(c.id) ^ 0x51ed);
    const n = c.conteudos.length;
    // Núcleo: a entidade. Maior quanto mais notas.
    push(
      c.centro,
      c.consolidado ? 3.2 + Math.min(2.4, Math.sqrt(n) * 0.25) : 1.9 + Math.min(1.2, Math.sqrt(n) * 0.2),
      c.consolidado ? 1 : 0.75,
      r(),
      Papel.Nucleo,
      ci,
      null,
      false,
      c.categorias,
    );
    // Notas do cluster numa mini-esfera de pontos em volta do núcleo.
    const visiveis = c.consolidado ? Math.min(n, TETO_PARTICULAS_CONSOLIDADO) : n;
    c.conteudos.forEach((path, k) => {
      const f = fibonacci(k, Math.max(n, 2));
      const rr = c.raio * (0.55 + 0.45 * r());
      push(
        [c.centro[0] + f[0] * rr, c.centro[1] + f[1] * rr, c.centro[2] + f[2] * rr],
        c.consolidado ? 1.2 : 1.05,
        c.consolidado ? 0.95 : 0.75,
        r(),
        Papel.NotaDoCluster,
        ci,
        path,
        k >= visiveis,
        catsDaNota(path),
      );
    });
  });

  // Notas soltas: perto da região da sua categoria, na casca.
  soltas.forEach((path, i) => {
    const r = rng(hash(path));
    const cs = catsDaNota(path);
    const base = centroCat.get(cs[0]) ?? fibonacci(i, soltas.length);
    const j = direcaoAleatoria(r);
    const w = umaRegiao ? 0 : 1;
    const d = normalizar([
      base[0] * w + j[0] * 0.9,
      base[1] * w + j[1] * 0.9,
      base[2] * w + j[2] * 0.9,
    ]);
    const prof = RAIO_ESFERA * (0.7 + 0.3 * Math.sqrt(r()));
    push([d[0] * prof, d[1] * prof, d[2] * prof], 1, 0.65, r(), Papel.NotaSolta, -1, path, false, cs);
  });

  const total = buf.tam.length;
  const particulas: SphereParticulas = {
    total,
    posicao: new Float32Array(buf.pos),
    tamanho: new Float32Array(buf.tam),
    brilho: new Float32Array(buf.bri),
    fase: new Float32Array(buf.fase),
    papel: new Uint8Array(buf.papel),
    cluster: new Int32Array(buf.cluster),
    path: buf.path,
    excedente: new Uint8Array(buf.exc),
    categorias: buf.cats,
  };

  const categorias: SphereCategoria[] = slugs.map((s) => ({
    slug: s,
    label: s === SEM_ASSUNTO ? "Sem assunto" : (rotuloCat.get(s) ?? s),
    tags: clusters.filter((c) => c.categorias.includes(s)).length,
    notas: soltas.filter((p) => catsDaNota(p).includes(s)).length,
  }));

  return {
    clusters,
    conexoes,
    particulas,
    categorias,
    limiar,
    notasSoltas: soltas.length,
  };
}

// ---- Estado visual (filtros, isolamento, busca, seleção) ----

export interface FiltroTipos {
  pessoa: boolean;
  projeto: boolean;
  tag: boolean;
  notas: boolean;
}

export interface EstadoVisual {
  /** Categorias isoladas. Vazio = todas. */
  categorias: Set<string>;
  tipos: FiltroTipos;
  /** Clusters destacados pela busca (vazio = sem busca ativa). */
  busca: Set<number>;
  /** Cluster selecionado/explorado (−1 = nenhum). */
  selecionado: number;
  /** Cluster sob o cursor (−1 = nenhum). */
  hover: number;
  /**
   * Conexões (índices em `esfera.conexoes`) que ligam o que o chat procurou.
   * Sem seleção, são as únicas desenhadas — mostram o caminho entre os itens.
   */
  caminho?: Set<number>;
}

/** Vizinhos (por relação real) de um cluster. */
export function vizinhos(esfera: Esfera, ci: number): Set<number> {
  const s = new Set<number>();
  for (const c of esfera.conexoes) {
    if (c.a === ci) s.add(c.b);
    else if (c.b === ci) s.add(c.a);
  }
  return s;
}

/** O cluster passa nos filtros de tipo e categoria? */
export function clusterVisivel(c: SphereCluster, e: EstadoVisual): boolean {
  if (!e.tipos[c.kind]) return false;
  if (e.categorias.size === 0) return true;
  return c.categorias.some((s) => e.categorias.has(s));
}

/**
 * Fator de intensidade por partícula (0 = oculta). Calculado a cada mudança de
 * filtro/seleção — nunca a cada quadro — e enviado ao shader como atributo.
 */
export function intensidades(
  esfera: Esfera,
  e: EstadoVisual,
  out: Float32Array = new Float32Array(esfera.particulas.total),
): Float32Array {
  const p = esfera.particulas;
  const visC = esfera.clusters.map((c) => clusterVisivel(c, e));
  const foco = e.selecionado >= 0;
  const viz = foco ? vizinhos(esfera, e.selecionado) : null;
  const buscando = e.busca.size > 0;
  const isolando = e.categorias.size > 0;

  for (let i = 0; i < p.total; i++) {
    const papel = p.papel[i] as Papel;
    const ci = p.cluster[i];
    let v = 1;
    if (papel === Papel.Casca) {
      v = isolando || foco ? 0.45 : 1;
    } else if (papel === Papel.NotaSolta) {
      if (!e.tipos.notas) v = 0;
      else if (isolando && !p.categorias[i].some((s) => e.categorias.has(s))) v = 0;
      else if (foco || buscando) v = 0.18;
    } else {
      if (!visC[ci]) v = 0;
      else if (p.excedente[i] && ci !== e.selecionado) v = 0;
      else if (foco) {
        v = ci === e.selecionado ? 1.35 : viz!.has(ci) ? 0.6 : 0.16;
      } else if (buscando) {
        v = e.busca.has(ci) ? 1.4 : 0.18;
      }
    }
    if (v > 0 && ci >= 0 && ci === e.hover && ci !== e.selecionado) v *= 1.6;
    out[i] = v;
  }
  return out;
}

/** Conexões a desenhar no estado atual (índices em `esfera.conexoes`). */
export function conexoesVisiveis(esfera: Esfera, e: EstadoVisual): number[] {
  const visC = esfera.clusters.map((c) => clusterVisivel(c, e));
  const out: number[] = [];
  const foco = e.selecionado >= 0 ? e.selecionado : e.hover;
  // Na visão geral, poucas linhas: as mais sustentadas, proporcionais ao nº de
  // clusters — conexão demais vira teia e esconde as partículas.
  const teto = Math.min(TETO_CONEXOES, Math.ceil(esfera.clusters.length * 1.2));
  const caminho = e.selecionado < 0 && e.caminho?.size ? e.caminho : null;
  esfera.conexoes.forEach((c, i) => {
    if (!visC[c.a] || !visC[c.b]) return;
    if (caminho) {
      if (caminho.has(i)) out.push(i);
      return;
    }
    if (foco >= 0) {
      if (c.a === foco || c.b === foco) out.push(i);
      return;
    }
    if (out.length < teto) out.push(i);
  });
  return out;
}
