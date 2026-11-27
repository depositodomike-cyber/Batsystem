import { Injectable, Logger } from '@nestjs/common';
import { OauthProviderService } from './oauth-provider.service';

const API = 'https://api.spotify.com/v1';
const CONECTOR = 'spotify';

/** Faixa ou playlist que pode ser escolhida como trilha. */
export interface ItemSpotify {
  uri: string;
  tipo: 'faixa' | 'playlist';
  nome: string;
  /** Artista(s) da faixa ou dono da playlist. */
  artista: string;
  capa: string | null;
}

/**
 * Motivos legíveis de não ter tocado (o front mostra um aviso e o resumo
 * segue sem música): sem aparelho com o Spotify aberto, conta sem Premium,
 * conector não autorizado ou outra falha do Spotify.
 */
export type MotivoFalhaPlayer = 'sem_dispositivo' | 'premium' | 'nao_conectado' | 'erro';

export type ResultadoPlayer =
  | { ok: true; dispositivo: string; volumeAnterior: number | null }
  | { ok: false; motivo: MotivoFalhaPlayer; mensagem: string };

export type AcaoPlayer = 'pausar' | 'continuar' | 'proxima' | 'anterior';

export interface AgoraTocando {
  tocando: boolean;
  nome: string;
  artista: string;
  uri: string;
  dispositivo: string | null;
  volume: number | null;
}

interface Dispositivo {
  id: string | null;
  is_active: boolean;
  is_restricted?: boolean;
  name: string;
  type: string;
  volume_percent: number | null;
  supports_volume?: boolean;
}

