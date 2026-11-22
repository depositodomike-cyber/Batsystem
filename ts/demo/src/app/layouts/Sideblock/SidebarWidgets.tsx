/**
 * Sidebar recolhido no desktop: os blocos do menu (Repositório, Painel, Lab,
 * Grupos) viram widgets suspensos e arrastáveis. Cada um abre como um
 * collapse; só um fica aberto por vez. A posição de cada bloco fica guardada
 * neste navegador/app.
 */

import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { NavLink, useLocation } from "react-router";
import clsx from "clsx";
import { useTranslation } from "react-i18next";
import { ArrowTopRightOnSquareIcon } from "@heroicons/react/24/outline";
import { PlusIcon } from "@heroicons/react/20/solid";

import { Accordion } from "@/components/ui";
import { useThemeContext } from "@/app/contexts/theme/context";
import { useSidebarContext } from "@/app/contexts/sidebar/context";
import { useBreakpointsContext } from "@/app/contexts/breakpoint/context";
import { useProjectsContext } from "@/app/contexts/projects/context";
import {
  getNavigationForPath,
  getProductCodeFromPath,
  SQUADS_PRODUCT_CODE,
} from "@/app/navigation/ceoOs";
import { isRouteActive } from "@/utils/isRouteActive";
import { isFeatureTemporarilyDisabled } from "@/app/data/temporarilyDisabledFeatures";
import { ContextSection } from "./Sidebar/Menu/ContextSection";
import { Group } from "./Sidebar/Menu/Group";
import { AiStudioGroup } from "./Sidebar/Menu/AiStudioGroup";
import { AgrupamentosGroup } from "./Sidebar/Menu/AgrupamentosGroup";
import { GroupChevron } from "./Sidebar/Menu/GroupChevron";

// ----------------------------------------------------------------------

const CHAVE_POSICOES = "oracle:sidebar-widgets";
const LARGURA = 240; // w-60
const MARGEM = 8;
/** Abaixo disso o gesto conta como clique (abre/fecha), não como arraste. */
const LIMIAR_ARRASTE = 4;

type Posicao = { x: number; y: number };
type Posicoes = Record<string, Posicao>;

function lerPosicoes(): Posicoes {
  try {
    const bruto = localStorage.getItem(CHAVE_POSICOES);
    return bruto ? (JSON.parse(bruto) as Posicoes) : {};
  } catch {
    return {};
  }
}

function gravarPosicoes(posicoes: Posicoes) {
  try {
    localStorage.setItem(CHAVE_POSICOES, JSON.stringify(posicoes));
  } catch {
    /* armazenamento indisponível: vale só nesta sessão */
  }
}

/** Mantém a barra de título inteira dentro da janela. */
function limitar({ x, y }: Posicao): Posicao {
  const maxX = Math.max(MARGEM, window.innerWidth - LARGURA - MARGEM);
  const maxY = Math.max(MARGEM, window.innerHeight - 44 - MARGEM);
  return {
    x: Math.min(Math.max(MARGEM, x), maxX),
    y: Math.min(Math.max(MARGEM, y), maxY),
  };
}


// ----------------------------------------------------------------------

type Bloco = {
  id: string;
  titulo: string;
  /** Botões extras na barra de título (ex.: criar grupo). */
  acoes?: ReactNode;
  corpo: ReactNode;
};

export function SidebarWidgets() {
  const { isRecolhido } = useSidebarContext();
  const { xlAndUp } = useBreakpointsContext();
  if (!isRecolhido || !xlAndUp) return null;
  return <Widgets />;
}

