// ----------------------------------------------------------------------
// Sinal global "o Repositório está sendo consultada".
// A barra de prompt (header) liga o sinal enquanto a pergunta roda no modo
// Memória; o grafo da tela Repositório escuta e "pensa" (anima) enquanto isso —
// mesma ligação que o Oracle faz com `Grafo.animar(true)` durante a busca
// no vault. Como os dois componentes vivem em árvores diferentes, o sinal
// trafega por um evento no window em vez de contexto.
// ----------------------------------------------------------------------

const EVENTO = "memoria:busca";

// Contador (e não booleano): duas buscas simultâneas — pergunta de topo e
// continuação dentro da janela — não podem desligar a animação uma da outra.
let ativas = 0;

/** Liga/desliga uma busca em andamento no Repositório. */
export function marcarBuscaMemoria(ativa: boolean): void {
  ativas = Math.max(0, ativas + (ativa ? 1 : -1));
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: ativas > 0 }));
}

/** Há alguma busca no Repositório em andamento agora? */
export function buscandoMemoria(): boolean {
  return ativas > 0;
}

/** Assina o sinal. Devolve a função de cancelamento. */
export function onBuscaMemoria(cb: (ativa: boolean) => void): () => void {
  const handler = (e: Event) => cb(!!(e as CustomEvent<boolean>).detail);
  window.addEventListener(EVENTO, handler);
  return () => window.removeEventListener(EVENTO, handler);
}

// ----------------------------------------------------------------------
// Foco: o que o chat procurou, para o Grafo/Knowledge Sphere marcar.
// Mesmo motivo do sinal acima — chat e grafo vivem em árvores diferentes.
// O último foco fica guardado por um tempo curto: se o usuário abrir o grafo
// logo depois (ou clicar numa fonte que navega até ele), o destaque aparece
// assim que o grafo terminar de montar.
// ----------------------------------------------------------------------

const EVENTO_FOCO = "memoria:focar";
const VALIDADE_FOCO_MS = 2 * 60_000;

export interface FocoMemoria {
  /** Títulos das notas usadas na resposta (fontes do Repositório). */
  titulos: string[];
  /** Texto da pergunta — onde aparecem as tags procuradas. */
  consulta: string;
}

let focoPendente: (FocoMemoria & { em: number }) | null = null;

/** Pede ao grafo que destaque o que o chat procurou. */
export function focarMemoria(foco: FocoMemoria): void {
  if (!foco.titulos.length && !foco.consulta.trim()) return;
  focoPendente = { ...foco, em: Date.now() };
  window.dispatchEvent(new CustomEvent<FocoMemoria>(EVENTO_FOCO, { detail: foco }));
}

/** Último foco ainda válido (e o descarta). Para o grafo que acabou de montar. */
export function consumirFocoPendente(): FocoMemoria | null {
  const f = focoPendente;
  focoPendente = null;
  if (!f || Date.now() - f.em > VALIDADE_FOCO_MS) return null;
  return { titulos: f.titulos, consulta: f.consulta };
}

/** Assina os pedidos de foco. Devolve a função de cancelamento. */
export function onFocarMemoria(cb: (foco: FocoMemoria) => void): () => void {
  const handler = (e: Event) => {
    focoPendente = null;
    cb((e as CustomEvent<FocoMemoria>).detail);
  };
  window.addEventListener(EVENTO_FOCO, handler);
  return () => window.removeEventListener(EVENTO_FOCO, handler);
}
