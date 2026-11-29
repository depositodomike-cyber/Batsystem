// Credenciais do app de uma integração (Spotify) gravadas sem trocar o banco:
// só a lista fechada de integrações/campos passa, com formato conferido.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  salvarCredenciaisIntegracao,
  validarCredenciais,
  type DepsCredenciais,
} from "../src/main/servicos/credenciaisIntegracao";
import { filtrarVariaveis, type ConfigBackend } from "../src/main/servicos/segredos";

const ID = "0123456789abcdef0123456789abcdef";
const SECRET = "fedcba9876543210fedcba9876543210";

describe("credenciais de integração", () => {
  it("aceita o Spotify e mapeia para as variáveis da API", () => {
    assert.deepEqual(validarCredenciais("spotify", { clientId: ` ${ID} `, clientSecret: SECRET }), {
      ok: true,
      integracao: "spotify",
      rotulo: "Spotify",
      env: { SPOTIFY_CLIENT_ID: ID, SPOTIFY_CLIENT_SECRET: SECRET },
    });
  });

  it("aceita a Pluggy (Financeiro) e mapeia para PLUGGY_CLIENT_ID/SECRET", () => {
    const id = "3f1c2a9e-1111-2222-3333-444455556666";
    const secret = "pluggy_sk_AbCdEf0123456789xyz";
    assert.deepEqual(validarCredenciais("pluggy", { clientId: id, clientSecret: secret }), {
      ok: true,
      integracao: "pluggy",
      rotulo: "Pluggy",
      env: { PLUGGY_CLIENT_ID: id, PLUGGY_CLIENT_SECRET: secret },
    });
    assert.equal(validarCredenciais("pluggy", { clientId: id, clientSecret: `${secret}\nNODE_OPTIONS=x` }).ok, false);
  });

  it("variáveis da Pluggy passam pela allowlist da API; vizinhas não", () => {
    assert.deepEqual(
      filtrarVariaveis({ PLUGGY_CLIENT_ID: "a", PLUGGY_CLIENT_SECRET: "b", PLUGGY_API_URL: "c", PLUGGY_ITEM_ID: "d", PLUGGY_OUTRA: "x" }),
      { PLUGGY_CLIENT_ID: "a", PLUGGY_CLIENT_SECRET: "b", PLUGGY_API_URL: "c", PLUGGY_ITEM_ID: "d" },
    );
  });

  it("recusa integração fora da lista (inclusive nomes herdados de Object)", () => {
    for (const i of ["google", "constructor", "__proto__", 42, null]) {
      assert.equal(validarCredenciais(i, { clientId: ID, clientSecret: SECRET }).ok, false);
    }
  });

  it("recusa campo extra (ex.: tentar gravar outra variável da API)", () => {
    const r = validarCredenciais("spotify", { clientId: ID, clientSecret: SECRET, JWT_SECRET: "x" });
    assert.equal(r.ok, false);
  });

  it("recusa valores fora do formato (vazio, espaços, quebra de linha, curto)", () => {
    for (const v of ["", "abc", `${ID}\nNODE_OPTIONS=x`, "a b c d e f g h i j k l m n o p", 123]) {
      assert.equal(validarCredenciais("spotify", { clientId: v, clientSecret: SECRET }).ok, false);
    }
    assert.equal(validarCredenciais("spotify", "texto").ok, false);
    assert.equal(validarCredenciais("spotify", [ID, SECRET]).ok, false);
  });
});

describe("gravação das credenciais (efeitos)", () => {
  const base = (): ConfigBackend => ({
    pgSenha: "pg",
    pgSenhaApp: "app",
    seedFeito: true,
    env: { JWT_SECRET: "jwt", ENCRYPTION_KEY: "enc", DESKTOP_CHAVE_PRIVADA: "chave" },
  });

  function montar(opcoes: { confirmar?: boolean; modo?: string; fase?: string } = {}) {
    let disco = base();
    const gravacoes: ConfigBackend[] = [];
    const estado = { modo: opcoes.modo ?? "embutido", fase: opcoes.fase ?? "pronto", erro: null as string | null };
    let reinicios = 0;
    let durante: (() => void) | null = null;
    const deps: DepsCredenciais = {
      estado: () => estado,
      lerConfig: () => structuredClone(disco),
      salvarConfig: (c) => {
        disco = structuredClone(c);
        gravacoes.push(structuredClone(c));
      },
      reiniciar: async () => {
        reinicios++;
      },
      confirmar: async () => {
        durante?.();
        return opcoes.confirmar ?? true;
      },
    };
    return {
      deps,
      estado,
      gravacoes,
      disco: () => disco,
      reinicios: () => reinicios,
      enquantoDialogo: (fn: () => void) => {
        durante = fn;
      },
      mudarDisco: (fn: (c: ConfigBackend) => void) => fn(disco),
    };
  }
  const campos = { clientId: ID, clientSecret: SECRET };

  it("grava só as variáveis do Spotify e preserva os segredos existentes", async () => {
    const m = montar();
    const r = await salvarCredenciaisIntegracao(null, "spotify", campos, m.deps);
    assert.equal(r.ok, true);
    assert.deepEqual(m.disco().env, {
      JWT_SECRET: "jwt",
      ENCRYPTION_KEY: "enc",
      DESKTOP_CHAVE_PRIVADA: "chave",
      SPOTIFY_CLIENT_ID: ID,
      SPOTIFY_CLIENT_SECRET: SECRET,
    });
    assert.equal(m.reinicios(), 1);
  });

  it("cancelar no diálogo não grava nem reinicia", async () => {
    const m = montar({ confirmar: false });
    const r = await salvarCredenciaisIntegracao(null, "spotify", campos, m.deps);
    assert.deepEqual(r, { ok: false, mensagem: "Cancelado." });
    assert.equal(m.gravacoes.length, 0);
    assert.equal(m.reinicios(), 0);
  });

  it("recusa com a API de desenvolvimento ou servidor fora do ar", async () => {
    for (const o of [{ modo: "externo" }, { fase: "iniciando" }]) {
      const m = montar(o);
      const r = await salvarCredenciaisIntegracao(null, "spotify", campos, m.deps);
      assert.equal(r.ok, false);
      assert.equal(m.gravacoes.length, 0);
    }
  });

  it("regressão: configuração alterada durante o diálogo não é revertida", async () => {
    const m = montar();
    m.enquantoDialogo(() =>
      m.mudarDisco((c) => {
        c.env.JWT_SECRET = "jwt-novo";
        c.env.DESKTOP_CHAVE_PRIVADA = "chave-nova";
        c.seedFeito = false;
      }),
    );
    await salvarCredenciaisIntegracao(null, "spotify", campos, m.deps);
    assert.equal(m.disco().env.JWT_SECRET, "jwt-novo");
    assert.equal(m.disco().env.DESKTOP_CHAVE_PRIVADA, "chave-nova");
    assert.equal(m.disco().seedFeito, false);
    assert.equal(m.disco().env.SPOTIFY_CLIENT_ID, ID);
  });

  it("servidor que caiu durante o diálogo: não grava", async () => {
    const m = montar();
    m.enquantoDialogo(() => {
      m.estado.fase = "parado";
    });
    const r = await salvarCredenciaisIntegracao(null, "spotify", campos, m.deps);
    assert.equal(r.ok, false);
    assert.equal(m.gravacoes.length, 0);
  });
});
