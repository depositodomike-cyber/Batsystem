import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import path from "path";
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";

/**
 * O código referencia assets estáticos com caminho absoluto a partir da raiz
 * (ex.: "/images/avatar/avatar-1.jpg"). Quando o app é servido numa subpasta
 * (base="/oracle/"), esses caminhos quebram (apontam para a raiz do domínio).
 * Este plugin reescreve "/images/", "/videos/" e "/md/" para incluir o `base`
 * APENAS no build (em dev base="/", então é no-op). Mantém o código-fonte
 * intacto e o dev funcionando.
 */
function baseAwareAbsoluteAssets(): Plugin {
  let base = "/";
  const dirs = ["images", "videos", "md"];
  return {
    name: "base-aware-absolute-assets",
    enforce: "post",
    configResolved(cfg) {
      base = cfg.base || "/";
    },
    transform(code, id) {
      if (base === "/" || id.includes("node_modules")) return null;
      if (!/\.(t|j)sx?$|\.css$/.test(id)) return null;
      let out = code;
      for (const d of dirs) {
        out = out
          .split('"/' + d + "/").join('"' + base + d + "/")
          .split("'/" + d + "/").join("'" + base + d + "/")
          .split("`/" + d + "/").join("`" + base + d + "/")
          .split("(/" + d + "/").join("(" + base + d + "/");
      }
      return out === code ? null : { code: out, map: null };
    },
  };
}

/**
 * Worker do Vosk (ativação por voz) como ARQUIVO próprio: `/wake/vosk-worker.js`.
 *
 * O vosk-browser embute o worker em base64 e o abre por `blob:`, que herda o
 * CSP da página. O código dele (Emscripten/embind) gera funções em tempo de
 * execução, o que exige 'unsafe-eval' — proibido no CSP do Oracle Desktop.
 * Servido como arquivo, o worker recebe um CSP só dele (desktop/src/main/
 * protocolo.ts), e o resto do app continua sem eval. Ver
 * src/components/template/PromptBar/useWakeWord.ts.
 */
function voskWorker(): Plugin {
  const ARQUIVO = "wake/vosk-worker.js";
  let codigo: string | null = null;
  const ler = () => {
    if (codigo) return codigo;
    const src = readFileSync(path.join(__dirname, "node_modules/vosk-browser/dist/vosk.js"), "utf8");
    const m = src.match(/createBase64WorkerFactory\('([A-Za-z0-9+/=]+)'/);
    if (!m) throw new Error("vosk-browser: worker embutido não encontrado (a versão mudou?)");
    codigo = Buffer.from(m[1], "base64").toString("latin1");
    return codigo;
  };
  return {
    name: "vosk-worker",
    configureServer(server) {
      server.middlewares.use("/" + ARQUIVO, (_req, res) => {
        res.setHeader("Content-Type", "text/javascript; charset=utf-8");
        res.end(ler());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: ARQUIVO, source: ler() });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react({
      babel: {},
    }),
    svgr(),
    tailwindcss(),
    baseAwareAbsoluteAssets(),
    voskWorker(),
  ],
  resolve: {
    alias: {
      "@": path.join(__dirname, "src"),
    },
  },
  // ffmpeg.wasm (editor de cortes): não deve ser pré-empacotado pelo Vite, senão
  // o worker interno quebra. O core é carregado via toBlobURL em runtime.
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
  },
  build: {
    chunkSizeWarningLimit: 10000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // if (id.includes("node_modules")) {
          // if (id.includes("react")) return "react";
          // if (id.includes("lodash")) return "lodash";
          // return "vendor";
          // }
          if (id.includes("/Accordion/")) {
            return "accordion";
          }
        },
      },
    },
  },
});
