// ----------------------------------------------------------------------
// "Ducking" do Spotify na conversa por voz: ao ouvir "Oracle" (ou ao abrir o
// ditado pelo microfone), a música que estiver tocando no Spotify baixa para o
// volume da fala; quando o ciclo termina (pedido enviado e resposta falada
// concluída, ou cancelado) ela volta ao volume de antes.
//
// Tudo é silencioso: sem Spotify conectado, sem aparelho ou nada tocando, não
// faz nada. Durante o Resumo Matinal quem manda no volume é a trilha do bom
// dia (useTrilhaSpotify), então aqui não se mexe.
// ----------------------------------------------------------------------

import { useEffect, useState } from "react";

import { briefingAtivo } from "@/app/pages/ceo/resumo-matinal/sessao";
import {
  abaixarSpotifyApi,
  VOLUME_FALA_PADRAO,
  volumeSpotifyApi,
} from "@/services/api/spotify";
import { estaFalando } from "@/utils/falar";

/** Sem atividade por este tempo (e sem o Oracle falando), a música volta. */
const LIMITE_MS = 30_000;
/** Intervalo para conferir se a resposta falada já terminou. */
const CHECAGEM_MS = 300;

export interface DuckingSpotify {
  /** Baixa a música se houver alguma tocando. Repetir só renova o prazo. */
  abaixar: () => void;
  /** Ainda no mesmo ciclo (ex.: pergunta enviada, esperando a resposta): renova o prazo. */
  manter: () => void;
  /** Fim do ciclo: volta ao volume de antes assim que o Oracle parar de falar. */
  restaurar: () => void;
  /** Volta já (sem esperar a fala); resolve quando o Spotify respondeu ou em `maxMs`. */
  restaurarJa: (maxMs?: number) => Promise<void>;
}

/** Estado do ciclo fora do React: um por barra, criado uma vez. */
function criarDucking() {
  /** Volume a restaurar (null = não abaixou); null = fora de um ciclo. */
  let volume: Promise<number | null> | null = null;
  let prazo: ReturnType<typeof setTimeout> | null = null;
  let espera: ReturnType<typeof setInterval> | null = null;

  const limpar = () => {
    if (prazo) clearTimeout(prazo);
    if (espera) clearInterval(espera);
    prazo = null;
    espera = null;
  };

  const devolver = (): Promise<void> => {
    const p = volume;
    limpar();
    if (!p) return Promise.resolve();
    volume = null;
    return p.then((v) =>
      v === null
        ? undefined
        : volumeSpotifyApi(v).then(
            () => undefined,
            () => undefined,
          ),
    );
  };

  const armarPrazo = () => {
    if (prazo) clearTimeout(prazo);
    prazo = setTimeout(() => {
      prazo = null;
      // Resposta longa ainda sendo lida: espera mais um pouco.
      if (estaFalando()) armarPrazo();
      else void devolver();
    }, LIMITE_MS);
  };

  const abaixar = () => {
    if (espera) {
      clearInterval(espera);
      espera = null;
    }
    if (!volume) {
      if (briefingAtivo()) return;
      volume = abaixarSpotifyApi(VOLUME_FALA_PADRAO).catch(() => null);
    }
    armarPrazo();
  };

  const manter = () => {
    if (volume) armarPrazo();
  };

  const restaurar = () => {
    if (!volume || espera) return;
    if (!estaFalando()) {
      void devolver();
      return;
    }
    espera = setInterval(() => {
      if (!estaFalando()) void devolver();
    }, CHECAGEM_MS);
  };

  const restaurarJa = (maxMs = 1500) =>
    Promise.race([devolver(), new Promise<void>((r) => setTimeout(r, maxMs))]);

  return { abaixar, manter, restaurar, restaurarJa, devolver };
}

export function useDuckingSpotify(): DuckingSpotify {
  const [ducking] = useState(criarDucking);

  // Sair (desmontar a barra) não deixa a música presa no volume baixo.
  useEffect(() => () => void ducking.devolver(), [ducking]);

  return ducking;
}
