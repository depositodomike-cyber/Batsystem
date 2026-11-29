// ----------------------------------------------------------------------
// Knowledge Sphere — segunda modalidade de visualização do Grafo.
//
// Recebe os MESMOS dados que o grafo 2D (graph, categorias da IA, inventário)
// e fala com a página pelos MESMOS canais (onSelecao → GrafoPainelContexto,
// onAbrirNota → NotaMemoriaModal, comandosRef ← painel). Não lê nem grava
// nada por conta própria.
// ----------------------------------------------------------------------

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type RefObject,
} from "react";
import clsx from "clsx";
import { ArrowsPointingOutIcon } from "@heroicons/react/24/outline";
import type { Graph } from "../memoria-grafo-modelo";
import type { CategoriasDoVault } from "@/services/api/vault";
import type { ItemContexto } from "../memoria-inventario";
import type { Selecao } from "../GrafoPainelContexto";
import {
  Papel,
  SEM_ASSUNTO,
  clusterVisivel,
  conexoesVisiveis,
  intensidades,
  montarEsfera,
  type EstadoVisual,
  type Esfera,
  type FiltroTipos,
} from "./modelo";
import { CenaEsfera, type Alvo } from "./cena";
import { useThemeContext } from "@/app/contexts/theme/context";
import { SphereFiltros } from "./SphereFiltros";
import { buscarTags } from "./busca";
import {
  chaveAresta,
  conectarAlvos,
  montarAdjacencia,
  type AlvosFoco,
} from "../grafo-foco";

export interface ComandosGrafo {
  selecionar: (id: string) => void;
  ligar: (aId: string, bId: string) => void;
  desligar: (aId: string, bId: string) => void;
  reselecionar: (id: string) => void;
  /**
   * Marca o que o chat procurou e o caminho entre os itens. Devolve quantos
   * alvos ficaram marcados (0 = nada disso está nesta visualização).
   */
  destacar: (alvos: AlvosFoco) => number;
  limparDestaque: () => void;
}

/** Destaque vindo do chat, já em índices da esfera. */
interface DestaqueEsfera {
  clusters: Set<number>;
  conexoes: Set<number>;
}

const ROTULO_KIND = { pessoa: "Pessoa", projeto: "Projeto", tag: "Tag" } as const;

