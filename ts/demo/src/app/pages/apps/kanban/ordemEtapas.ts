// Ordem das etapas (colunas) do quadro.
// ----------------------------------------------------------------------
// Além de arrastar pelo cabeçalho, a pessoa escolhe a ordem pelo menu da
// etapa ("Mover para a esquerda/direita"); o "Editar quadro" usa as setas do formulário.
// Função pura, testada em ordemEtapas.test.ts.

export type Direcao = -1 | 1;

/** Índice de destino ao mover a etapa uma posição; null se já está na ponta. */
export function destinoEtapa(
  ids: readonly string[],
  columnId: string,
  direcao: Direcao,
): { inicio: number; fim: number } | null {
  const inicio = ids.indexOf(columnId);
  if (inicio < 0) return null;
  const fim = inicio + direcao;
  if (fim < 0 || fim >= ids.length) return null;
  return { inicio, fim };
}
