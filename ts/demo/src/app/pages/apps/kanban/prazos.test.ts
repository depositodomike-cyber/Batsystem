// node --test src/app/pages/apps/kanban/prazos.test.ts  (npm run test:unit)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ajustarHoraPadrao,
  estaVencida,
  prazoDoEvento,
  prazoPadrao,
  proximoPrazo,
  proximoPrazoFuturo,
  rotuloPrazo,
  venceHoje,
} from "./prazos.ts";

const d = (s: string) => new Date(s);

test("prazo padrão é 23:00 do dia da criação", () => {
  const p = prazoPadrao(d("2026-11-27T09:15:00"));
  assert.equal(p.getDate(), 27);
  assert.equal(p.getHours(), 23);
  assert.equal(p.getMinutes(), 0);
});

test("recorrência diária, semanal e mensal", () => {
  const base = d("2026-11-27T23:00:00"); // sexta
  assert.equal(proximoPrazo(base, "diaria").getDate(), 28);
  assert.equal(proximoPrazo(base, "semanal").getDate(), 4);
  const mensal = proximoPrazo(base, "mensal");
  assert.equal(mensal.getMonth(), 11);
  assert.equal(mensal.getDate(), 27);
  assert.equal(mensal.getHours(), 23);
});

test("dias úteis pulam o fim de semana", () => {
  const sexta = d("2026-11-27T23:00:00");
  const p = proximoPrazo(sexta, "dias-uteis");
  assert.equal(p.getDay(), 1); // segunda
  assert.equal(p.getDate(), 30);
});

test("mensal em 31 de janeiro cai no último dia de fevereiro", () => {
  const p = proximoPrazo(d("2027-01-31T23:00:00"), "mensal");
  assert.equal(p.getMonth(), 1);
  assert.equal(p.getDate(), 28);
});

test("próximo prazo futuro pula ocorrências já vencidas", () => {
  const p = proximoPrazoFuturo(
    d("2026-11-20T23:00:00"),
    "diaria",
    d("2026-11-27T10:00:00"),
  );
  assert.equal(p.getDate(), 27);
  assert.equal(p.getHours(), 23);
});

test("evento com horário vence no fim do evento", () => {
  const p = prazoDoEvento({ fim: "2026-11-28T15:30:00", diaInteiro: false });
  assert.equal(p?.getDate(), 28);
  assert.equal(p?.getHours(), 15);
  assert.equal(p?.getMinutes(), 30);
});

test("evento de dia inteiro vence às 23:00 do último dia", () => {
  // Google: dia inteiro em 28/11 termina 29/11 00:00.
  const p = prazoDoEvento({ fim: "2026-11-29T00:00:00", diaInteiro: true });
  assert.equal(p?.getDate(), 28);
  assert.equal(p?.getHours(), 23);
});

test("escolher só o dia assume 23:00; hora escolhida é mantida", () => {
  assert.equal(ajustarHoraPadrao(d("2026-11-28T00:00:00")).getHours(), 23);
  assert.equal(ajustarHoraPadrao(d("2026-11-28T14:00:00")).getHours(), 14);
});

test("vencida, vence hoje e rótulos", () => {
  const agora = d("2026-11-27T12:00:00");
  assert.equal(estaVencida("2026-11-27T11:00:00", agora), true);
  assert.equal(estaVencida("2026-11-27T23:00:00", agora), false);
  assert.equal(estaVencida(undefined, agora), false);
  assert.equal(venceHoje("2026-11-27T23:00:00", agora), true);
  assert.equal(venceHoje("2026-11-27T11:00:00", agora), false);
  assert.equal(rotuloPrazo("2026-11-27T23:00:00", agora), "hoje 23:00");
  assert.equal(rotuloPrazo("2026-11-28T08:05:00", agora), "amanhã 08:05");
  assert.equal(rotuloPrazo("2026-12-03T23:00:00", agora), "3 dez 23:00");
});