function webglDisponivel(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

const TIPOS_INICIAIS: FiltroTipos = {
  pessoa: true,
  projeto: true,
  tag: true,
  notas: true,
};

export default function KnowledgeSphere({
  graph,
  categorias,
  notas,
  itensPorPath,
  selecao,
  onSelecao,
  onAbrirNota,
  comandosRef,
  tipRef,
  onDestaqueLimpo,
  buscando = false,
}: {
  /** O destaque do chat foi desfeito por um clique na esfera. */
  onDestaqueLimpo?: () => void;
  /** A IA está consultando o Repositório: uma onda percorre a esfera. */
  buscando?: boolean;
  graph: Graph;
  categorias: CategoriasDoVault;
  /** Paths de todas as notas do inventário. */
  notas: string[];
  itensPorPath: Map<string, ItemContexto>;
  selecao: Selecao | null;
  onSelecao: (s: Selecao | null) => void;
  onAbrirNota: (path: string, titulo: string) => void;
  comandosRef: MutableRefObject<ComandosGrafo | null>;
  tipRef: RefObject<HTMLDivElement | null>;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cenaRef = useRef<CenaEsfera | null>(null);
  // Cor única da esfera = cor primária escolhida em Configurações › Tema
  // (vermelho por padrão). Trocar o tema recolore sem recriar a cena.
  const { primaryColorScheme } = useThemeContext();
  const paleta = useMemo(
    () => ({
      halo: primaryColorScheme["500"],
      miolo: primaryColorScheme["100"],
      linha: primaryColorScheme["300"],
    }),
    [primaryColorScheme],
  );
  const paletaRef = useRef(paleta);
  paletaRef.current = paleta;
  const buscandoRef = useRef(buscando);
  buscandoRef.current = buscando;
  // Sem WebGL a cena nem tenta subir — mostra o aviso no lugar.
  const [erro] = useState(() => !webglDisponivel());

  const esfera = useMemo(
    () => montarEsfera(graph, categorias, notas),
    [graph, categorias, notas],
  );
  const esferaRef = useRef<Esfera>(esfera);
  esferaRef.current = esfera;

  const [isoladas, setIsoladas] = useState<Set<string>>(new Set());
  const [tipos, setTipos] = useState<FiltroTipos>(TIPOS_INICIAIS);
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState(-1);
  const selIdRef = useRef<string | null>(null);

  // Os índices do destaque valem para a esfera em que foram calculados:
  // remontou, o destaque antigo simplesmente deixa de valer.
  const [destaqueBruto, setDestaqueBruto] = useState<
    (DestaqueEsfera & { esfera: Esfera }) | null
  >(null);
  const destaque = destaqueBruto?.esfera === esfera ? destaqueBruto : null;
  const setDestaque = useCallback(
    (d: DestaqueEsfera | null) =>
      setDestaqueBruto(d ? { ...d, esfera: esferaRef.current } : null),
    [],
  );
  const destaqueRef = useRef(destaque);
  destaqueRef.current = destaque;
  const onDestaqueLimpoRef = useRef(onDestaqueLimpo);
  onDestaqueLimpoRef.current = onDestaqueLimpo;

  // Busca da lateral + o que o chat procurou: os dois acendem do mesmo jeito.
  const buscaSet = useMemo(() => {
    const s = new Set(busca.trim() ? buscarTags(esfera.clusters, busca) : []);
    destaque?.clusters.forEach((i) => s.add(i));
    return s;
  }, [esfera, busca, destaque]);

  // Estado visual completo num ref: o hover muda a cada movimento do mouse e
  // não pode passar por setState (re-render a 60 Hz).
  const estadoRef = useRef<EstadoVisual>({
    categorias: isoladas,
    tipos,
    busca: buscaSet,
    selecionado,
    hover: -1,
  });
  estadoRef.current = {
    ...estadoRef.current,
    categorias: isoladas,
    tipos,
    busca: buscaSet,
    selecionado,
    caminho: destaque?.conexoes,
  };
  const intensRef = useRef<Float32Array | null>(null);

  const aplicar = useCallback(() => {
    const cena = cenaRef.current;
    if (!cena) return;
    const e = esferaRef.current;
    const st = estadoRef.current;
    if (!intensRef.current || intensRef.current.length !== e.particulas.total) {
      intensRef.current = new Float32Array(e.particulas.total);
    }
    cena.setIntensidades(intensidades(e, st, intensRef.current));
    cena.setConexoes(
      conexoesVisiveis(e, st),
      st.selecionado >= 0 || st.hover >= 0 || !!st.caminho?.size,
    );
  }, []);

  // Índice da partícula-núcleo de cada cluster (rótulos e foco).
  const nucleos = useMemo(() => {
    const out = new Int32Array(esfera.clusters.length).fill(-1);
    const p = esfera.particulas;
    for (let i = 0; i < p.total; i++) {
      if (p.papel[i] === Papel.Nucleo) out[p.cluster[i]] = i;
    }
    return out;
  }, [esfera]);

  const rotuloCategoria = useMemo(
    () => new Map(esfera.categorias.map((c) => [c.slug, c.label])),
    [esfera],
  );

  // ---- Seleção ----

  const montarSelecao = useCallback(
    (ci: number): Selecao => {
      const e = esferaRef.current;
      const c = e.clusters[ci];
      const relacoes = e.conexoes
        .filter((x) => x.a === ci || x.b === ci)
        .map((x) => {
          const o = e.clusters[x.a === ci ? x.b : x.a];
          return {
            id: o.id,
            titulo: o.titulo,
            rotulo: o.rotulo,
            peso: x.peso,
            manual: x.manual,
          };
        })
        .sort((a, b) => b.peso - a.peso);
      return {
        tipo: "entidade",
        id: c.id,
        titulo: c.titulo,
        rotulo: c.rotulo,
        kind: c.kind,
        notaPath: c.notaPath,
        relacoes,
        conteudos: c.conteudos,
      };
    },
    [],
  );

  const selecionarCluster = useCallback(
    (ci: number) => {
      const c = esferaRef.current.clusters[ci];
      if (!c) return;
      if (destaqueRef.current) {
        setDestaque(null);
        onDestaqueLimpoRef.current?.();
      }
      // Um cluster escondido pelos filtros volta a aparecer quando é escolhido.
      if (!clusterVisivel(c, estadoRef.current)) {
        setIsoladas(new Set());
        setTipos((t) => ({ ...t, [c.kind]: true }));
      }
      selIdRef.current = c.id;
      setSelecionado(ci);
      onSelecao(montarSelecao(ci));
      cenaRef.current?.focar(c.centro, c.raio);
    },
    [montarSelecao, onSelecao, setDestaque],
  );

  const limpar = useCallback(() => {
    selIdRef.current = null;
    setSelecionado(-1);
    onSelecao(null);
    cenaRef.current?.focar(null);
  }, [onSelecao]);

  // Painel fechado por fora (X do GrafoPainelContexto): volta à visão geral.
  useEffect(() => {
    if (selecao === null && selIdRef.current !== null) {
      selIdRef.current = null;
      setSelecionado(-1);
      cenaRef.current?.focar(null);
    }
  }, [selecao]);

  // ---- Tooltip ----

  const mostrarTip = useCallback(
    (a: Alvo | null) => {
      const tip = tipRef.current;
      const host = hostRef.current;
      const e = esferaRef.current;
      const st = estadoRef.current;
      const novoHover = a && a.i >= 0 ? e.particulas.cluster[a.i] : -1;
      if (st.hover !== novoHover) {
        estadoRef.current = { ...st, hover: novoHover };
        aplicar();
      }
      if (!tip || !host) return;
      if (!a) {
        tip.style.display = "none";
        return;
      }
      const p = e.particulas;
      const cats = (s: string[]) =>
        s
          .filter((x) => x !== SEM_ASSUNTO)
          .map((x) => rotuloCategoria.get(x) ?? x)
          .join(", ");
      let texto: string;
      if (p.papel[a.i] === Papel.Nucleo) {
        const c = e.clusters[p.cluster[a.i]];
        const partes = [
          c.titulo,
          ROTULO_KIND[c.kind],
          cats(c.categorias),
          `${c.conteudos.length} ${c.conteudos.length === 1 ? "nota" : "notas"}`,
          c.consolidado ? "consolidado" : "",
        ];
        texto = partes.filter(Boolean).join(" · ");
      } else {
        const path = p.path[a.i] ?? "";
        const item = itensPorPath.get(path);
        const dono = p.cluster[a.i] >= 0 ? e.clusters[p.cluster[a.i]] : null;
        texto = [
          item?.titulo ?? path.split("/").pop(),
          item?.tipo ?? "Nota",
          cats(p.categorias[a.i]),
          dono ? `em ${dono.titulo}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
      }
      const r = host.getBoundingClientRect();
      tip.textContent = texto;
      tip.style.display = "block";
      tip.style.left = `${r.left + a.x + 12}px`;
      tip.style.top = `${r.top + a.y + 12}px`;
    },
    [aplicar, itensPorPath, rotuloCategoria, tipRef],
  );

  // ---- Clique ----

  const clicar = useCallback(
    (a: Alvo | null) => {
      const e = esferaRef.current;
      if (!a) {
        if (estadoRef.current.selecionado >= 0) limpar();
        return;
      }
      const p = e.particulas;
      const papel = p.papel[a.i];
      const ci = p.cluster[a.i];
      const path = p.path[a.i];
      const abrir = (pp: string) =>
        onAbrirNota(pp, itensPorPath.get(pp)?.titulo ?? pp.split("/").pop()!);
      if (papel === Papel.Nucleo) selecionarCluster(ci);
      else if (papel === Papel.NotaDoCluster) {
        // Primeiro clique explora o agrupamento; dentro dele, abre a nota.
        if (ci === estadoRef.current.selecionado && path) abrir(path);
        else selecionarCluster(ci);
      } else if (papel === Papel.NotaSolta && path) abrir(path);
    },
    [itensPorPath, limpar, onAbrirNota, selecionarCluster],
  );

  // Handlers mais recentes para a cena (criada uma vez só).
  const handlersRef = useRef({ mostrarTip, clicar });
  handlersRef.current = { mostrarTip, clicar };

  // ---- Rótulos HTML (consolidados, selecionado, hover, busca) ----
  const nucleosRef = useRef(nucleos);
  nucleosRef.current = nucleos;
  const rotulosRef = useRef(new Map<number, HTMLDivElement>());
  const rotulados = useMemo(() => {
    const s = new Set<number>();
    esfera.clusters.forEach((c, i) => c.consolidado && s.add(i));
    buscaSet.forEach((i) => s.add(i));
    if (selecionado >= 0) {
      s.add(selecionado);
      for (const x of esfera.conexoes) {
        if (x.a === selecionado) s.add(x.b);
        else if (x.b === selecionado) s.add(x.a);
      }
    }
    return [...s];
  }, [esfera, buscaSet, selecionado]);

  const posicionarRotulos = useCallback(() => {
    const cena = cenaRef.current;
    const int = intensRef.current;
    if (!cena) return;
    const e = esferaRef.current;
    const st = estadoRef.current;
    for (const [ci, el] of rotulosRef.current) {
      const c = e.clusters[ci];
      const ni = nucleosRef.current[ci];
      // Resultado de busca e selecionado sempre rotulados, mesmo no verso da
      // esfera; os demais só no hemisfério voltado para a câmera.
      const forcado = ci === st.selecionado || st.busca.has(ci);
      const vis =
        c &&
        int &&
        ni >= 0 &&
        int[ni] > 0.3 &&
        (forcado || cena.deFrente(c.centro));
      const p = vis ? cena.projetar(c.centro) : null;
      if (!p) {
        el.style.opacity = "0";
        continue;
      }
      el.style.opacity = "1";
      el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, 14px)`;
    }
  }, []);

  // ---- Ciclo de vida da cena ----

  useEffect(() => {
    const host = hostRef.current;
    if (!host || erro) return;
    let cena: CenaEsfera;
    try {
      cena = new CenaEsfera(host, {
        onHover: (a) => handlersRef.current.mostrarTip(a),
        onClique: (a) => handlersRef.current.clicar(a),
        onQuadro: () => posicionarRotulos(),
      });
    } catch {
      return;
    }
    cenaRef.current = cena;
    cena.setCores(paletaRef.current);
    cena.setBuscando(buscandoRef.current);
    cena.setEsfera(esferaRef.current);
    aplicar();
    const tip = tipRef.current;
    return () => {
      cena.dispose();
      cenaRef.current = null;
      if (tip) tip.style.display = "none";
    };
  }, [aplicar, erro, posicionarRotulos, tipRef]);

  // Dados novos (Sincronizar / categorias da IA): troca a geometria e
  // reencontra a seleção pelo id.
  const esferaAplicadaRef = useRef<Esfera | null>(null);
  useEffect(() => {
    const cena = cenaRef.current;
    if (!cena || esferaAplicadaRef.current === esfera) return;
    const primeira = esferaAplicadaRef.current === null;
    esferaAplicadaRef.current = esfera;
    if (!primeira) cena.setEsfera(esfera);
    const id = selIdRef.current;
    const ci = id ? esfera.clusters.findIndex((c) => c.id === id) : -1;
    if (id && ci < 0) selIdRef.current = null;
    setSelecionado(ci);
  }, [esfera]);

  useEffect(() => {
    aplicar();
  }, [aplicar, esfera, isoladas, tipos, buscaSet, selecionado, destaque]);

  useEffect(() => {
    cenaRef.current?.setCores(paleta);
  }, [paleta]);

  useEffect(() => {
    cenaRef.current?.setBuscando(buscando);
  }, [buscando]);

  // Esc volta à visão geral (fora de campos de texto).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (estadoRef.current.selecionado >= 0) limpar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [limpar]);

  // ---- Canal painel → esfera (mesma interface do grafo 2D) ----
  useEffect(() => {
    comandosRef.current = {
      selecionar(id) {
        const ci = esferaRef.current.clusters.findIndex((c) => c.id === id);
        if (ci >= 0) selecionarCluster(ci);
      },
      reselecionar(id) {
        const ci = esferaRef.current.clusters.findIndex((c) => c.id === id);
        if (ci >= 0) onSelecao(montarSelecao(ci));
      },
      ligar(aId, bId) {
        const e = esferaRef.current;
        const a = e.clusters.findIndex((c) => c.id === aId);
        const b = e.clusters.findIndex((c) => c.id === bId);
        if (a < 0 || b < 0 || a === b) return;
        const existe = e.conexoes.some(
          (x) => (x.a === a && x.b === b) || (x.a === b && x.b === a),
        );
        if (existe) return;
        // Mesmo critério do 2D: a relação manual entra só no desenho; a fonte
        // de verdade é o .md, relido no próximo Sincronizar.
        e.conexoes.push({ a, b, peso: 0, fontes: [], manual: true });
        aplicar();
      },
      desligar(aId, bId) {
        const e = esferaRef.current;
        const ids = (k: number) => e.clusters[k]?.id;
        for (let i = e.conexoes.length - 1; i >= 0; i--) {
          const x = e.conexoes[i];
          if (!x.manual) continue;
          const [s, t] = [ids(x.a), ids(x.b)];
          if ((s === aId && t === bId) || (s === bId && t === aId))
            e.conexoes.splice(i, 1);
        }
        aplicar();
      },
      destacar({ notas, entidades }) {
        const e = esferaRef.current;
        const porId = new Map(e.clusters.map((c, i) => [c.id, i]));
        const alvos = new Set<number>();
        for (const id of entidades) {
          const ci = porId.get(id);
          if (ci !== undefined) alvos.add(ci);
        }
        // Nota não é cluster: acende o próprio (pessoa) ou as entidades que a
        // mencionam — as mais recorrentes, no máximo três.
        for (const p of notas) {
          const proprio = e.clusters.findIndex((c) => c.notaPath === p);
          if (proprio >= 0) {
            alvos.add(proprio);
            continue;
          }
          e.clusters
            .map((c, i) => ({ c, i }))
            .filter(({ c }) => c.conteudos.includes(p))
            .sort((a, b) => b.c.conteudos.length - a.c.conteudos.length)
            .slice(0, 3)
            .forEach(({ i }) => alvos.add(i));
        }
        if (!alvos.size) return 0;
        // O que foi procurado aparece mesmo com filtros ligados.
        setIsoladas(new Set());
        setTipos((t) => {
          const n = { ...t };
          alvos.forEach((ci) => (n[e.clusters[ci].kind] = true));
          return n;
        });
        const ids = e.clusters.map((c) => c.id);
        const adj = montarAdjacencia(
          ids,
          e.conexoes.map((x) => [ids[x.a], ids[x.b]] as const),
        );
        const { nos, arestas } = conectarAlvos(
          adj,
          [...alvos].map((ci) => ids[ci]),
        );
        const clusters = new Set([...nos].map((id) => porId.get(id)!));
        const conexoes = new Set<number>();
        e.conexoes.forEach((x, i) => {
          if (arestas.has(chaveAresta(ids[x.a], ids[x.b]))) conexoes.add(i);
        });
        selIdRef.current = null;
        setSelecionado(-1);
        onSelecao(null);
        setDestaque({ clusters, conexoes });
        // Câmera no centro do conjunto; espalhado demais, visão geral.
        const membros = [...clusters].map((ci) => e.clusters[ci]);
        const centro = [0, 1, 2].map(
          (k) => membros.reduce((s, c) => s + c.centro[k], 0) / membros.length,
        ) as [number, number, number];
        const espalhamento = Math.max(
          ...membros.map(
            (c) => Math.hypot(...c.centro.map((v, k) => v - centro[k])) + c.raio,
          ),
        );
        if (Math.hypot(...centro) < 1 || espalhamento > 8)
          cenaRef.current?.focar(null);
        else cenaRef.current?.focar(centro, Math.max(1, espalhamento / 3));
        return alvos.size;
      },
      limparDestaque() {
        setDestaque(null);
        cenaRef.current?.focar(null);
      },
    };
    return () => {
      comandosRef.current = null;
    };
  }, [aplicar, comandosRef, montarSelecao, onSelecao, selecionarCluster, setDestaque]);

  // ---- Contagens para os toggles ----
  const contagemTipos = useMemo(() => {
    const c = { pessoa: 0, projeto: 0, tag: 0, notas: esfera.notasSoltas };
    for (const x of esfera.clusters) c[x.kind] += 1;
    return c;
  }, [esfera]);

  const consolidados = esfera.clusters.filter((c) => c.consolidado).length;

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#060406] bg-[radial-gradient(ellipse_at_center,color-mix(in_oklab,var(--color-primary-950)_70%,#060406)_0%,color-mix(in_oklab,var(--color-primary-950)_25%,#060406)_55%,#030203_100%)]">
      <div ref={hostRef} className="absolute inset-0" />

      {/* Rótulos projetados — posicionados pela cena a cada quadro. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {rotulados.map((ci) => {
          const c = esfera.clusters[ci];
          if (!c) return null;
          return (
            <div
              key={c.id}
              ref={(el) => {
                if (el) rotulosRef.current.set(ci, el);
                else rotulosRef.current.delete(ci);
              }}
              className={clsx(
                "absolute start-0 top-0 max-w-40 truncate rounded px-1.5 py-0.5 text-[11px] whitespace-nowrap opacity-0 transition-opacity duration-200",
                ci === selecionado
                  ? "bg-primary-500/30 font-medium text-white"
                  : buscaSet.has(ci)
                    ? "bg-primary-400/20 text-primary-50"
                    : "text-primary-100/80",
              )}
              style={{ textShadow: "0 0 8px var(--color-primary-500)" }}
            >
              {c.titulo}
            </div>
          );
        })}
      </div>

      <SphereFiltros
        clusters={esfera.clusters}
        categorias={esfera.categorias}
        isoladas={isoladas}
        onAlternarCategoria={(slug) =>
          setIsoladas((s) => {
            const n = new Set(s);
            if (n.has(slug)) n.delete(slug);
            else n.add(slug);
            return n;
          })
        }
        onTodas={() => setIsoladas(new Set())}
        tipos={tipos}
        contagemTipos={contagemTipos}
        onAlternarTipo={(t) => setTipos((x) => ({ ...x, [t]: !x[t] }))}
        busca={busca}
        onBusca={setBusca}
        onEscolher={(ci) => selecionarCluster(ci)}
      />

      {selecionado >= 0 && (
        <button
          type="button"
          onClick={limpar}
          className="text-tiny absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-primary-300/30 bg-primary-500/15 px-3 py-1.5 text-primary-100 shadow-lg backdrop-blur-sm hover:bg-primary-500/25"
        >
          <ArrowsPointingOutIcon className="size-3.5" />
          Visão geral
        </button>
      )}

      {selecionado < 0 && (
        <span className="text-tiny pointer-events-none absolute start-4 bottom-4 z-10 hidden rounded-md bg-black/40 px-2 py-1 text-primary-100/70 backdrop-blur-sm sm:block">
          {esfera.clusters.length} agrupamentos · {consolidados} consolidados ·{" "}
          {esfera.notasSoltas} notas soltas — arraste para girar, role para
          aproximar, clique para explorar
        </span>
      )}

      {erro && (
        <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-primary-100/80">
          Não foi possível iniciar a visualização 3D (WebGL indisponível). Use o
          Grafo tradicional.
        </div>
      )}
    </div>
  );
}
