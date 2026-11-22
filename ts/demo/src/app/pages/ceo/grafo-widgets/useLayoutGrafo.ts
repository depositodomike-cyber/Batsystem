import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { toast } from "sonner";

import {
  obterLayoutTelaApi,
  salvarLayoutTelaApi,
} from "@/services/api/layoutTela";
import { tokenArmazenado } from "@/utils/sessaoLocal";
import { DEFINICOES } from "./definicoes";
import { posicaoLivre } from "./geometria";
import {
  LAYOUT_VAZIO,
  MAX_INSTANCIAS,
  novoIdWidget,
  sanitizarLayout,
  type LayoutGrafo,
  type TipoWidget,
  type WidgetInstancia,
} from "./tipos";

const CHAVE_CACHE = "oracle:grafo-widgets";
const ESPERA_SALVAR_MS = 600;

/**
 * Chave do cache local POR USUÁRIO (`sub` do JWT). Não usa `chaveConta()`:
 * aquela escopa por empresa, e o layout é de cada pessoa.
 */
function chaveCache(): string {
  try {
    const token = tokenArmazenado();
    const parte = token?.split(".")[1];
    if (parte) {
      const claims = JSON.parse(
        atob(parte.replace(/-/g, "+").replace(/_/g, "/")),
      ) as { sub?: string; email?: string };
      const id = claims.sub || claims.email;
      if (id) return `${CHAVE_CACHE}:${String(id).toLowerCase()}`;
    }
  } catch {
    /* token ilegível: cai no anônimo */
  }
  return `${CHAVE_CACHE}:anon`;
}

function lerCache(chave: string): LayoutGrafo {
  try {
    const bruto = localStorage.getItem(chave);
    return bruto ? sanitizarLayout(JSON.parse(bruto)) : LAYOUT_VAZIO;
  } catch {
    return LAYOUT_VAZIO;
  }
}

function gravarCache(chave: string, layout: LayoutGrafo) {
  try {
    localStorage.setItem(chave, JSON.stringify(layout));
  } catch {
    /* storage indisponível: o servidor continua sendo a fonte */
  }
}

export interface LayoutGrafoApi {
  instancias: WidgetInstancia[];
  adicionar: (tipo: TipoWidget) => void;
  atualizar: (id: string, patch: Partial<WidgetInstancia>) => void;
  remover: (id: string) => void;
  trazerParaFrente: (id: string) => void;
}

/**
 * Layout dos widgets do Grafo: abre do cache local (instantâneo) e depois
 * adota o que está no servidor, que é a fonte por usuário. Cada mudança do
 * usuário grava o cache na hora e o servidor com debounce.
 */
export function useLayoutGrafo(
  areaRef: RefObject<HTMLElement | null>,
): LayoutGrafoApi {
  const chave = useMemo(() => chaveCache(), []);
  const [layout, setLayout] = useState<LayoutGrafo>(() => lerCache(chave));
  // O usuário mexeu antes de o servidor responder: a resposta não sobrescreve.
  const mexeu = useRef(false);
  const pendente = useRef<LayoutGrafo | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const avisouFalha = useRef(false);

  const enviar = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const dados = pendente.current;
    pendente.current = null;
    if (!dados) return;
    salvarLayoutTelaApi("grafo", dados)
      .then(() => {
        avisouFalha.current = false;
      })
      .catch(() => {
        if (avisouFalha.current) return;
        avisouFalha.current = true;
        toast.error(
          "Não foi possível salvar o layout dos widgets. Ele fica guardado neste navegador.",
        );
      });
  }, []);

  useEffect(() => {
    let vivo = true;
    obterLayoutTelaApi("grafo")
      .then((dados) => {
        if (!vivo || mexeu.current || dados == null) return;
        const doServidor = sanitizarLayout(dados);
        setLayout(doServidor);
        gravarCache(chave, doServidor);
      })
      .catch(() => {
        /* offline / API antiga: segue com o cache local */
      });
    return () => {
      vivo = false;
    };
  }, [chave]);

  // Sai da tela com gravação pendente: envia já, sem esperar o debounce.
  useEffect(() => () => enviar(), [enviar]);

  const aplicar = useCallback(
    (fn: (atual: WidgetInstancia[]) => WidgetInstancia[]) => {
      mexeu.current = true;
      setLayout((anterior) => {
        const instancias = fn(anterior.instancias);
        if (instancias === anterior.instancias) return anterior;
        const proximo: LayoutGrafo = { versao: 1, instancias };
        gravarCache(chave, proximo);
        pendente.current = proximo;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(enviar, ESPERA_SALVAR_MS);
        return proximo;
      });
    },
    [chave, enviar],
  );

  const adicionar = useCallback(
    (tipo: TipoWidget) => {
      const def = DEFINICOES[tipo];
      const el = areaRef.current;
      const area = {
        w: el?.clientWidth || window.innerWidth,
        h: el?.clientHeight || window.innerHeight,
      };
      aplicar((atual) => {
        if (atual.length >= MAX_INSTANCIAS) {
          toast.info("Limite de widgets no Grafo atingido.");
          return atual;
        }
        const tamanho = {
          w: Math.min(def.padrao.w, area.w - 16),
          h: Math.min(def.padrao.h, area.h - 16),
        };
        const ocupados = atual.map((i) => ({
          x: i.x,
          y: i.y,
          w: i.w,
          h: i.minimizado ? 36 : i.h,
        }));
        const pos = posicaoLivre(tamanho, area, ocupados);
        const z = atual.reduce((m, i) => Math.max(m, i.z), 0) + 1;
        return [
          ...atual,
          {
            id: novoIdWidget(),
            tipo,
            ...pos,
            ...tamanho,
            z,
            minimizado: false,
            config: { ...def.configPadrao },
          },
        ];
      });
    },
    [aplicar, areaRef],
  );

  const atualizar = useCallback(
    (id: string, patch: Partial<WidgetInstancia>) =>
      aplicar((atual) =>
        atual.map((i) => (i.id === id ? { ...i, ...patch, id: i.id } : i)),
      ),
    [aplicar],
  );

  // Só deixa de exibir a instância: nenhum dado do módulo de origem é tocado.
  const remover = useCallback(
    (id: string) => aplicar((atual) => atual.filter((i) => i.id !== id)),
    [aplicar],
  );

  const trazerParaFrente = useCallback(
    (id: string) =>
      aplicar((atual) => {
        const max = atual.reduce((m, i) => Math.max(m, i.z), 0);
        const alvo = atual.find((i) => i.id === id);
        if (!alvo || (alvo.z === max && atual.filter((i) => i.z === max).length === 1)) {
          return atual;
        }
        // Renumera 1..n mantendo a ordem: os números nunca crescem sem fim.
        const ordem = [...atual]
          .filter((i) => i.id !== id)
          .sort((a, b) => a.z - b.z);
        ordem.push(alvo);
        const zPorId = new Map(ordem.map((i, n) => [i.id, n + 1]));
        return atual.map((i) => ({ ...i, z: zPorId.get(i.id) ?? i.z }));
      }),
    [aplicar],
  );

  return {
    instancias: layout.instancias,
    adicionar,
    atualizar,
    remover,
    trazerParaFrente,
  };
}
