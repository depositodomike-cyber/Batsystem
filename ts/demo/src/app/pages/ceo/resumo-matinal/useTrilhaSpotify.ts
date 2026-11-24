// ----------------------------------------------------------------------
// Trilha do bom dia: a música do Spotify escolhida em Configurações começa
// baixinha junto com o roteiro do Resumo Matinal e, quando o Oracle termina
// (ou o usuário para / sai da página), volta ao volume de antes e continua
// tocando.
//
// O Oracle não toca o áudio: comanda o app do Spotify (Spotify Connect). Nada
// aqui bloqueia ou atrasa a fala — se o Spotify falhar, o resumo segue sem
// música e só aparece um aviso discreto.
// ----------------------------------------------------------------------

import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";

import {
  lerTrilhaBomDiaApi,
  tocarSpotifyApi,
  volumeSpotifyApi,
  type TrilhaBomDia,
} from "@/services/api/spotify";

/** Volume "normal" quando não se sabe o de antes (ou ele era baixo demais). */
const VOLUME_DEPOIS_PADRAO = 60;

export function useTrilhaSpotify() {
  /** Preferência lida uma vez por página (o "?ouvir=1" pode chegar antes dela). */
  const trilhaRef = useRef<Promise<TrilhaBomDia | null> | null>(null);
  /** Play em andamento/concluído: o volume a restaurar, ou null se não tocou. */
  const tocandoRef = useRef<Promise<number | null> | null>(null);

  const trilha = useCallback(() => {
    trilhaRef.current ??= lerTrilhaBomDiaApi().catch(() => null);
    return trilhaRef.current;
  }, []);

  useEffect(() => {
    void trilha();
  }, [trilha]);

  /** Começa a trilha no volume da fala. Sem trilha ativa, não faz nada. */
  const iniciar = useCallback(() => {
    if (tocandoRef.current) return;
    tocandoRef.current = trilha()
      .then(async (t) => {
        if (!t?.ativa || !t.uri) return null;
        const r = await tocarSpotifyApi(t.uri, t.volumeFala);
        if (!r.ok) {
          toast.message(r.mensagem);
          return null;
        }
        const antes = r.volumeAnterior;
        return antes !== null && antes > t.volumeFala ? antes : VOLUME_DEPOIS_PADRAO;
      })
      .catch(() => {
        toast.message("O Spotify não respondeu. O resumo segue sem a trilha.");
        return null;
      });
  }, [trilha]);

  /** Volta ao volume normal; a música continua. Idempotente. */
  const finalizar = useCallback(() => {
    const p = tocandoRef.current;
    if (!p) return;
    tocandoRef.current = null;
    void p.then((volume) => {
      if (volume !== null) void volumeSpotifyApi(volume).catch(() => undefined);
    });
  }, []);

  // Sair da página não deixa a música presa no volume baixo.
  useEffect(() => finalizar, [finalizar]);

  return { iniciar, finalizar };
}
