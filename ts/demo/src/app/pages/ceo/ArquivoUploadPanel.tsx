import { useCallback, useRef, useState } from "react";
import {
  ArrowUpTrayIcon,
  DocumentTextIcon,
  MicrophoneIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

import type { DocumentoUpload } from "@/app/contexts/documento-upload/context";
import { isFeatureTemporarilyDisabled } from "@/app/data/temporarilyDisabledFeatures";
import { DocumentoUploadPanel } from "./DocumentoUploadPanel";
import { AudioUploadPanel } from "./AudioUploadPanel";
import { TranscricaoUploadPanel } from "./TranscricaoUploadPanel";

// ----------------------------------------------------------------------
// Aba "Arquivo" do UploadModal: um único dropzone que se adapta ao tipo do
// arquivo. Áudio/vídeo → transcrição + resumo (POST /ai/audio). Texto, PDF,
// DOCX ou texto colado → a pessoa escolhe "Processar como" Documento
// (POST /ai/documento) ou Ata de reunião (POST /ai/transcricao).
//
// Os três painéis ficam montados (inativos escondidos) para não perder
// progresso nem resultado ao trocar de arquivo ou de modo.
// ----------------------------------------------------------------------

export type ProcessarComo = "documento" | "transcricao";
type Fluxo = ProcessarComo | "audio";

const AUDIO_DESLIGADO = isFeatureTemporarilyDisabled("memoryUploadAudio");
const TRANSCRICAO_DESLIGADA = isFeatureTemporarilyDisabled(
  "memoryUploadTranscript",
);

const EXT_TEXTO = [".txt", ".md", ".markdown", ".pdf", ".docx", ".csv", ".json", ".log"];
const EXT_MIDIA = [
  ".mp3", ".m4a", ".wav", ".ogg", ".oga", ".opus", ".aac", ".flac", ".weba",
  ".mp4", ".mov", ".webm", ".mkv", ".mpeg", ".mpga", ".avi",
];

const ACCEPT = [...EXT_TEXTO, ...(AUDIO_DESLIGADO ? [] : ["audio/*", "video/*"])].join(",");

function extensao(nome: string): string {
  const i = nome.lastIndexOf(".");
  return i >= 0 ? nome.slice(i).toLowerCase() : "";
}

function ehMidia(f: File): boolean {
  return (
    f.type.startsWith("audio/") ||
    f.type.startsWith("video/") ||
    EXT_MIDIA.includes(extensao(f.name))
  );
}

function ehTexto(f: File): boolean {
  return EXT_TEXTO.includes(extensao(f.name));
}

function tamanho(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface ArquivoUploadPanelProps {
  /** Modal recolhido no dock: o aviso de desfecho fica a cargo do toast de status. */
  minimizado: boolean;
  processarComo: ProcessarComo;
  onProcessarComoChange: (v: ProcessarComo) => void;
  onBusyDocumento: (busy: boolean) => void;
  onBusyAudio: (busy: boolean) => void;
  onBusyTranscricao: (busy: boolean) => void;
  onDocumentoPronto: (upload: DocumentoUpload) => void;
  onAudioPronto: (r: { titulo: string; salvo: boolean }) => void;
  onTranscricaoPronta: (r: { titulo: string; salvo: boolean }) => void;
  onFalha: (mensagem: string) => void;
}

export function ArquivoUploadPanel({
  minimizado,
  processarComo,
  onProcessarComoChange,
  onBusyDocumento,
  onBusyAudio,
  onBusyTranscricao,
  onDocumentoPronto,
  onAudioPronto,
  onTranscricaoPronta,
  onFalha,
}: ArquivoUploadPanelProps) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [aviso, setAviso] = useState("");
  const [arrastando, setArrastando] = useState(false);
  const [busy, setBusy] = useState<Record<Fluxo, boolean>>({
    documento: false,
    audio: false,
    transcricao: false,
  });
  const [resultado, setResultado] = useState<Record<Fluxo, boolean>>({
    documento: false,
    audio: false,
    transcricao: false,
  });
  const inputRef = useRef<HTMLInputElement>(null);

  const modo: ProcessarComo = TRANSCRICAO_DESLIGADA ? "documento" : processarComo;
  const fluxo: Fluxo = arquivo && ehMidia(arquivo) ? "audio" : modo;
  // Rodando ou com resultado na tela: o painel ativo ocupa a aba sozinho.
  const mostrarEntrada = !busy[fluxo] && !resultado[fluxo];

  // Cada painel avisa o próprio estado; repassamos ao modal (X/abas/toast).
  const marcarBusy = useCallback(
    (f: Fluxo, repassar: (v: boolean) => void) => (v: boolean) => {
      setBusy((b) => (b[f] === v ? b : { ...b, [f]: v }));
      repassar(v);
    },
    [],
  );
  const busyDocumento = useCallback(
    (v: boolean) => marcarBusy("documento", onBusyDocumento)(v),
    [marcarBusy, onBusyDocumento],
  );
  const busyAudio = useCallback(
    (v: boolean) => marcarBusy("audio", onBusyAudio)(v),
    [marcarBusy, onBusyAudio],
  );
  const busyTranscricao = useCallback(
    (v: boolean) => marcarBusy("transcricao", onBusyTranscricao)(v),
    [marcarBusy, onBusyTranscricao],
  );
  // O arquivo é de um envio só: quem gerou resultado não deve reaparecer
  // pré-selecionado ao voltar para a entrada.
  const marcarResultado = useCallback((f: Fluxo, v: boolean) => {
    setResultado((r) => (r[f] === v ? r : { ...r, [f]: v }));
    if (v) setArquivo(null);
  }, []);
  const resultadoAudio = useCallback(
    (v: boolean) => marcarResultado("audio", v),
    [marcarResultado],
  );
  const resultadoTranscricao = useCallback(
    (v: boolean) => marcarResultado("transcricao", v),
    [marcarResultado],
  );
  const limpar = useCallback(() => setArquivo(null), []);

  const escolher = (f: File | undefined | null) => {
    setAviso("");
    if (!f) return;
    if (ehMidia(f)) {
      if (AUDIO_DESLIGADO) {
        setAviso("Upload de áudio e vídeo está indisponível no momento.");
        return;
      }
    } else if (!ehTexto(f)) {
      setAviso(
        "Formato não suportado. Envie .txt, .md, .pdf, .docx, .csv, .json, .log" +
          (AUDIO_DESLIGADO ? "." : " ou um áudio/vídeo."),
      );
      return;
    }
    setArquivo(f);
  };

  const painel = (f: Fluxo) =>
    clsx(fluxo !== f && "hidden");

  return (
    <div className="flex flex-col gap-3">
      {mostrarEntrada && (
        <>
          <div
            role="button"
            tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setArrastando(true);
            }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastando(false);
              escolher(e.dataTransfer.files?.[0]);
            }}
            className={clsx(
              "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors outline-hidden",
              "focus-visible:ring-primary-500/50 focus-visible:ring-2",
              arrastando
                ? "border-primary-400 bg-primary-50 dark:bg-primary-500/10"
                : "dark:border-dark-500 dark:hover:border-dark-400 border-gray-300 hover:border-gray-400",
            )}
          >
            {arquivo ? (
              <>
                {fluxo === "audio" ? (
                  <MicrophoneIcon className="size-7 text-gray-400" />
                ) : (
                  <DocumentTextIcon className="size-7 text-gray-400" />
                )}
                <span className="dark:text-dark-100 flex max-w-full items-center gap-1.5 text-sm font-medium text-gray-700">
                  <span className="truncate">{arquivo.name}</span>
                  <span className="dark:text-dark-300 shrink-0 text-xs font-normal text-gray-400">
                    · {tamanho(arquivo.size)}
                  </span>
                  <button
                    type="button"
                    aria-label="Remover arquivo"
                    onClick={(e) => {
                      e.stopPropagation();
                      limpar();
                    }}
                    className="dark:hover:bg-dark-600 shrink-0 rounded-full p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                  >
                    <XMarkIcon className="size-4" />
                  </button>
                </span>
                <span className="dark:text-dark-300 text-xs text-gray-400">
                  Clique ou arraste outro arquivo para trocar.
                </span>
              </>
            ) : (
              <>
                <ArrowUpTrayIcon className="size-7 text-gray-400" />
                <span className="dark:text-dark-100 text-sm font-medium text-gray-700">
                  Arraste um arquivo ou clique para escolher
                </span>
                <span className="dark:text-dark-300 text-xs text-gray-400">
                  PDF, DOCX, TXT, MD, CSV, JSON
                  {AUDIO_DESLIGADO ? "" : " · áudio ou vídeo (MP3, M4A, WAV, MP4…)"}
                </span>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                escolher(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          {aviso && (
            <div className="text-xs-plus rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400">
              {aviso}
            </div>
          )}

          {fluxo !== "audio" && !TRANSCRICAO_DESLIGADA && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="dark:text-dark-200 text-xs-plus font-medium text-gray-600">
                Processar como:
              </span>
              <div
                role="radiogroup"
                aria-label="Processar como"
                className="dark:bg-dark-800 inline-flex rounded-lg bg-gray-100 p-0.5"
              >
                {(
                  [
                    ["documento", "Documento"],
                    ["transcricao", "Ata de reunião (transcrição)"],
                  ] as const
                ).map(([id, rotulo]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={modo === id}
                    onClick={() => onProcessarComoChange(id)}
                    className={clsx(
                      "text-xs-plus rounded-md px-3 py-1 font-medium transition-colors",
                      modo === id
                        ? "bg-primary-500/15 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400"
                        : "dark:text-dark-300 dark:hover:text-dark-100 text-gray-500 hover:text-gray-800",
                    )}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className={painel("documento")}>
        <DocumentoUploadPanel
          arquivo={fluxo === "documento" ? arquivo : null}
          onLimparArquivo={limpar}
          onBusyChange={busyDocumento}
          onFinished={onDocumentoPronto}
          onFailed={onFalha}
        />
      </div>
      {!AUDIO_DESLIGADO && (
        <div className={painel("audio")}>
          <AudioUploadPanel
            arquivo={fluxo === "audio" ? arquivo : null}
            onLimparArquivo={limpar}
            onResultadoChange={resultadoAudio}
            onBusyChange={busyAudio}
            minimizado={minimizado}
            onFinished={onAudioPronto}
            onFailed={onFalha}
          />
        </div>
      )}
      {!TRANSCRICAO_DESLIGADA && (
        <div className={painel("transcricao")}>
          <TranscricaoUploadPanel
            arquivo={fluxo === "transcricao" ? arquivo : null}
            onLimparArquivo={limpar}
            onResultadoChange={resultadoTranscricao}
            onBusyChange={busyTranscricao}
            minimizado={minimizado}
            onFinished={onTranscricaoPronta}
            onFailed={onFalha}
          />
        </div>
      )}
    </div>
  );
}