function Widgets() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // O modal de criar grupo continua montado pelo menu (oculto, não desmontado).
  const { openCreate } = useProjectsContext();

  const navigation = getNavigationForPath(pathname);
  const productCode = getProductCodeFromPath(pathname);
  const showGroupings = productCode === "oracle";
  const showLab = productCode === SQUADS_PRODUCT_CODE;
  const showRepositorio =
    productCode === "oracle" &&
    navigation
      .flatMap((group) => group.childs ?? [])
      .some((item) => item.id.endsWith(".memoria-grafo"));

  // Itens com submenu (CollapsibleItem) precisam do Accordion, como no menu.
  const activeCollapsible = navigation
    .flatMap((group) => group.childs ?? [])
    .find((item) => item.path && isRouteActive(item.path, pathname));
  const [expandido, setExpandido] = useState<string | null>(
    activeCollapsible?.path ?? null,
  );

  const gruposDesativados = isFeatureTemporarilyDisabled("groups");
  const acaoClasse =
    "dark:text-dark-300 dark:hover:bg-dark-300/10 dark:hover:text-dark-50 grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-gray-500 outline-hidden transition-colors hover:bg-gray-100 hover:text-gray-900";

  const blocos: Bloco[] = [
    ...(showRepositorio
      ? [
          {
            id: "repositorio",
            titulo: "Repositório",
            corpo: <ContextSection product={productCode} semCabecalho />,
          },
        ]
      : []),
    ...navigation.map((nav) => ({
      id: `nav:${nav.id}`,
      titulo: nav.transKey ? t(nav.transKey) : (nav.title ?? ""),
      corpo: (
        <Accordion value={expandido} onChange={setExpandido}>
          <Group data={nav} semCabecalho />
        </Accordion>
      ),
    })),
    ...(showLab
      ? [
          {
            id: "lab",
            titulo: t("sidebar.aiStudio"),
            acoes: (
              <NavLink
                to={`/${productCode}/ia`}
                title={t("sidebar.aiStudio")}
                aria-label={t("sidebar.aiStudio")}
                className={acaoClasse}
              >
                <ArrowTopRightOnSquareIcon className="size-3.5" />
              </NavLink>
            ),
            corpo: <AiStudioGroup product={productCode} semCabecalho />,
          },
        ]
      : []),
    ...(showGroupings
      ? [
          {
            id: "grupos",
            titulo: t("sidebar.groups"),
            acoes: gruposDesativados ? undefined : (
              <button
                type="button"
                onClick={openCreate}
                title={t("sidebar.createGroup")}
                aria-label={t("sidebar.createGroup")}
                className={acaoClasse}
              >
                <PlusIcon className="size-4" />
              </button>
            ),
            corpo: <AgrupamentosGroup product={productCode} semCabecalho />,
          },
        ]
      : []),
  ];

  const [posicoes, setPosicoes] = useState<Posicoes>(lerPosicoes);
  const [aberto, setAberto] = useState<string | null>(null);

  const mover = useCallback((id: string, posicao: Posicao, gravar: boolean) => {
    setPosicoes((atual) => {
      const proximo = { ...atual, [id]: posicao };
      if (gravar) gravarPosicoes(proximo);
      return proximo;
    });
  }, []);

  // Janela encolheu: puxa de volta quem ficou para fora.
  const [, setTamanho] = useState(0);
  useEffect(() => {
    const aoRedimensionar = () => setTamanho(window.innerWidth);
    window.addEventListener("resize", aoRedimensionar);
    return () => window.removeEventListener("resize", aoRedimensionar);
  }, []);

  const renderizar = (bloco: Bloco) => {
    const salva = posicoes[bloco.id];
    return (
      <Widget
        key={bloco.id}
        bloco={bloco}
        posicao={salva ? limitar(salva) : null}
        aberto={aberto === bloco.id}
        alternar={() =>
          setAberto((atual) => (atual === bloco.id ? null : bloco.id))
        }
        mover={(p, gravar) => mover(bloco.id, p, gravar)}
      />
    );
  };

  return (
    <>
      {/* Blocos ainda não arrastados ficam empilhados abaixo do topbar: abrir
          um empurra os de baixo. Ao arrastar, o bloco sai da pilha (vira
          `fixed`, relativo à janela) sem trocar de pai — assim o React não o
          remonta no meio do gesto. */}
      <div
        style={{ width: LARGURA }}
        className="fixed top-[calc(var(--header-h)+1rem)] left-4 z-30 flex flex-col gap-2"
      >
        {blocos.map(renderizar)}
      </div>
    </>
  );
}

