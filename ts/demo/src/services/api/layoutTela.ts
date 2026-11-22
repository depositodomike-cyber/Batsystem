import axios from "@/utils/axios";

// Layout visual de uma tela, por usuário (backend ts/api → /layout-tela/:tela).
// Só preferência de exibição — o servidor guarda o JSON sem interpretá-lo.

export type TelaComLayout = "grafo";

export async function obterLayoutTelaApi(
  tela: TelaComLayout,
): Promise<unknown | null> {
  const { data } = await axios.get<{ dados: unknown | null }>(
    `/layout-tela/${tela}`,
  );
  return data?.dados ?? null;
}

export async function salvarLayoutTelaApi(
  tela: TelaComLayout,
  dados: object,
): Promise<void> {
  await axios.put(`/layout-tela/${tela}`, { dados });
}
