// node --test src/app/pages/ceo/knowledge-sphere/modelo.test.ts  (npm run test:unit)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Papel,
  SEM_ASSUNTO,
  categoriasDominantes,
  conexoesVisiveis,
  intensidades,
  limiarConsolidacao,
  montarEsfera,
  type EstadoVisual,
} from "./modelo.ts";

const notas = Array.from({ length: 20 }, (_, i) => `n${i}.md`);

const graph = {
  nodes: [
    // Recorrente: 10 notas → consolida (limiar mínimo 5).
    { id: "tag::grande", kind: "tag", pasta: null, titulo: "Grande", grau: 0, conteudos: notas.slice(0, 10) },
    // Granular: 2 notas.
    { id: "tag::pequena", kind: "tag", pasta: null, titulo: "Pequena", grau: 0, conteudos: ["n10.md", "n11.md"] },
    { id: "p.md", kind: "pessoa", pasta: "Pessoas", titulo: "Ana", grau: 0, conteudos: ["n0.md", "n12.md"] },
    // Nota e categoria não viram cluster.
    { id: "n19.md", kind: "nota", pasta: null, titulo: "N19", grau: 0 },
    { id: "categoria::fin", kind: "categoria", pasta: null, titulo: "Financeiro", grau: 0 },
  ],
  links: [
    { source: "tag::grande", target: "p.md", tipo: "relacao", fontes: ["n0.md"] },
    { source: "tag::grande", target: "n19.md", tipo: "wikilink" },
  ],
} as never;

const cats = {
  categorias: [
    { slug: "fin", label: "Financeiro", definicao: "" },
    { slug: "com", label: "Comercial", definicao: "" },
  ],
  porPath: {
    ...Object.fromEntries(notas.slice(0, 10).map((p) => [p, ["fin"]])),
    "n10.md": ["com"],
    "n11.md": ["com"],
    "n13.md": ["com"],
  },
} as never;

const estado = (p: Partial<EstadoVisual> = {}): EstadoVisual => ({
  categorias: new Set(),
  tipos: { pessoa: true, projeto: true, tag: true, notas: true },
  busca: new Set(),
  selecionado: -1,
  hover: -1,
  ...p,
});

test("categoria dominante: maioria, empate e sem classificação", () => {
  const pp = { a: ["x"], b: ["x", "y"], c: ["y"] };
  assert.deepEqual(categoriasDominantes(["a", "b"], pp), ["x"]);
  assert.deepEqual(categoriasDominantes(["a", "c"], pp), ["x", "y"]);
  assert.deepEqual(categoriasDominantes(["z"], pp), [SEM_ASSUNTO]);
});

test("limiar de consolidação nunca abaixo do mínimo", () => {
  assert.equal(limiarConsolidacao([1, 1, 2]), 5);
  assert.equal(limiarConsolidacao([1, 2, 8, 9, 12]), 9);
});

test("só entidades viram cluster; recorrente consolida, granular não", () => {
  const e = montarEsfera(graph, cats, notas);
  assert.deepEqual(
    e.clusters.map((c) => c.id).sort(),
    ["p.md", "tag::grande", "tag::pequena"],
  );
  const grande = e.clusters.find((c) => c.id === "tag::grande")!;
  const pequena = e.clusters.find((c) => c.id === "tag::pequena")!;
  assert.equal(grande.consolidado, true);
  assert.equal(pequena.consolidado, false);
  assert.deepEqual(grande.categorias, ["fin"]);
  assert.deepEqual(pequena.categorias, ["com"]);
});

test("notas sem entidade ficam soltas; cobertas não duplicam como soltas", () => {
  const e = montarEsfera(graph, cats, notas);
  const p = e.particulas;
  const soltas: string[] = [];
  for (let i = 0; i < p.total; i++) if (p.papel[i] === Papel.NotaSolta) soltas.push(p.path[i]!);
  // n0..n12 cobertas; n13..n19 soltas.
  assert.deepEqual(soltas.sort(), notas.slice(13).sort());
  assert.equal(e.notasSoltas, 7);
});

test("só relações reais viram conexão", () => {
  const e = montarEsfera(graph, cats, notas);
  assert.equal(e.conexoes.length, 1);
  assert.equal(e.conexoes[0].peso, 1);
});

test("layout determinístico", () => {
  const a = montarEsfera(graph, cats, notas);
  const b = montarEsfera(graph, cats, notas);
  assert.deepEqual([...a.particulas.posicao], [...b.particulas.posicao]);
});

test("isolar categoria apaga clusters e notas de outras categorias", () => {
  const e = montarEsfera(graph, cats, notas);
  const v = intensidades(e, estado({ categorias: new Set(["com"]) }));
  const p = e.particulas;
  const iPequena = e.clusters.findIndex((c) => c.id === "tag::pequena");
  const iGrande = e.clusters.findIndex((c) => c.id === "tag::grande");
  for (let i = 0; i < p.total; i++) {
    if (p.papel[i] === Papel.Nucleo && p.cluster[i] === iPequena) assert.ok(v[i] > 0);
    if (p.papel[i] === Papel.Nucleo && p.cluster[i] === iGrande) assert.equal(v[i], 0);
    if (p.papel[i] === Papel.NotaSolta)
      assert.equal(v[i] > 0, p.path[i] === "n13.md", p.path[i]!);
  }
});

test("seleção revela as conexões do cluster e esmaece o resto", () => {
  const e = montarEsfera(graph, cats, notas);
  const iGrande = e.clusters.findIndex((c) => c.id === "tag::grande");
  const iPequena = e.clusters.findIndex((c) => c.id === "tag::pequena");
  const st = estado({ selecionado: iGrande });
  assert.deepEqual(conexoesVisiveis(e, st), [0]);
  const v = intensidades(e, st);
  const p = e.particulas;
  for (let i = 0; i < p.total; i++) {
    if (p.papel[i] !== Papel.Nucleo) continue;
    if (p.cluster[i] === iGrande) assert.ok(v[i] > 1);
    if (p.cluster[i] === iPequena) assert.ok(v[i] < 0.3);
  }
});
