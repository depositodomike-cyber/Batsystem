// ----------------------------------------------------------------------
// Etiquetas das tarefas — lista da conta, guardada no navegador.
//
// Antes era a lista fixa `labels` do template (data.ts). Agora o usuário
// cria e exclui as suas; a lista nasce com as do template para que as
// tarefas que já usam essas etiquetas continuem fazendo sentido.
// ----------------------------------------------------------------------

import type { ColorType } from "@/constants/app";
import { randomId } from "@/utils/randomId";
import { chaveConta, lerComMigracao } from "@/utils/escopoConta";
import { labels as ETIQUETAS_INICIAIS, type Label } from "./data";

const BASE = "ceo-kanban-etiquetas-v1";
const EVENTO = "kanban:etiquetas";

export function listarEtiquetas(): Label[] {
  if (typeof window === "undefined") return ETIQUETAS_INICIAIS;
  try {
    const raw = lerComMigracao(BASE);
    if (!raw) return ETIQUETAS_INICIAIS;
    const lista = JSON.parse(raw) as Label[];
    return Array.isArray(lista) ? lista : ETIQUETAS_INICIAIS;
  } catch {
    return ETIQUETAS_INICIAIS;
  }
}

function salvar(lista: Label[]): void {
  try {
    window.localStorage.setItem(chaveConta(BASE), JSON.stringify(lista));
  } catch {
    /* storage indisponível */
  }
  window.dispatchEvent(new Event(EVENTO));
}

/** Cria (ou devolve a existente com o mesmo texto, sem diferenciar caixa). */
export function criarEtiqueta(texto: string, cor: ColorType): Label {
  const t = texto.trim();
  const lista = listarEtiquetas();
  const igual = lista.find((l) => l.text.toLowerCase() === t.toLowerCase());
  if (igual) return igual;
  const nova: Label = { id: randomId(), text: t, color: cor };
  salvar([...lista, nova]);
  return nova;
}

export function excluirEtiqueta(id: string): void {
  salvar(listarEtiquetas().filter((l) => l.id !== id));
}

/** Avisa quando a lista muda (outra janela de tarefa, outro componente). */
export function aoMudarEtiquetas(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}
