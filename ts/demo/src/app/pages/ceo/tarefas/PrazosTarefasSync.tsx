// Verifica os prazos das tarefas enquanto o Oracle está aberto — a cada 30 s
// e ao voltar o foco. Para cada prazo que acabou de vencer:
//   • alerta do Windows (canto inferior direito) no Oracle Desktop;
//   • toast na tela;
//   • item "[Tarefa]" na central de notificações (via avisosPrazo).
// No Oracle Desktop a janela fica na bandeja e continua verificando
// (backgroundThrottling desligado em desktop/src/main/janela.ts).
import { useEffect } from "react";
// Fica acima do RouterProvider (AccountScopedProviders): navega pelo router.
import router from "@/app/router/router";
import { toast } from "sonner";

import { ehDesktop, ponteDesktop } from "@/utils/desktop";
import { caminhoDaTarefa, verificarPrazos } from "./avisosPrazo";

const INTERVALO_MS = 30_000;

export function PrazosTarefasSync() {

  useEffect(() => {
    let cancelado = false;
    const rodar = () => {
      // No navegador, aba oculta não verifica (outra aba visível verifica).
      if (cancelado || (document.visibilityState === "hidden" && !ehDesktop())) {
        return;
      }
      const novos = verificarPrazos();
      for (const a of novos.slice(0, 5)) {
        void ponteDesktop()?.notificar(
          "Prazo encerrado",
          `${a.titulo} · ${a.quadro}`,
        );
        toast.warning(`Prazo encerrado: ${a.titulo}`, {
          description: `Quadro ${a.quadro}`,
          action: {
            label: "Abrir",
            onClick: () => void router.navigate(caminhoDaTarefa(a)),
          },
        });
      }
      if (novos.length > 5) {
        const resto = novos.length - 5;
        void ponteDesktop()?.notificar(
          "Prazos encerrados",
          `Mais ${resto} ${resto === 1 ? "tarefa venceu" : "tarefas venceram"}.`,
        );
      }
    };
    rodar();
    const t = window.setInterval(rodar, INTERVALO_MS);
    window.addEventListener("focus", rodar);
    return () => {
      cancelado = true;
      window.clearInterval(t);
      window.removeEventListener("focus", rodar);
    };
  }, []);

  return null;
}
