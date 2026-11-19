import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pacoteQueVirtualiza } from "../src/main/contencao";

test("sem desvio de %APPDATA%: não acusa pacote e não deixa a sonda", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "oracle-contencao-"));
  const appData = path.join(base, "Roaming");
  const local = path.join(base, "Local");
  mkdirSync(appData);
  mkdirSync(path.join(local, "Packages", "Outro_abc", "LocalCache", "Roaming"), { recursive: true });
  assert.equal(pacoteQueVirtualiza(appData, local), null);
  assert.deepEqual(readdirSync(appData), []);
});

test(
  "com desvio (LocalCache\Roaming do pacote recebe o que se grava em %APPDATA%): acusa o pacote",
  { skip: process.platform !== "win32" && "só no Windows" },
  () => {
    const base = mkdtempSync(path.join(os.tmpdir(), "oracle-contencao-"));
    const appData = path.join(base, "Roaming");
    const local = path.join(base, "Local");
    mkdirSync(appData);
    const cache = path.join(local, "Packages", "Claude_pzs8sxrjxfjjc", "LocalCache");
    mkdirSync(cache, { recursive: true });
    // Junção: o "LocalCache\Roaming" do pacote enxerga o mesmo que o %APPDATA%.
    execFileSync("cmd.exe", ["/c", "mklink", "/J", path.join(cache, "Roaming"), appData], { stdio: "ignore" });
    assert.equal(pacoteQueVirtualiza(appData, local), "Claude_pzs8sxrjxfjjc");
    assert.deepEqual(readdirSync(appData), []);
  },
);
