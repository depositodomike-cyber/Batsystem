// Transcrição de áudio por STT. No Oracle/Confi roda o Whisper local; no web
// usamos a API de transcrição da OpenAI. Nada roda no host.
import OpenAI, { toFile } from 'openai';

/**
 * Dica de vocabulário para o ditado de comandos: o modelo passa a esperar
 * "Oracle", os verbos de comando e nomes em inglês no meio do português
 * ("tocar Forget Her no Spotify") em vez de forçar tudo para palavras em
 * português. Fixa no servidor — o cliente não manda texto para o prompt.
 */
export const PROMPT_DITADO =
  'Comandos ditados ao assistente Oracle, em português, que podem citar nomes em inglês de músicas, artistas, ' +
  'aplicativos e sites. Ex.: Oracle, tocar Forget Her no Spotify. Toca a playlist Lo-Fi Beats. Abrir o Figma. ' +
  'Pausar a música. Próxima música. Abrir o Visual Studio Code.';

/** Modelo do ditado: melhor com idiomas misturados; o whisper-1 fica de reserva. */
const MODELO_DITADO = 'gpt-4o-transcribe';

export async function transcreverAudioOpenAI(
  apiKey: string,
  buffer: Buffer,
  filename: string,
  /** Idioma ISO-639-1 ("pt", "en"); melhora a precisão em trechos curtos. */
  idioma?: string,
  /** Ditado de comandos: modelo mais novo + dica de vocabulário. */
  opcoes: { ditado?: boolean } = {},
): Promise<string> {
  const client = new OpenAI({ apiKey });
  const file = await toFile(buffer, filename || 'audio.mp3');
  const pedir = async (model: string, prompt?: string) => {
    const resp = await client.audio.transcriptions.create({
      file,
      model,
      ...(idioma ? { language: idioma } : {}),
      ...(prompt ? { prompt } : {}),
    });
    return (resp.text || '').trim();
  };
  if (!opcoes.ditado) return pedir('whisper-1');
  try {
    return await pedir(MODELO_DITADO, PROMPT_DITADO);
  } catch {
    // Conta/chave sem acesso ao modelo novo: o whisper-1, com a mesma dica.
    return pedir('whisper-1', PROMPT_DITADO);
  }
}