// ----------------------------------------------------------------------

function Widget({
  bloco,
  posicao,
  aberto,
  alternar,
  mover,
}: {
  bloco: Bloco;
  /** null = empilhado na coluna padrão. */
  posicao: Posicao | null;
  aberto: boolean;
  alternar: () => void;
  mover: (posicao: Posicao, gravar: boolean) => void;
}) {
  const { cardSkin } = useThemeContext();
  const arraste = useRef<{
    inicioX: number;
    inicioY: number;
    origem: Posicao;
    moveu: boolean;
  } | null>(null);
  const [arrastando, setArrastando] = useState(false);

  const aoPressionar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Botões de ação da barra (criar grupo, abrir Lab) não iniciam arraste.
    if ((e.target as HTMLElement).closest("[data-widget-acao]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const caixa = e.currentTarget.parentElement!.getBoundingClientRect();
    arraste.current = {
      inicioX: e.clientX,
      inicioY: e.clientY,
      origem: posicao ?? { x: caixa.left, y: caixa.top },
      moveu: false,
    };
  };

  const aoMover = (e: ReactPointerEvent<HTMLDivElement>) => {
    const a = arraste.current;
    if (!a) return;
    const dx = e.clientX - a.inicioX;
    const dy = e.clientY - a.inicioY;
    if (!a.moveu && Math.hypot(dx, dy) < LIMIAR_ARRASTE) return;
    if (!a.moveu) {
      a.moveu = true;
      setArrastando(true);
    }
    mover(limitar({ x: a.origem.x + dx, y: a.origem.y + dy }), false);
  };

  const aoSoltar = (e: ReactPointerEvent<HTMLDivElement>) => {
    const a = arraste.current;
    arraste.current = null;
    if (!a) return;
    if (a.moveu) {
      setArrastando(false);
      mover(
        limitar({
          x: a.origem.x + e.clientX - a.inicioX,
          y: a.origem.y + e.clientY - a.inicioY,
        }),
        true,
      );
    } else {
      alternar();
    }
  };

  return (
    <div
      role="region"
      aria-label={bloco.titulo}
      style={
        posicao
          ? { left: posicao.x, top: posicao.y, width: LARGURA }
          : undefined
      }
      className={clsx(
        posicao ? "fixed" : "relative",
        "dark:border-dark-500 flex flex-col overflow-hidden rounded-sm border border-gray-200 bg-white shadow-lg shadow-gray-300/40 dark:shadow-black/40",
        cardSkin === "bordered" ? "dark:bg-dark-900" : "dark:bg-dark-750",
        posicao && (aberto || arrastando ? "z-40" : "z-30"),
        arrastando && "select-none",
      )}
    >
      <div
        role="button"
        tabIndex={0}
        aria-expanded={aberto}
        title="Clique para abrir · arraste para mover"
        onPointerDown={aoPressionar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={() => {
          arraste.current = null;
          setArrastando(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            alternar();
          }
        }}
        className={clsx(
          "flex h-11 touch-none items-center gap-2 px-4 text-tiny-plus font-semibold tracking-wider uppercase outline-hidden transition-colors",
          arrastando ? "cursor-grabbing" : "cursor-grab",
          aberto
            ? "bg-primary-500/10 text-primary-600 dark:bg-primary-500/10 dark:text-primary-400"
            : "dark:text-dark-300 dark:hover:text-dark-50 text-gray-500 hover:text-gray-900",
        )}
      >
        <GroupChevron open={aberto} />
        <span className="min-w-0 flex-1 truncate">{bloco.titulo}</span>
        {bloco.acoes && (
          <span data-widget-acao className="-me-1 flex items-center">
            {bloco.acoes}
          </span>
        )}
      </div>

      {aberto && (
        <div className="dark:border-dark-500 max-h-[min(60vh,32rem)] overflow-y-auto border-t border-gray-200">
          {bloco.corpo}
        </div>
      )}
    </div>
  );
}
