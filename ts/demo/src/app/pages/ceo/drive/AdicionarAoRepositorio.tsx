// "Importar do Drive" no cabeçalho da Lista do Repositório (o Grafo não tem). O upload de
// arquivos e a importação das Notas Autoadesivas vivem só no botão Upload do
// Topbar (UploadModal); aqui fica apenas o que é próprio do Repositório.

import { useState } from "react";
import { CloudIcon } from "@heroicons/react/24/outline";
import clsx from "clsx";

import { isConnectorTemporarilyDisabled } from "@/app/data/temporarilyDisabledFeatures";
import { ImportarDoDrive } from "./ImportarDoDrive";

export function AdicionarAoRepositorio() {
  const [drive, setDrive] = useState(false);

  if (isConnectorTemporarilyDisabled("google-drive")) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setDrive(true)}
        className={clsx(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-medium text-gray-800 outline-hidden transition-colors",
          "dark:border-dark-450 dark:bg-dark-700 dark:text-dark-100 dark:hover:bg-dark-600 hover:bg-gray-50",
          "focus-visible:ring-primary-500/50 focus-visible:ring-2",
        )}
      >
        <CloudIcon className="size-4 shrink-0" />
        Importar do Drive
      </button>
      <ImportarDoDrive aberto={drive} onClose={() => setDrive(false)} />
    </>
  );
}
