import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpTrayIcon,
  DocumentTextIcon,
  Square2StackIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

import { IaModalShell } from "@/app/contexts/ia-modals/IaModalShell";
import { useIaModals } from "@/app/contexts/ia-modals/context";
import type { IaModalOpenPayload } from "@/app/contexts/ia-modals/context";
import { useDocumentoUpload } from "@/app/contexts/documento-upload/context";
import type { DocumentoUpload } from "@/app/contexts/documento-upload/context";
import { ArquivoUploadPanel } from "./ArquivoUploadPanel";
import type { ProcessarComo } from "./ArquivoUploadPanel";
import { ImportarNotasAutoadesivasPanel } from "./notas-autoadesivas/ImportarNotasAutoadesivasPanel";
import { useUploadStatusToast } from "./useUploadStatusToast";

// ----------------------------------------------------------------------
// Modal único de Upload (botão Upload do Topbar) — duas abas:
// • Arquivo: um dropzone que se adapta ao tipo (documento, ata ou áudio);
// • Notas Autoadesivas: importação do app do Windows, sem IA.
// Os painéis ficam montados ao mesmo tempo (inativos escondidos) para não
// perder progresso ao trocar de aba.
// ----------------------------------------------------------------------

export type UploadAba = "arquivo" | "notas";

/**
 * Abas pedidas por payload/deep link. Os ids antigos (`?fn=documento|audio|
 * transcricao`) caem na aba Arquivo; documento/transcricao também escolhem o
 * "Processar como".
 */
export type UploadAbaPedida =
  | UploadAba
  | "documento"
  | "audio"
  | "transcricao"
  | "upload";

// Id registrado em ia-modals/registry — usado para restaurar a janela a partir
// do toast de status.
const UPLOAD_MODAL_ID = "upload";

const CONTINUE_NAVEGANDO = "Você pode continuar navegando.";

export interface UploadModalPayload {
  aba?: UploadAbaPedida;
}

interface Props {
  isOpen: boolean;
  close: () => void;
  onMinimize?: () => void;
  /** Aba inicial (deep link `?fn=documento|audio|transcricao|upload`). */
  payload?: IaModalOpenPayload;
}

const ABAS: { id: UploadAba; label: string; Icon: typeof DocumentTextIcon }[] = [
  { id: "arquivo", label: "Arquivo", Icon: DocumentTextIcon },
  { id: "notas", label: "Notas Autoadesivas", Icon: Square2StackIcon },
];

function abaPedida(payload?: IaModalOpenPayload): UploadAbaPedida | undefined {
  return payload && typeof payload === "object" && "aba" in payload
    ? (payload.aba as UploadAbaPedida | undefined)
    : undefined;
}

function abaInicial(payload?: IaModalOpenPayload): UploadAba {
  return abaPedida(payload) === "notas" ? "notas" : "arquivo";
}

