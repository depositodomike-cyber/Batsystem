import { app, Notification, nativeImage } from "electron";
import path from "node:path";
import { pastaRecursos } from "./config";
import { focarJanelaPrincipal } from "./janela";
import { preferencias, type PreferenciasDesktop } from "./preferencias";

/**
 * Recursos do sistema operacional ligados às preferências: iniciar com o
 * Windows e notificações nativas.
 */

export function iconeApp(): Electron.NativeImage {
  return nativeImage.createFromPath(path.join(pastaRecursos(), "icon.png"));
}

/** Iniciar com o Windows (HKCU\...\Run, gerenciado pelo Electron). Só no app instalado. */
export function aplicarInicioComWindows(p: PreferenciasDesktop): void {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({
    openAtLogin: p.iniciarComWindows,
    args: p.iniciarNaBandeja ? ["--oracle-bandeja"] : [],
  });
}

/** Notificação nativa; clicar traz o Oracle para a frente. */
export function notificar(titulo: string, corpo: string): boolean {
  if (!preferencias().notificacoes || !Notification.isSupported()) return false;
  const n = new Notification({
    title: titulo.slice(0, 120),
    body: corpo.slice(0, 400),
    icon: iconeApp(),
    silent: false,
  });
  n.on("click", () => focarJanelaPrincipal());
  n.show();
  return true;
}
