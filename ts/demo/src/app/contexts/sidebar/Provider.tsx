import { ReactNode, useCallback, useLayoutEffect, useState } from "react";

import { useDisclosure, useDidUpdate } from "@/hooks";
import { useBreakpointsContext } from "../breakpoint/context";
import { SidebarContext } from "./context";

const initialState = {
  isExpanded: true,
};

/** Escolha do desktop (recolhido/aberto), guardada neste navegador/app. */
const CHAVE_RECOLHIDO = "oracle:sidebar-recolhido";

function lerRecolhido(): boolean {
  try {
    return localStorage.getItem(CHAVE_RECOLHIDO) === "1";
  } catch {
    return false;
  }
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const { xlAndUp, lgAndDown, name } = useBreakpointsContext();

  const [isExpanded, { open, close, toggle }] = useDisclosure(
    initialState.isExpanded && xlAndUp,
  );

  useDidUpdate(() => {
    if (lgAndDown) {
      close();
    }
  }, [name]);

  useLayoutEffect(() => {
    const documentBody = document?.body;
    if (documentBody) {
      if (isExpanded) {
        documentBody.classList.add("is-sidebar-open");
      } else {
        documentBody.classList.remove("is-sidebar-open");
      }
    }
  }, [isExpanded]);

  // Recolher no desktop é independente da gaveta do celular: só vale de xl
  // para cima (abaixo disso a gaveta já some e volta pelo botão de menu).
  const [isRecolhido, setRecolhido] = useState(lerRecolhido);
  const alternarRecolhido = useCallback(() => {
    setRecolhido((atual) => {
      const proximo = !atual;
      try {
        localStorage.setItem(CHAVE_RECOLHIDO, proximo ? "1" : "0");
      } catch {
        /* armazenamento indisponível: vale só nesta sessão */
      }
      return proximo;
    });
  }, []);

  useLayoutEffect(() => {
    document?.body?.classList.toggle(
      "is-sidebar-recolhido",
      isRecolhido && xlAndUp,
    );
  }, [isRecolhido, xlAndUp]);

  if (!children) {
    return null;
  }

  return (
    <SidebarContext
      value={{
        isExpanded,
        toggle,
        open,
        close,
        isRecolhido,
        alternarRecolhido,
      }}
    >
      {children}
    </SidebarContext>
  );
}