export function UploadModal({ isOpen, close, onMinimize, payload }: Props) {
  const [aba, setAba] = useState<UploadAba>(() => abaInicial(payload));
  const [busyDocumento, setBusyDocumento] = useState(false);
  const [busyAudio, setBusyAudio] = useState(false);
  const [busyTranscricao, setBusyTranscricao] = useState(false);
  const [busyNotas, setBusyNotas] = useState(false);
  const [processarComo, setProcessarComo] = useState<ProcessarComo>("documento");
  const { abrirDocumento } = useDocumentoUpload();
  const { restore } = useIaModals();
  const { mostrarCarregando, concluir, falhar, encerrar } =
    useUploadStatusToast();

  const busyArquivo = busyDocumento || busyAudio || busyTranscricao;
  const busy = busyArquivo || busyNotas;

  // Deep link / reabertura com payload: sincroniza a aba pedida (e, para os
  // ids antigos, o "Processar como"). Sem payload, mantém onde a pessoa estava.
  useEffect(() => {
    if (!isOpen || !payload) return;
    setAba(abaInicial(payload));
    const pedida = abaPedida(payload);
    if (pedida === "documento" || pedida === "transcricao") {
      setProcessarComo(pedida);
    }
  }, [isOpen, payload]);

  const abrirUpload = useCallback(() => restore(UPLOAD_MODAL_ID), [restore]);

  // Minimizado, o progresso migra para um toast no rodapé; ao restaurar, o
  // spinner do painel volta a ser a única indicação.
  useEffect(() => {
    if (isOpen) {
      encerrar();
      return;
    }
    if (busyDocumento) {
      mostrarCarregando("Organizando o documento…", CONTINUE_NAVEGANDO);
    } else if (busyAudio) {
      mostrarCarregando("Transcrevendo o áudio…", CONTINUE_NAVEGANDO);
    } else if (busyTranscricao) {
      mostrarCarregando("Gerando a ATA estratégica…", CONTINUE_NAVEGANDO);
    } else if (busyNotas) {
      mostrarCarregando("Importando as Notas Autoadesivas…", CONTINUE_NAVEGANDO);
    }
  }, [
    isOpen,
    busyDocumento,
    busyAudio,
    busyTranscricao,
    busyNotas,
    mostrarCarregando,
    encerrar,
  ]);

  const fechar = () => {
    if (busy) return;
    close();
  };

  const onBusyDocumento = useCallback((v: boolean) => setBusyDocumento(v), []);
  const onBusyAudio = useCallback((v: boolean) => setBusyAudio(v), []);
  const onBusyTranscricao = useCallback(
    (v: boolean) => setBusyTranscricao(v),
    [],
  );
  const onBusyNotas = useCallback((v: boolean) => setBusyNotas(v), []);

  const onDocumentoPronto = useCallback(
    (upload: DocumentoUpload) => {
      // Aberto: termina o fluxo levando direto à tela existente de resultado.
      if (isOpen) {
        encerrar();
        close();
        abrirDocumento(upload);
        return;
      }
      // Minimizado: não interrompe o que o usuário está fazendo; o toast de
      // status vira o aviso de conclusão. Converter antes de `close()`, que
      // desmonta o modal e dispara a limpeza do toast.
      concluir(
        "Documento pronto",
        "O resumo foi criado e está pronto para visualização.",
        { label: "Visualizar", onClick: () => abrirDocumento(upload) },
      );
      close();
    },
    [abrirDocumento, close, concluir, encerrar, isOpen],
  );

  // Áudio e Transcrição mantêm o resultado dentro do modal: quando minimizado,
  // o toast só oferece o caminho de volta para a janela.
  const onResultadoNoModal = useCallback(
    (pronto: string, { titulo, salvo }: { titulo: string; salvo: boolean }) => {
      if (isOpen) return;
      concluir(
        pronto,
        salvo
          ? `${titulo} — guardado no Repositório (Reuniões).`
          : `${titulo} — não foi possível salvar no Repositório.`,
        { label: "Abrir", onClick: abrirUpload },
      );
    },
    [abrirUpload, concluir, isOpen],
  );

  const onAudioPronto = useCallback(
    (r: { titulo: string; salvo: boolean }) =>
      onResultadoNoModal("Resumo do áudio pronto", r),
    [onResultadoNoModal],
  );

  const onTranscricaoPronta = useCallback(
    (r: { titulo: string; salvo: boolean }) =>
      onResultadoNoModal("ATA pronta", r),
    [onResultadoNoModal],
  );

  const onFalha = useCallback(
    (mensagem: string) => {
      if (isOpen) return;
      falhar(mensagem, { label: "Abrir", onClick: abrirUpload });
    },
    [abrirUpload, falhar, isOpen],
  );

  return (
    <IaModalShell
      isOpen={isOpen}
      close={fechar}
      onMinimize={onMinimize}
      closeDisabled={busy}
      // Só o X fecha; clique fora e Escape não descartam o upload, e a janela
      // fica montada para preservar o progresso.
      dismissable={false}
      keepMounted
      title="Upload"
      icon={ArrowUpTrayIcon}
      belowHeader={
        ABAS.length > 1 ? (
          <div
            role="tablist"
            className="dark:border-dark-600 flex gap-1 overflow-x-auto border-b border-gray-200 px-4 pt-3 sm:px-5"
          >
            {ABAS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={aba === id}
                disabled={busy && aba !== id}
                onClick={() => setAba(id)}
                className={clsx(
                  "text-xs-plus inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 font-medium transition-colors",
                  aba === id
                    ? "border-primary-500 text-primary-600 dark:text-primary-400 bg-primary-500/10 dark:bg-primary-500/10"
                    : "dark:text-dark-300 dark:hover:text-dark-100 border-transparent text-gray-500 hover:text-gray-800",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      <div>
        <div
          role="tabpanel"
          hidden={aba !== "arquivo"}
          className={clsx(aba !== "arquivo" && "hidden")}
        >
          <ArquivoUploadPanel
            minimizado={!isOpen}
            processarComo={processarComo}
            onProcessarComoChange={setProcessarComo}
            onBusyDocumento={onBusyDocumento}
            onBusyAudio={onBusyAudio}
            onBusyTranscricao={onBusyTranscricao}
            onDocumentoPronto={onDocumentoPronto}
            onAudioPronto={onAudioPronto}
            onTranscricaoPronta={onTranscricaoPronta}
            onFalha={onFalha}
          />
        </div>
        <div
          role="tabpanel"
          hidden={aba !== "notas"}
          className={clsx(aba !== "notas" && "hidden")}
        >
          <ImportarNotasAutoadesivasPanel
            onBusyChange={onBusyNotas}
            onConcluir={close}
          />
        </div>
      </div>
    </IaModalShell>
  );
}
