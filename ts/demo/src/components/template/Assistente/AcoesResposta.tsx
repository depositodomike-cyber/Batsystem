// Import Dependencies
import { useState } from "react";
import {
  CheckIcon,
  ClipboardDocumentIcon,
  DocumentTextIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";

// Local Imports
import { SalvarNaMemoriaButton } from "@/app/pages/ceo/SalvarNaMemoria";
import { PASTA_MEMORIA } from "@/app/pages/ceo/memoria-pastas";
import { gerarTranscricaoApi } from "@/services/api/transcricao";
import { semConexoesVault } from "@/utils/semConexoesVault";
import { nomeDoModelo, ROTULO_MODO, type ModeloUsado } from "@/services/api/aiModo";

// ----------------------------------------------------------------------
// Ações rápidas sob cada resposta do Assistente: copiar, salvar como nota no
// Repositório e transformar a conversa em ata. Nenhuma age fora do Oracle —
// enviar e-mail, agendar etc. o Assistente faz pela conversa, com aprovação.
// ----------------------------------------------------------------------

/** Título curto da nota a partir da pergunta do turno. */
function tituloDaPergunta(pergunta: string): string {
  const limpo = pergunta.replace(/\s+/g, " ").trim();
  if (!limpo) return "Resposta do Assistente";
  return limpo.length > 70 ? `${limpo.slice(0, 70).trimEnd()}…` : limpo;
}

/**
 * Copia com a API de área de transferência e, se ela for negada (permissão,
 * janela sem foco, alguns webviews), cai no `execCommand("copy")`.
 */
async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

const BOTAO =
  "dark:text-dark-300 dark:hover:bg-dark-600 dark:hover:text-dark-100 inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50";

/** "Alfred · Claude Haiku 4.5": só o nome nos modos manuais. */
function rotuloDoModelo(m: ModeloUsado): string {
  const nome = nomeDoModelo(m.provider, m.model);
  return m.modo === "alfred" || m.modo === "alfred_free"
    ? `${ROTULO_MODO[m.modo]} · ${nome}`
    : nome;
}

export function AcoesResposta({
  pergunta,
  resposta,
  modelo,
}: {
  pergunta: string;
  resposta: string;
  /** Modelo que de fato respondeu — mostrado discretamente no fim da linha. */
  modelo?: ModeloUsado;
}) {
  const [copiado, setCopiado] = useState(false);
  const [gerandoAta, setGerandoAta] = useState(false);
  const texto = semConexoesVault(resposta);
  const titulo = tituloDaPergunta(pergunta);

  const copiar = async () => {
    if (await copiarTexto(texto)) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } else {
      toast.error("Não foi possível copiar.");
    }
  };

  const transformarEmAta = async () => {
    setGerandoAta(true);
    try {
      const conversa = pergunta ? `Pergunta: ${pergunta}\n\nResposta: ${texto}` : texto;
      const r = await gerarTranscricaoApi({ texto: conversa });
      toast.success(`Ata “${r.titulo}” criada`, {
        description: r.salvo ? "Salva no Repositório, em Reuniões." : undefined,
        action: {
          label: "Copiar",
          onClick: () => void copiarTexto(r.ata),
        },
      });
    } catch {
      toast.error("Não foi possível gerar a ata. Tente de novo.");
    } finally {
      setGerandoAta(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1">
      <button type="button" className={BOTAO} onClick={() => void copiar()}>
        {copiado ? <CheckIcon className="size-3.5" /> : <ClipboardDocumentIcon className="size-3.5" />}
        {copiado ? "Copiado" : "Copiar"}
      </button>
      <SalvarNaMemoriaButton
        pasta={PASTA_MEMORIA.documento}
        titulo={titulo}
        conteudo={texto}
        rotulo="Salvar como nota"
        rotuloSalvo="Nota salva"
        semSeletorDePasta
        className="h-7! rounded-md! px-2! text-xs!"
      />
      <button
        type="button"
        className={BOTAO}
        disabled={gerandoAta}
        onClick={() => void transformarEmAta()}
      >
        <DocumentTextIcon className="size-3.5" />
        {gerandoAta ? "Gerando ata…" : "Transformar em ata"}
      </button>
      {modelo && (
        <span
          className="dark:text-dark-300 ms-auto truncate ps-2 text-xs text-gray-400"
          title={`Respondido por ${modelo.provider}/${modelo.model}${modelo.gratuito ? " (gratuito)" : ""}`}
        >
          via {rotuloDoModelo(modelo)}
        </span>
      )}
    </div>
  );
}
