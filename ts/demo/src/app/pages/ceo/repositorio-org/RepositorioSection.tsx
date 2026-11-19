// Import Dependencies
import { EyeIcon } from "@heroicons/react/24/outline";

// Local Imports
import { Button } from "@/components/ui";
import { SectionCard } from "../configuracoes-ui";
import { PastaLocalPanel } from "../PastaLocalPanel";
import { useDocumentosOrg } from "./useDocumentosOrg";

// ----------------------------------------------------------------------
// Configurações → Geral → Repositório
//
// O Repositório é a pasta local escolhida para cada repositório, como era
// antes da base no servidor: o grafo, a lista e a IA leem dela. Vale em
// qualquer escopo (organização ou pessoal). Documentos que já tinham sido
// enviados ao servidor continuam visíveis em "Ver documentos enviados"
// (`RepositorioArquivos`, via `?vista=arquivos`), sem novos envios por aqui.

export function RepositorioSection({
  onVisualizarArquivos,
}: {
  onVisualizarArquivos: () => void;
}) {
  const { documentos, carregando } = useDocumentosOrg();
  const enviados = documentos.length;

  return (
    <SectionCard
      titulo="Repositório"
      descricao="Escolha a pasta do computador de cada repositório. O Oracle lê as notas .md e os documentos (PDF, DOCX, TXT, CSV, JSON) dessa pasta."
    >
      <PastaLocalPanel />

      {!carregando && enviados > 0 && (
        <div className="dark:border-dark-500 mt-4 flex flex-col gap-3 rounded-xl border border-dashed border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="dark:text-dark-300 text-xs-plus text-gray-500">
            {enviados === 1
              ? "1 documento foi enviado ao servidor antes da pasta local. Ele continua disponível para a IA."
              : `${enviados} documentos foram enviados ao servidor antes da pasta local. Eles continuam disponíveis para a IA.`}
          </p>
          <Button
            variant="flat"
            onClick={onVisualizarArquivos}
            className="h-9 shrink-0 gap-1.5 rounded-lg"
          >
            <EyeIcon className="size-4.5" />
            Ver documentos enviados
          </Button>
        </div>
      )}
    </SectionCard>
  );
}
