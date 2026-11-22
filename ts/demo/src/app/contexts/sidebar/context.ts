import { createSafeContext } from "@/utils/createSafeContext";

export interface SidebarContextValue {
  /** Gaveta aberta (telas abaixo de xl). */
  isExpanded: boolean;
  toggle: () => void;
  open: () => void;
  close: () => void;
  /** Desktop (xl+): sidebar escondido por completo. Lembrado entre visitas. */
  isRecolhido: boolean;
  alternarRecolhido: () => void;
}

export const [SidebarContext, useSidebarContext] =
  createSafeContext<SidebarContextValue>(
    "useSidebarContext must be used within SidebarProvider"
  );