class ErroSpotify extends Error {
  constructor(
    readonly status: number,
    readonly motivo: MotivoFalhaPlayer,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

const MENSAGENS: Record<MotivoFalhaPlayer, string> = {
  sem_dispositivo: 'Abra o Spotify no computador ou no celular para tocar a trilha.',
  premium: 'Tocar pelo Oracle exige uma conta Spotify Premium.',
  nao_conectado: 'Conecte o Spotify em Configurações → Trilha do bom dia.',
  erro: 'O Spotify não respondeu. A trilha não foi tocada.',
};

/**
 * Player do Spotify pela Web API (Spotify Connect): o Oracle não toca áudio,
 * ele comanda o app do Spotify aberto em algum aparelho da pessoa. Usado pela
 * "trilha do bom dia" do resumo matinal.
 */
@Injectable()
export class SpotifyApiService {
  private readonly logger = new Logger(SpotifyApiService.name);

  constructor(private readonly oauth: OauthProviderService) {}

  /** Busca faixas e playlists pelo texto digitado. */
  async buscar(empresaId: string, usuarioId: string, q: string): Promise<ItemSpotify[]> {
    const termo = q.trim();
    if (!termo) return [];
    const params = new URLSearchParams({ q: termo, type: 'track,playlist', limit: '8' });
    const data = (await this.chamar(empresaId, usuarioId, 'GET', `/search?${params}`)) as {
      tracks?: { items?: Array<SpotifyTrack | null> };
      playlists?: { items?: Array<SpotifyPlaylist | null> };
    } | null;
    const faixas: ItemSpotify[] = (data?.tracks?.items ?? [])
      .filter((t): t is SpotifyTrack => Boolean(t?.uri))
      .map((t) => ({
        uri: t.uri,
        tipo: 'faixa',
        nome: t.name,
        artista: (t.artists ?? []).map((a) => a.name).join(', '),
        capa: menorImagem(t.album?.images),
      }));
    // A busca de playlists às vezes devolve itens nulos.
    const playlists: ItemSpotify[] = (data?.playlists?.items ?? [])
      .filter((p): p is SpotifyPlaylist => Boolean(p?.uri))
      .map((p) => ({
        uri: p.uri,
        tipo: 'playlist',
        nome: p.name,
        artista: p.owner?.display_name ?? 'Playlist',
        capa: menorImagem(p.images),
      }));
    return [...faixas, ...playlists];
  }

  /**
   * Toca `uri` (faixa ou playlist) no aparelho ativo — ou, sem nenhum ativo,
   * no primeiro disponível (preferindo o computador) — já no `volume` pedido.
   * Devolve o volume que estava antes, para o front restaurar depois.
   */
  async tocar(
    empresaId: string,
    usuarioId: string,
    uri: string,
    volume?: number,
  ): Promise<ResultadoPlayer> {
    try {
      const aparelho = await this.escolherDispositivo(empresaId, usuarioId);
      if (!aparelho?.id) return falha('sem_dispositivo');
      const volumeAnterior = aparelho.volume_percent ?? null;
      const ajustaVolume = volume !== undefined && aparelho.supports_volume !== false;
      if (ajustaVolume) {
        // Abaixa ANTES do play, para a música nunca começar alta por cima da voz.
        await this.volumeNo(empresaId, usuarioId, aparelho.id, volume).catch((err) =>
          this.logger.warn(`Spotify: volume antes do play falhou (${String(err)})`),
        );
      }
      const corpo = uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri };
      await this.chamar(
        empresaId,
        usuarioId,
        'PUT',
        `/me/player/play?device_id=${encodeURIComponent(aparelho.id)}`,
        corpo,
      );
      return { ok: true, dispositivo: aparelho.name, volumeAnterior };
    } catch (err) {
      return this.paraResultado(err);
    }
  }

  /** Ajusta o volume do aparelho ativo (0–100). A música continua tocando. */
  async volume(empresaId: string, usuarioId: string, pct: number): Promise<ResultadoPlayer> {
    try {
      const aparelho = await this.escolherDispositivo(empresaId, usuarioId, true);
      if (!aparelho?.id) return falha('sem_dispositivo');
      const volumeAnterior = aparelho.volume_percent ?? null;
      await this.volumeNo(empresaId, usuarioId, aparelho.id, pct);
      return { ok: true, dispositivo: aparelho.name, volumeAnterior };
    } catch (err) {
      return this.paraResultado(err);
    }
  }

  /**
   * Comando simples no player do aparelho ativo (voz: "pausa o Spotify",
   * "próxima música"). Sem aparelho ativo, `continuar` usa o melhor disponível.
   */
  async controlar(
    empresaId: string,
    usuarioId: string,
    acao: AcaoPlayer,
  ): Promise<ResultadoPlayer> {
    try {
      const aparelho = await this.escolherDispositivo(empresaId, usuarioId, acao !== 'continuar');
      if (!aparelho?.id) return falha('sem_dispositivo');
      const device = `device_id=${encodeURIComponent(aparelho.id)}`;
      const rota: Record<AcaoPlayer, ['PUT' | 'POST', string]> = {
        pausar: ['PUT', `/me/player/pause?${device}`],
        continuar: ['PUT', `/me/player/play?${device}`],
        proxima: ['POST', `/me/player/next?${device}`],
        anterior: ['POST', `/me/player/previous?${device}`],
      };
      const [metodo, caminho] = rota[acao];
      await this.chamar(empresaId, usuarioId, metodo, caminho);
      return { ok: true, dispositivo: aparelho.name, volumeAnterior: aparelho.volume_percent ?? null };
    } catch (err) {
      return this.paraResultado(err);
    }
  }

  /**
   * "Ducking" da palavra de ativação: se há música tocando acima de `pct`,
   * baixa para `pct` e devolve o volume de antes (o front restaura depois).
   * Nada tocando, sem aparelho, sem conector ou qualquer falha → não mexe.
   */
  async abaixarSeTocando(
    empresaId: string,
    usuarioId: string,
    pct: number,
  ): Promise<{ abaixou: boolean; volumeAnterior: number | null }> {
    const nada = { abaixou: false, volumeAnterior: null };
    try {
      const data = (await this.chamar(empresaId, usuarioId, 'GET', '/me/player')) as {
        is_playing?: boolean;
        device?: Partial<Dispositivo> | null;
      } | null;
      const aparelho = data?.device;
      const antes = aparelho?.volume_percent ?? null;
      if (!data?.is_playing || !aparelho?.id || aparelho.is_restricted) return nada;
      if (aparelho.supports_volume === false || antes === null || antes <= pct) return nada;
      await this.volumeNo(empresaId, usuarioId, aparelho.id, pct);
      return { abaixou: true, volumeAnterior: antes };
    } catch (err) {
      if (!(err instanceof ErroSpotify)) this.logger.warn(`Spotify (abaixar): ${String(err)}`);
      return nada;
    }
  }

  /** O que está tocando agora (null = nada tocando ou sem aparelho ativo). */
  async agoraTocando(empresaId: string, usuarioId: string): Promise<AgoraTocando | null> {
    const data = (await this.chamar(empresaId, usuarioId, 'GET', '/me/player')) as {
      is_playing?: boolean;
      device?: { name?: string; volume_percent?: number | null };
      item?: SpotifyTrack | null;
    } | null;
    if (!data?.item) return null;
    return {
      tocando: Boolean(data.is_playing),
      nome: data.item.name,
      artista: (data.item.artists ?? []).map((a) => a.name).join(', '),
      uri: data.item.uri,
      dispositivo: data.device?.name ?? null,
      volume: data.device?.volume_percent ?? null,
    };
  }

  // ---------- infra ----------

  private async volumeNo(
    empresaId: string,
    usuarioId: string,
    deviceId: string,
    pct: number,
  ): Promise<void> {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    await this.chamar(
      empresaId,
      usuarioId,
      'PUT',
      `/me/player/volume?volume_percent=${v}&device_id=${encodeURIComponent(deviceId)}`,
    );
  }

  /** Aparelho ativo; sem ele (e `soAtivo` falso), o melhor disponível. */
  private async escolherDispositivo(
    empresaId: string,
    usuarioId: string,
    soAtivo = false,
  ): Promise<Dispositivo | null> {
    const data = (await this.chamar(empresaId, usuarioId, 'GET', '/me/player/devices')) as {
      devices?: Dispositivo[];
    } | null;
    const lista = (data?.devices ?? []).filter((d) => d.id && !d.is_restricted);
    const ativo = lista.find((d) => d.is_active);
    if (ativo || soAtivo) return ativo ?? null;
    return lista.find((d) => d.type === 'Computer') ?? lista[0] ?? null;
  }

  /** Chamada autenticada; num 401 renova o token uma vez e repete. */
  private async chamar(
    empresaId: string,
    usuarioId: string,
    metodo: 'GET' | 'PUT' | 'POST',
    caminho: string,
    corpo?: unknown,
  ): Promise<unknown> {
    let token = await this.tokenOu(empresaId, usuarioId, false);
    let res = await this.fetch(token, metodo, caminho, corpo);
    if (res.status === 401) {
      token = await this.tokenOu(empresaId, usuarioId, true);
      res = await this.fetch(token, metodo, caminho, corpo);
    }
    if (res.status === 204 || res.status === 202) return null;
    const texto = await res.text();
    const json = texto ? safeJson(texto) : null;
    if (!res.ok) {
      const erro = (json as { error?: { message?: string; reason?: string } } | null)?.error;
      const motivo: MotivoFalhaPlayer =
        res.status === 403 && (erro?.reason === 'PREMIUM_REQUIRED' || /premium/i.test(erro?.message ?? ''))
          ? 'premium'
          : res.status === 404
            ? 'sem_dispositivo'
            : 'erro';
      this.logger.warn(`Spotify ${metodo} ${caminho.split('?')[0]} → ${res.status} ${erro?.message ?? ''}`);
      throw new ErroSpotify(res.status, motivo, erro?.message ?? `HTTP ${res.status}`);
    }
    return json;
  }

  private async tokenOu(empresaId: string, usuarioId: string, forcar: boolean): Promise<string> {
    try {
      return await this.oauth.getAccessToken(empresaId, usuarioId, CONECTOR, 'musica', null, {
        forcarRenovacao: forcar,
      });
    } catch (err) {
      throw new ErroSpotify(0, 'nao_conectado', err instanceof Error ? err.message : String(err));
    }
  }

  private fetch(token: string, metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
    return fetch(`${API}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
  }

  private paraResultado(err: unknown): ResultadoPlayer {
    if (err instanceof ErroSpotify) return falha(err.motivo);
    this.logger.warn(`Spotify: ${String(err)}`);
    return falha('erro');
  }
}

/** `buscar` relança: lá o front mostra o erro na própria busca. */
export { ErroSpotify };

interface SpotifyImage {
  url: string;
  width?: number | null;
}
interface SpotifyTrack {
  uri: string;
  name: string;
  artists?: Array<{ name: string }>;
  album?: { images?: SpotifyImage[] };
}
interface SpotifyPlaylist {
  uri: string;
  name: string;
  owner?: { display_name?: string | null };
  images?: SpotifyImage[] | null;
}

function menorImagem(imagens: SpotifyImage[] | null | undefined): string | null {
  if (!imagens?.length) return null;
  const ordenadas = [...imagens].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  // A menor que ainda tenha pelo menos 64px (miniatura nítida).
  return (ordenadas.find((i) => (i.width ?? 0) >= 64) ?? ordenadas[ordenadas.length - 1]).url;
}

function falha(motivo: MotivoFalhaPlayer): ResultadoPlayer {
  return { ok: false, motivo, mensagem: MENSAGENS[motivo] };
}

function safeJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}
