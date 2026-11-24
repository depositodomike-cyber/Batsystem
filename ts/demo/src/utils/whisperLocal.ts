// ----------------------------------------------------------------------
// Ditado local — Whisper (OpenAI, open source, MIT) rodando no próprio app
// com o transformers.js (onnxruntime-web, WebAssembly).
//
// É o que faz o ditado do Oracle Desktop funcionar SEM chave: o Electron não
// tem o reconhecimento de fala do Chrome, e antes disso a única saída era
// mandar o áudio para o Whisper pago da OpenAI. Agora o áudio é transcrito
// aqui mesmo e não sai do computador.
//
// O modelo (~80 MB) é baixado uma vez do Hugging Face e fica no cache do
// navegador. A biblioteca é carregada sob demanda (import dinâmico) para não
// pesar o app de quem não usa o ditado.
// ----------------------------------------------------------------------

/** Whisper multilíngue (base), quantizado: bom em português e leve o bastante para CPU. */
const MODELO = "onnx-community/whisper-base";
const TAXA = 16_000;

type Asr = (
  audio: Float32Array,
  opts: { language: string; task: "transcribe"; chunk_length_s?: number },
) => Promise<{ text: string } | { text: string }[]>;

let asrPromise: Promise<Asr> | null = null;

export interface ProgressoModelo {
  /** 0–100, somando todos os arquivos do modelo. */
  pct: number;
}

export function whisperLocalSuportado(): boolean {
  return typeof WebAssembly !== "undefined" && typeof AudioContext !== "undefined";
}

/**
 * Carrega (e na primeira vez baixa) o modelo. Pode ser chamado antes do
 * ditado para esquentar; chamadas repetidas reaproveitam a mesma carga.
 */
export function prepararWhisperLocal(onProgresso?: (p: ProgressoModelo) => void): Promise<Asr> {
  asrPromise ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    // Só modelos do Hugging Face; nada de procurar em /models do próprio app.
    env.allowLocalModels = false;
    const arquivos = new Map<string, { carregado: number; total: number }>();
    const asr = await pipeline("automatic-speech-recognition", MODELO, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status !== "progress" || !p.file || !p.total) return;
        arquivos.set(p.file, { carregado: p.loaded ?? 0, total: p.total });
        let c = 0;
        let t = 0;
        for (const a of arquivos.values()) {
          c += a.carregado;
          t += a.total;
        }
        onProgresso?.({ pct: t ? Math.round((c / t) * 100) : 0 });
      },
    });
    return asr as unknown as Asr;
  })();
  // Falhou (sem rede no primeiro uso, etc.): deixa tentar de novo depois.
  asrPromise.catch(() => {
    asrPromise = null;
  });
  return asrPromise;
}

/** Decodifica o áudio gravado (webm/opus) para mono 16 kHz, o formato do Whisper. */
async function paraMono16k(audio: Blob): Promise<Float32Array> {
  const ctx = new AudioContext({ sampleRate: TAXA });
  try {
    const buf = await ctx.decodeAudioData(await audio.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0);
    const a = buf.getChannelData(0);
    const b = buf.getChannelData(1);
    const mono = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) mono[i] = (a[i] + b[i]) / 2;
    return mono;
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

/** Transcreve o trecho gravado. `idioma`: "pt" ou "en". */
export async function transcreverLocal(
  audio: Blob,
  idioma: "pt" | "en",
  onProgresso?: (p: ProgressoModelo) => void,
): Promise<string> {
  const [asr, amostras] = await Promise.all([prepararWhisperLocal(onProgresso), paraMono16k(audio)]);
  const r = await asr(amostras, {
    language: idioma === "en" ? "english" : "portuguese",
    task: "transcribe",
    chunk_length_s: 30,
  });
  const texto = Array.isArray(r) ? r.map((x) => x.text).join(" ") : r.text;
  return (texto ?? "").trim();
}
