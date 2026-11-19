// Import Dependencies
import { useEffect, useState } from "react";
import { CircleStackIcon } from "@heroicons/react/24/outline";
import { toast } from "sonner";

// Local Imports
import { Button } from "@/components/ui";
import { ehDesktop, ponteDesktop, type EstadoBackendDesktop } from "@/utils/desktop";
import { SectionCard } from "../configuracoes-ui";
import {
  AgenteLocalCard,
  PastasAutorizadasCard,
  PreferenciasDesktopCard,
} from "./PreferenciasDesktopSection";

// ----------------------------------------------------------------------
// Configurações > Geral > Oracle Desktop (só no app desktop): preferências,
// pastas autorizadas, Oracle Local Agent e o servidor embutido. No navegador
// a seção fica oculta (ver `secaoEstaOculta`).
// ----------------------------------------------------------------------

export function OracleDesktopSection() {
  if (!ehDesktop()) return null;
  return (
    <div className="flex flex-col gap-6">
      <PreferenciasDesktopCard />
      <PastasAutorizadasCard />
      <AgenteLocalCard />
      <ServidorLocal />
    </div>
  );
}

/**
 * O servidor (API + banco) que o app sobe sozinho, e a importação única do
 * ambiente de desenvolvimento: banco do Docker + configuração do ts/api/.env.
 */
function ServidorLocal() {
  const [estado, setEstado] = useState<EstadoBackendDesktop | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void ponteDesktop()?.backend.estado().then(setEstado);
  }, []);

  const importar = async () => {
    const ponte = ponteDesktop();
    if (!ponte) return;
    setOcupado(true);
    try {
      const r = await ponte.backend.importarAmbienteDev();
      if (!r) return;
      if (r.ok) {
        toast.success(r.mensagem);
        // A sessão foi assinada com outro segredo: o login recomeça.
        setTimeout(() => window.location.assign("/login"), 1500);
      } else {
        toast.info(r.mensagem);
      }
      setEstado(await ponte.backend.estado());
    } finally {
      setOcupado(false);
    }
  };

  const embutido = estado?.modo === "embutido";
  return (
    <SectionCard
      titulo="Servidor do Oracle"
      descricao={
        embutido
          ? "A API e o banco de dados rodam dentro deste app, só neste computador."
          : "Este app está usando a API do Oracle que já estava aberta neste computador (ambiente de desenvolvimento)."
      }
    >
      <dl className="dark:text-dark-200 mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-gray-600">
        <dt className="font-medium">Situação</dt>
        <dd>{estado ? (estado.fase === "pronto" ? "Em funcionamento" : estado.erro ?? estado.etapa) : "…"}</dd>
        {embutido && (
          <>
            <dt className="font-medium">Dados importados</dt>
            <dd>
              {estado?.importadoEm
                ? new Date(estado.importadoEm).toLocaleString()
                : "Ainda não (banco novo deste app)"}
            </dd>
          </>
        )}
        <dt className="font-medium">Registros</dt>
        <dd className="break-all font-mono text-xs">{estado?.pastaLogs ?? "…"}</dd>
      </dl>
      {embutido && (
        <>
          <p className="dark:text-dark-300 mb-3 text-sm text-gray-500">
            Para usar aqui as mesmas contas, conectores e Repositório indexado do ambiente de
            desenvolvimento, importe o banco do Docker e o arquivo <code>ts/api/.env</code>. O
            banco original não é alterado.
          </p>
          <Button variant="flat" color="primary" disabled={ocupado} onClick={() => void importar()}>
            <CircleStackIcon className="mr-1.5 size-4" />
            {ocupado ? "Importando…" : "Importar ambiente de desenvolvimento"}
          </Button>
        </>
      )}
    </SectionCard>
  );
}
