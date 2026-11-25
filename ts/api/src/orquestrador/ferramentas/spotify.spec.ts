import { FerramentasSpotify, escolherItem } from './spotify';
import { RegistroFerramentasService } from './registro.service';
import { ErroSpotify } from '@/conectores/spotify-api.service';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';

const ctx = {
  user: { id: 'u1', empresaId: 'e1' } as AuthenticatedUser,
  organizacaoId: null,
  repositorioId: null,
};

const faixa = { uri: 'spotify:track:abc', tipo: 'faixa' as const, nome: 'Yellow', artista: 'Coldplay', capa: 'http://img' };
const playlist = { uri: 'spotify:playlist:p1', tipo: 'playlist' as const, nome: 'Foco', artista: 'Spotify', capa: null };
const ok = { ok: true as const, dispositivo: 'PC', volumeAnterior: 50 };

function montar() {
  const spotify = {
    buscar: jest.fn().mockResolvedValue([faixa, playlist]),
    tocar: jest.fn().mockResolvedValue(ok),
    volume: jest.fn().mockResolvedValue(ok),
    controlar: jest.fn().mockResolvedValue(ok),
    agoraTocando: jest.fn().mockResolvedValue({
      tocando: true, nome: 'Clocks', artista: 'Coldplay', uri: 'spotify:track:clk', dispositivo: 'PC', volume: 40,
    }),
  };
  const perfil = {
    obter: jest.fn().mockResolvedValue({ dados: {}, atualizadoEm: null }),
    salvarCategoria: jest.fn().mockResolvedValue({}),
  };
  const vazio = { todas: () => [] } as never;
  const registro = new RegistroFerramentasService(
    vazio, vazio, vazio, vazio, vazio, undefined, undefined,
    new FerramentasSpotify(spotify as never, perfil as never),
  );
  return { registro, spotify, perfil };
}

const ctxAvaliacao = { ...ctx, execucao: { id: 'x', etapaId: '' } };

