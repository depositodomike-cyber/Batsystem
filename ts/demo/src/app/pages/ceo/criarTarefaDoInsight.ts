// "Criar tarefa" a partir de um insight — usado pelo bloco "Ação sugerida" do
// modal, pelo atalho do card e pelo item "Criar Tarefa" do menu •••. Tarefas
// não têm backend: viram um card em "A fazer" do primeiro quadro do To-Do
// (localStorage), pelo mesmo caminho do Resumo matinal.

import { toast } from "sonner";

import { criarTarefa } from "./resumo-matinal/operacoes";

/** Cria a tarefa e avisa com toast. Devolve se deu certo. */
export function criarTarefaDoInsight(titulo: string): boolean {
  const t = titulo.trim();
  if (!t) return false;
  try {
    const r = criarTarefa(t);
    toast.success("Tarefa criada", {
      description: `“${t}” entrou em ${r.board} › ${r.column}.`,
    });
    return true;
  } catch (err) {
    toast.error(
      err instanceof Error && err.message
        ? err.message
        : "Não foi possível criar a tarefa.",
    );
    return false;
  }
}
