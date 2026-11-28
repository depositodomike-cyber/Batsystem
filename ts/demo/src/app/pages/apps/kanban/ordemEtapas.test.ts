// node --test src/app/pages/apps/kanban/ordemEtapas.test.ts  (npm run test:unit)
import { test } from "node:test";
import assert from "node:assert/strict";
import { destinoEtapa } from "./ordemEtapas.ts";

const ids = ["a-fazer", "fazendo", "revisao", "concluido"];

test("mover etapa para a direita e para a esquerda", () => {
  assert.deepEqual(destinoEtapa(ids, "fazendo", 1), { inicio: 1, fim: 2 });
  assert.deepEqual(destinoEtapa(ids, "fazendo", -1), { inicio: 1, fim: 0 });
});

test("etapa na ponta não sai do quadro", () => {
  assert.equal(destinoEtapa(ids, "a-fazer", -1), null);
  assert.equal(destinoEtapa(ids, "concluido", 1), null);
  assert.equal(destinoEtapa(ids, "inexistente", 1), null);
});
