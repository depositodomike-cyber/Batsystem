import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { app } from "electron";
import { pastaBinariosPostgres } from "../src/main/servicos/caminhos";
import { decodificar, descreverCodigo, iniciar, ultimasLinhas } from "../src/main/servicos/postgres";

test("descreverCodigo mostra crash do Windows em hexadecimal", () => {
  assert.equal(descreverCodigo(3221226505), "0xC0000409");
  assert.equal(descreverCodigo(1), "1");
  assert.equal(descreverCodigo(null, "SIGTERM"), "sinal SIGTERM");
  assert.equal(descreverCodigo(null), "sem código");
});

test("ultimasLinhas pega o fim sem linhas vazias e respeita o limite", () => {
  assert.equal(ultimasLinhas("a\r\n\r\nb\nc\n", 2), "b\nc");
  const longo = ultimasLinhas("x".repeat(2000), 6, 100);
  assert.equal(longo.length, 101);
  assert.ok(longo.startsWith("…"));
});

test("decodificar aceita UTF-8 e a página ANSI do Windows", () => {
  assert.equal(decodificar(Buffer.from("diretório", "utf8")), "diretório");
  assert.equal(decodificar(Buffer.from([0x64, 0x69, 0x72, 0x65, 0x74, 0xf3, 0x72, 0x69, 0x6f])), "diretório");
});

const temBinarios = existsSync(path.join(pastaBinariosPostgres(), "pg_ctl.exe"));

test(
  "falha na partida traz o motivo na mensagem e no pg_ctl.log",
  { skip: !temBinarios && "binários do postgres ausentes", timeout: 120_000 },
  async () => {
    // pgdata do perfil de teste não existe: o pg_ctl recusa a partida.
    const erro = await iniciar().then(
      () => null,
      (e: unknown) => e as Error,
    );
    assert.ok(erro, "a partida deveria falhar");
    assert.match(erro.message, /pg_ctl start falhou \(código 1\)/);
    assert.match(erro.message, /saída do pg_ctl: .*diretório/);
    assert.match(erro.message, /postgres\.exe direto: saída 2: /);
    const log = readFileSync(path.join(app.getPath("logs"), "pg_ctl.log"), "utf8");
    assert.match(log, /tentativa 5 falhou/);
    assert.match(log, /ambiente: /);
  },
);