describe('ferramentas do Spotify', () => {
  it('ficam na categoria música e as ações rodam sem pedir aprovação', async () => {
    const { registro } = montar();
    expect(registro.classificacao('spotify_tocar')).toEqual({ categoria: 'musica', nivel: 'contextual' });
    expect(registro.perfil('spotify_tocando_agora')?.risco).toBe('leitura');
    for (const [nome, entrada] of [
      ['spotify_tocar', { busca: 'yellow' }],
      ['spotify_controlar', { acao: 'pausar' }],
      ['spotify_definir_trilha_bom_dia', { atual: true }],
    ] as const) {
      expect(await registro.avaliar(nome, entrada, ctxAvaliacao)).toEqual({ decisao: 'permitir', risco: 'baixo' });
    }
  });

  it('spotify_tocar busca e toca o primeiro resultado do tipo pedido, na conta de quem pede', async () => {
    const { registro, spotify } = montar();
    const r = await registro.executar('spotify_tocar', { busca: 'lofi', tipo: 'playlist' }, ctx);
    expect(spotify.buscar).toHaveBeenCalledWith('e1', 'u1', 'lofi');
    expect(spotify.tocar).toHaveBeenCalledWith('e1', 'u1', 'spotify:playlist:p1', undefined);
    expect(r).toMatchObject({ ok: true, conteudo: expect.stringContaining('"Foco"') });
  });

  it('falha do player vira erro legível para o modelo', async () => {
    const { registro, spotify } = montar();
    spotify.tocar.mockResolvedValue({ ok: false, motivo: 'premium', mensagem: 'Exige Premium.' });
    const r = await registro.executar('spotify_tocar', { busca: 'yellow' }, ctx);
    expect(r).toMatchObject({ ok: false, erro: expect.stringContaining('Exige Premium.') });
  });

  it('busca sem conexão vira erro legível (não "falha interna")', async () => {
    const { registro, spotify } = montar();
    spotify.buscar.mockRejectedValue(new ErroSpotify(0, 'nao_conectado', 'O Spotify ainda não foi autorizado.'));
    const r = await registro.executar('spotify_tocar', { busca: 'yellow' }, ctx);
    expect(r).toEqual({ ok: false, erro: 'O Spotify ainda não foi autorizado.' });
  });

  it('spotify_controlar exige volume quando acao = volume', async () => {
    const { registro, spotify } = montar();
    expect((await registro.executar('spotify_controlar', { acao: 'volume' }, ctx)).ok).toBe(false);
    await registro.executar('spotify_controlar', { acao: 'volume', volume: 30 }, ctx);
    expect(spotify.volume).toHaveBeenCalledWith('e1', 'u1', 30);
    await registro.executar('spotify_controlar', { acao: 'proxima' }, ctx);
    expect(spotify.controlar).toHaveBeenCalledWith('e1', 'u1', 'proxima');
  });

  it('trocar a trilha com a música atual mantém o volume da fala já escolhido', async () => {
    const { registro, perfil } = montar();
    perfil.obter.mockResolvedValue({
      dados: { trilhaBomDia: { uri: 'spotify:track:old', nome: 'Old', artista: 'X', capa: '', volumeFala: '35', ativa: '' } },
      atualizadoEm: null,
    });
    const r = await registro.executar('spotify_definir_trilha_bom_dia', { atual: true }, ctx);
    expect(perfil.salvarCategoria).toHaveBeenCalledWith('e1', 'u1', 'trilhaBomDia', {
      uri: 'spotify:track:clk', nome: 'Clocks', artista: 'Coldplay', capa: '', volumeFala: '35', ativa: 'sim',
    });
    expect(r.ok).toBe(true);
  });

  it('desligar a trilha preserva a música salva', async () => {
    const { registro, perfil } = montar();
    const trilha = { uri: 'spotify:track:old', nome: 'Old', artista: 'X', capa: '', volumeFala: '20', ativa: 'sim' };
    perfil.obter.mockResolvedValue({ dados: { trilhaBomDia: trilha }, atualizadoEm: null });
    await registro.executar('spotify_definir_trilha_bom_dia', { desligar: true }, ctx);
    expect(perfil.salvarCategoria).toHaveBeenCalledWith('e1', 'u1', 'trilhaBomDia', { ...trilha, ativa: '' });
  });

  it('escolherItem respeita o tipo', () => {
    expect(escolherItem([faixa, playlist], 'playlist')).toBe(playlist);
    expect(escolherItem([playlist, faixa], 'faixa')).toBe(faixa);
    expect(escolherItem([playlist], 'qualquer')).toBe(playlist);
    expect(escolherItem([playlist], 'faixa')).toBeUndefined();
  });
});

describe('escolherItem — a faixa mais parecida com o que foi dito', () => {
  const f = (nome: string, artista: string) => ({ uri: `spotify:track:${nome}`, tipo: 'faixa' as const, nome, artista, capa: null });
  const forget = f('Forget', 'Xavier Rudd');
  const forgetHer = f('Forget Her', 'Jeff Buckley');
  const outra = f('Lover, You Should Have Come Over', 'Jeff Buckley');

  it('pula o primeiro resultado quando outro bate com o nome', () => {
    expect(escolherItem([forget, outra, forgetHer], 'faixa', 'forget her')).toBe(forgetHer);
  });

  it('nome + artista também conta', () => {
    expect(escolherItem([forget, forgetHer], 'faixa', 'forget her jeff buckley')).toBe(forgetHer);
  });

  it('empate ou sem busca: fica a ordem do Spotify', () => {
    expect(escolherItem([forgetHer, forget], 'faixa')).toBe(forgetHer);
    const a = f('Yellow', 'Coldplay');
    const b = f('Yellow', 'Coldplay (Live)');
    expect(escolherItem([a, b], 'faixa', 'yellow')).toBe(a);
  });

  it('respeita o tipo pedido', () => {
    const lista = { ...forgetHer, uri: 'spotify:playlist:x', tipo: 'playlist' as const };
    expect(escolherItem([forgetHer, lista], 'playlist', 'forget her')).toBe(lista);
  });
});
