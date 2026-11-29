// node --test src/app/pages/ceo/financeiro/modelo.test.ts  (npm run test:unit)
import { test } from "node:test";
import assert from "node:assert/strict";
import { avisosConexoes, brl, corValor, estadoTela, idade, porcentagem, resumoSincronizacao, secaoValida } from "./modelo.ts";

const conexao = (over: Record<string, unknown> = {}) =>
  ({
    id: "c1",
    provedor: "pluggy",
    nomeInstituicao: "Banco X",
    status: "ativa",
    sincronizando: false,
    mensagem: null,
    consentimentoExpiraEm: null,
    atualizadoNoProvedor: null,
    ultimaSincronizacao: "2026-11-28T10:00:00Z",
    contas: 1,
    criadoEm: "2026-11-01T00:00:00Z",
    ...over,
  }) as never;

const status = (over: Record<string, unknown> = {}) =>
  ({ configurado: true, provedor: "Meu Pluggy", conexoes: [], sincronizadoEm: null, sugerirSincronizacao: false, desatualizado: false, ...over }) as never;

test("valor ausente vira traço, nunca zero inventado", () => {
  assert.equal(brl(null), "—");
  assert.equal(brl(undefined), "—");
  assert.match(brl(1234.5), /1\.234,50/);
  assert.equal(porcentagem(null), "—");
  assert.equal(porcentagem(0.256), "26%");
});

test("estados obrigatórios da tela, na ordem certa", () => {
  assert.equal(estadoTela({ carregando: true, erro: null, status: null }), "carregando");
  assert.equal(estadoTela({ carregando: false, erro: "x", status: null }), "falha");
  assert.equal(estadoTela({ carregando: false, erro: null, status: status({ configurado: false }) }), "sem-configuracao");
  assert.equal(estadoTela({ carregando: false, erro: null, status: status() }), "sem-conexao");
  assert.equal(
    estadoTela({ carregando: false, erro: null, status: status({ conexoes: [conexao({ ultimaSincronizacao: null })] }) }),
    "primeira-sincronizacao",
  );
  assert.equal(estadoTela({ carregando: false, erro: null, status: status({ conexoes: [conexao()] }) }), "com-dados");
  // Recarregando com dados na tela não volta ao spinner.
  assert.equal(estadoTela({ carregando: true, erro: null, status: status({ conexoes: [conexao()] }) }), "com-dados");
});

test("avisos de conexão expirada, revogada, com falha e dados velhos", () => {
  const a = avisosConexoes(
    [conexao({ status: "expirada" }), conexao({ id: "c2", status: "revogada" }), conexao({ id: "c3", status: "erro", mensagem: "HTTP 503" })],
    false,
  );
  assert.deepEqual(a.map((x) => x.nivel), ["error", "error", "error"]);
  assert.match(a[2].texto, /HTTP 503/);
  assert.deepEqual(avisosConexoes([conexao()], true).map((x) => x.nivel), ["info"]);
  assert.deepEqual(avisosConexoes([conexao()], false), []);
});

test("seção inválida cai na visão geral", () => {
  assert.equal(secaoValida("movimentacoes"), "movimentacoes");
  assert.equal(secaoValida("qualquer"), "visao-geral");
  assert.equal(secaoValida(null), "visao-geral");
});

test("idade do dado e textos auxiliares", () => {
  const agora = Date.parse("2026-11-28T12:00:00Z");
  assert.equal(idade(null, agora), "nunca");
  assert.equal(idade("2026-11-28T11:30:00Z", agora), "há 30 min");
  assert.equal(idade("2026-11-28T09:00:00Z", agora), "há 3 h");
  assert.equal(idade("2026-11-25T12:00:00Z", agora), "há 3 dias");
  assert.match(corValor(10, "receita"), /emerald/);
  assert.match(corValor(-10, "transferencia_interna"), /gray-500/);
  assert.equal(resumoSincronizacao({ ok: true, novas: 2, atualizadas: 5, removidas: 1, mensagem: null }), "2 nova(s), 5 atualizada(s), 1 pendente(s) cancelada(s)");
  assert.equal(resumoSincronizacao({ ok: false, novas: 0, atualizadas: 0, removidas: 0, mensagem: "expirou" }), "expirou");
});
