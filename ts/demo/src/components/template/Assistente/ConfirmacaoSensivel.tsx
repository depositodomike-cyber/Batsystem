// Import Dependencies
import { ShieldExclamationIcon } from "@heroicons/react/24/outline";

// Local Imports
import { Button } from "@/components/ui";

// ----------------------------------------------------------------------
// Alfred Free na política "perguntar": a pergunta leva dados sensíveis e o
// usuário decide se ela vai mesmo assim a um modelo gratuito. Mesmo visual
// do cartão de aprovação do orquestrador.
// ----------------------------------------------------------------------

export function ConfirmacaoSensivel({
  motivos,
  bloqueado,
  onResponder,
}: {
  motivos: string[];
  bloqueado: boolean;
  onResponder: (enviar: boolean) => void;
}) {
  return (
    <div className="border-warning/40 bg-warning/5 dark:border-warning/30 mt-2 rounded-lg border p-3">
      <p className="dark:text-dark-100 flex items-start gap-1.5 text-xs font-semibold text-gray-800">
        <ShieldExclamationIcon className="text-warning mt-px size-4 shrink-0" />
        Enviar dados sensíveis ao Alfred Free?
      </p>
      <p className="dark:text-dark-200 mt-1 text-sm break-words text-gray-700">
        Esta pergunta leva {motivos.length ? motivos.join(", ") : "dados sensíveis"}. Os
        modelos gratuitos podem registrar o conteúdo. A liberação vale só para esta
        pergunta.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <Button
          color="primary"
          disabled={bloqueado}
          onClick={() => onResponder(true)}
          className="h-8 rounded-lg px-3 text-xs"
        >
          Enviar mesmo assim
        </Button>
        <Button
          variant="outlined"
          disabled={bloqueado}
          onClick={() => onResponder(false)}
          className="h-8 rounded-lg px-3 text-xs"
        >
          Não enviar
        </Button>
      </div>
    </div>
  );
}
