// Import Dependencies
import { CircleStackIcon, EyeIcon } from "@heroicons/react/24/outline";

// Local Imports
import { Button } from "@/components/ui";
import { useOrganizacaoAtiva } from "@/app/pages/prototypes/contas/model/context";
import { SectionCard } from "../configuracoes-ui";
import { PastaLocalPanel } from "../PastaLocalPanel";
import { useDocumentosOrg } from "./useDocumentosOrg";

// ----------------------------------------------------------------------
// Configurações → Geral → Repositório
//
// Numa ORGANIZAÇÃO, o Repositório é a pasta local escolhida para cada
// repositório (como era antes da base no servidor): o grafo, a lista e a IA
// leem dela. Documentos que já tinham sido enviados ao servidor continuam
// visíveis em "Visualizar arquivos", mas não há novos envios por aqui.
//
// No escopo PESSOAL segue a base de conhecimento no servidor
// (`RepositorioArquivos`, via `?vista=arquivos`).

export function RepositorioSection({
  onVisualizarArquivos,
}: {
  onVisualizarArquivos: () => void;
}) {
  const organizacao = useOrganizacaoAtiva();
  return organizacao ? (
    <RepositorioDaOrganizacao onVisualizarArquivos={onVisualizarArquivos} />
  ) : (
    <RepositorioPessoal onVisualizarArquivos={onVisualizarArquivos} />
  );
}

function RepositorioDaOrganizacao({
  onVisualizarArquivos,
}: {
  onVisualizarArquivos: () => void;
}) {
  const { documentos, carregando } = useDocumentosOrg();
  const enviados = documentos.length;

  return (
    <SectionCard
      titulo="Repositório"
      descricao="Escolha a pasta do computador de cada repositório da organização. O Oracle lê as notas .md e os documentos (PDF, DOCX, TXT, CSV, JSON) dessa pasta."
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

function RepositorioPessoal({
  onVisualizarArquivos,
}: {
  onVisualizarArquivos: () => void;
}) {
  const { documentos, carregando } = useDocumentosOrg();
  const total = documentos.length;

  return (
    <SectionCard
      titulo="Repositório"
      descricao="Gerencie os documentos que fazem parte da sua base de conhecimento."
    >
      <div className="dark:border-dark-500 dark:bg-dark-600 flex flex-col gap-4 rounded-xl border border-gray-100 bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="bg-primary-50 text-primary-600 dark:bg-primary-500/10 dark:text-primary-400 grid size-10 shrink-0 place-items-center rounded-lg">
            <CircleStackIcon className="size-5.5" />
          </span>
          <div className="min-w-0">
            <p className="dark:text-dark-100 flex flex-wrap items-center gap-2 truncate text-sm font-medium text-gray-800">
              <span className="truncate">Repositório</span>
              <span className="bg-primary-50 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                Ativo
              </span>
            </p>
            <p className="dark:text-dark-300 text-xs-plus mt-0.5 truncate text-gray-500">
              Sua base de conhecimento
              {!carregando &&
                ` · ${total} ${total === 1 ? "documento" : "documentos"}`}
            </p>
          </div>
        </div>
        <Button
          color="primary"
          onClick={onVisualizarArquivos}
          className="h-10 shrink-0 gap-1.5 rounded-lg"
        >
          <EyeIcon className="size-4.5" />
          Visualizar arquivos
        </Button>
      </div>

      <p className="dark:text-dark-300 text-xs-plus mt-4 text-gray-400">
        Os documentos do repositório ficam na sua conta e servem de contexto
        para a IA do Oracle.
      </p>
    </SectionCard>
  );
}
