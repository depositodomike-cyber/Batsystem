import axios from "@/utils/axios";
import {
  obterPerfilApi,
  salvarCategoriaPerfilApi,
  type PerfilTrilhaBomDia,
} from "./perfil";

// Spotify (conector pessoal) — ts/api src/conectores/spotify.controller.ts.
// O Oracle não toca áudio: comanda o app do Spotify aberto em algum aparelho
// da pessoa (Spotify Connect). Tocar exige conta Premium.

const BASE = "/conectores/musica/spotify";

export interface ItemSpotify {
  uri: string;
  tipo: "faixa" | "playlist";
  nome: string;
  artista: string;
  capa: string | null;
}

export type ResultadoPlayer =
  | { ok: true; dispositivo: string; volumeAnterior: number | null }
  | {
      ok: false;
      motivo: "sem_dispositivo" | "premium" | "nao_conectado" | "erro";
      mensagem: string;
    };

export async function buscarSpotifyApi(q: string): Promise<ItemSpotify[]> {
  const { data } = await axios.get<{ itens: ItemSpotify[] }>(`${BASE}/buscar`, {
    params: { q },
  });
  return data.itens;
}

/** Toca a faixa/playlist já no `volume` pedido; devolve o volume que estava antes. */
export async function tocarSpotifyApi(uri: string, volume?: number): Promise<ResultadoPlayer> {
  const { data } = await axios.post<ResultadoPlayer>(`${BASE}/player/tocar`, { uri, volume });
  return data;
}

/** Ajusta o volume do aparelho ativo, sem parar a música. */
export async function volumeSpotifyApi(pct: number): Promise<ResultadoPlayer> {
  const { data } = await axios.put<ResultadoPlayer>(`${BASE}/player/volume`, {
    pct: Math.max(0, Math.min(100, Math.round(pct))),
  });
  return data;
}

/**
 * Baixa para `pct` só se houver música tocando acima disso. Devolve o volume
 * de antes quando abaixou (para restaurar), ou null quando não mexeu.
 */
export async function abaixarSpotifyApi(pct: number): Promise<number | null> {
  const { data } = await axios.put<{ abaixou: boolean; volumeAnterior: number | null }>(
    `${BASE}/player/abaixar`,
    { pct: Math.max(0, Math.min(100, Math.round(pct))) },
  );
  return data.abaixou ? data.volumeAnterior : null;
}

// ---------------------------------------------------------------- preferência

/** Trilha do bom dia já com os tipos certos (no servidor tudo é texto). */
export interface TrilhaBomDia {
  uri: string;
  nome: string;
  artista: string;
  capa: string | null;
  /** Volume do Spotify (0–100) enquanto o Oracle fala. */
  volumeFala: number;
  ativa: boolean;
}

export const VOLUME_FALA_PADRAO = 20;

export function trilhaDoPerfil(t: PerfilTrilhaBomDia | undefined): TrilhaBomDia | null {
  if (!t?.uri) return null;
  const v = Number.parseInt(t.volumeFala, 10);
  return {
    uri: t.uri,
    nome: t.nome,
    artista: t.artista,
    capa: t.capa || null,
    volumeFala: Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : VOLUME_FALA_PADRAO,
    ativa: t.ativa === "sim",
  };
}

export async function lerTrilhaBomDiaApi(): Promise<TrilhaBomDia | null> {
  const { dados } = await obterPerfilApi();
  return trilhaDoPerfil(dados.trilhaBomDia);
}

/** `null` apaga a trilha. */
export async function salvarTrilhaBomDiaApi(t: TrilhaBomDia | null): Promise<void> {
  await salvarCategoriaPerfilApi("trilhaBomDia", {
    uri: t?.uri ?? "",
    nome: t?.nome ?? "",
    artista: t?.artista ?? "",
    capa: t?.capa ?? "",
    volumeFala: String(t?.volumeFala ?? VOLUME_FALA_PADRAO),
    ativa: t?.ativa ? "sim" : "",
  });
}
