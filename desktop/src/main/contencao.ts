import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { app } from "electron";

/**
 * O Oracle NÃO pode rodar dentro do contêiner de outro app empacotado (MSIX).
 *
 * Aberto a partir de um app desses (ex.: o app Claude, ao instalar ou abrir o
 * Oracle pelo Claude Code), o processo herda a virtualização de arquivos: o
 * que ele cria em %APPDATA% vai parar em
 * `%LOCALAPPDATA%\Packages\<pacote>\LocalCache\Roaming`, enquanto arquivos que
 * já existiam na pasta real são alterados no lugar. Resultado: dois perfis do
 * Oracle e um `pgdata` misturado — o banco real ficou apontando para um WAL
 * que só existia na cópia virtual ("could not locate a valid checkpoint
 * record", postgres abortando com 0xC0000409 a cada abertura normal).
 *
 * A detecção testa o próprio desvio: cria um arquivo-sonda em %APPDATA% e
 * procura por ele nas pastas LocalCache dos pacotes. O processo do app Claude
 * não tem identidade de pacote (GetCurrentPackageFullName não acusa nada),
 * então não dá para perguntar ao Windows — só observar.
 */

/** Pacote cujo LocalCache recebe as gravações deste processo em %APPDATA%, ou null. */
export function pacoteQueVirtualiza(
  appData = process.env.APPDATA ?? "",
  localAppData = process.env.LOCALAPPDATA ?? "",
): string | null {
  if (process.platform !== "win32" || !appData || !localAppData) return null;
  const nome = `.oracle-sonda-${process.pid}-${Date.now()}.tmp`;
  const sonda = path.join(appData, nome);
  try {
    writeFileSync(sonda, "sonda");
  } catch {
    return null;
  }
  try {
    const pacotes = path.join(localAppData, "Packages");
    let nomes: string[] = [];
    try {
      nomes = readdirSync(pacotes);
    } catch {
      return null;
    }
    for (const p of nomes) {
      if (existsSync(path.join(pacotes, p, "LocalCache", "Roaming", nome))) return p;
    }
    return null;
  } finally {
    rmSync(sonda, { force: true });
  }
}

/**
 * Trava contra laço: se a cópia reaberta pelo Explorer também se achar
 * contida, não reabre de novo. Fica na raiz do perfil do usuário, que não é
 * virtualizada (só AppData e HKCU são).
 */
const TRAVA = () => path.join(os.homedir(), ".oracle-reaberto-fora-do-conteiner");
const JANELA_TRAVA_MS = 60_000;

function reabertoHaPouco(): boolean {
  try {
    const t = Number(readFileSync(TRAVA(), "utf8"));
    return Number.isFinite(t) && Date.now() - t < JANELA_TRAVA_MS;
  } catch {
    return false;
  }
}

/**
 * Se este processo está contido no pacote de outro app, reabre o Oracle pelo
 * Explorer (que roda fora de qualquer contêiner) e devolve true: quem chamou
 * deve encerrar sem tocar em nada do perfil. Só no app instalado.
 */
export function reabrirForaDoConteinerSePreciso(): boolean {
  if (!app.isPackaged || process.platform !== "win32") return false;
  const pacote = pacoteQueVirtualiza();
  if (!pacote) return false;
  if (reabertoHaPouco()) {
    // Já tentamos: segue contido, mas não entra em laço. Registra no stderr.
    console.error(`[contencao] Oracle segue contido no pacote ${pacote} após reabrir pelo Explorer.`);
    return false;
  }
  try {
    writeFileSync(TRAVA(), String(Date.now()));
  } catch {
    // sem trava: no pior caso, uma reabertura a mais
  }
  console.error(`[contencao] Oracle aberto dentro do pacote ${pacote}; reabrindo pelo Explorer.`);
  const explorer = path.join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
  const p = spawn(explorer, [process.execPath], { detached: true, stdio: "ignore", windowsHide: false });
  p.unref();
  return true;
}
