// Import Dependencies
import clsx from "clsx";

// Local Imports
import { useSidebarContext } from "@/app/contexts/sidebar/context";
import { useBreakpointsContext } from "@/app/contexts/breakpoint/context";
import { useThemeContext } from "@/app/contexts/theme/context";

// ----------------------------------------------------------------------

export function SidebarToggleBtn() {
  const { toggle, isExpanded, isRecolhido, alternarRecolhido } =
    useSidebarContext();
  const { xlAndUp } = useBreakpointsContext();
  const { themeLayout } = useThemeContext();
  // Sideblock no desktop: recolhe/mostra o sidebar fixo. Nos demais casos
  // (gaveta abaixo de xl, layout alternativo) segue abrindo/fechando como antes.
  const recolhivel = xlAndUp && themeLayout === "sideblock";
  const aberto = recolhivel ? !isRecolhido : isExpanded;

  return (
    <button
      type="button"
      onClick={recolhivel ? alternarRecolhido : toggle}
      title={aberto ? "Recolher menu" : "Mostrar menu"}
      aria-label={aberto ? "Recolher menu" : "Mostrar menu"}
      aria-expanded={aberto}
      className={clsx(
        aberto && "active",
        "sidebar-toggle-btn cursor-pointer flex size-7 flex-col justify-center space-y-1.5 text-primary-600 outline-hidden focus:outline-hidden dark:text-primary-400 ltr:ml-0.5 rtl:mr-0.5",
      )}
    >
      <span />
      <span />
      <span />
    </button>
  );
}
