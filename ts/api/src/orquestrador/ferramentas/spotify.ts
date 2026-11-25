// Ferramentas do Spotify (conector pessoal): "Oracle, toca Coldplay",
// "pausa a música", "o que está tocando?", "troca a trilha do bom dia para…".
//
// O Oracle comanda o app do Spotify aberto num aparelho da pessoa (Spotify
// Connect, conta Premium) — funciona igual no navegador e no Oracle Desktop,
// porque quem fala com o Spotify é a API, não o Electron.
//
// Política: tocar/pausar/pular é ação externa, mas reversível e sem dado
// sensível — roda sem pedir aprovação (como `desktop_controlar_midia`), e
// fica auditada na etapa. Trocar a trilha do bom dia só muda uma preferência
// da própria pessoa.
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  ErroSpotify,
  SpotifyApiService,
  type ItemSpotify,
  type ResultadoPlayer,
} from '@/conectores/spotify-api.service';
import { PerfilService } from '@/perfil/perfil.service';
import { levenshtein, normalizar } from '@/desktop/vocabulario';
import { definirFerramenta, ErroFerramenta, type AvaliacaoDinamica, type Ferramenta } from './ferramenta';

/** Ação reversível e de baixo impacto: executa direto. */
const PERMITIR: AvaliacaoDinamica = { decisao: 'permitir', risco: 'baixo' };
const avaliarBaixo = async (): Promise<AvaliacaoDinamica> => PERMITIR;

const VOLUME_FALA_PADRAO = '20';

/** 0..1: quanto o item parece com o que foi pedido (nome, ou nome + artista). */
export function semelhancaItem(busca: string, item: ItemSpotify): number {
  const b = normalizar(busca);
  if (!b) return 0;
  const parecido = (alvo: string) => {
    const a = normalizar(alvo);
    if (!a) return 0;
    if (a === b) return 1;
    // "forget her jeff buckley" contém o nome inteiro "forget her".
    const contem = ` ${b} `.includes(` ${a} `) || ` ${a} `.includes(` ${b} `);
    const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
    return Math.max(lev, contem ? 0.9 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)) + 0.1 : 0);
  };
  return Math.max(parecido(item.nome), parecido(`${item.nome} ${item.artista}`), parecido(`${item.artista} ${item.nome}`));
}

/**
 * Resultado a tocar: do tipo pedido, o que mais se parece com a busca
 * (corrige o ranking do Spotify quando o ditado entende "forget her" e o
 * primeiro resultado é outra música). Sem busca, ou empate, vale a ordem do
 * Spotify — uma pequena penalidade por posição mantém a popularidade.
 */
export function escolherItem(
  itens: ItemSpotify[],
  tipo: 'faixa' | 'playlist' | 'qualquer',
  busca?: string,
): ItemSpotify | undefined {
  const candidatos = tipo === 'qualquer' ? itens : itens.filter((i) => i.tipo === tipo);
  if (!busca || candidatos.length < 2) return candidatos[0];
  let melhor = candidatos[0];
  let nota = -Infinity;
  candidatos.forEach((i, pos) => {
    const n = semelhancaItem(busca, i) - pos * 0.01;
    if (n > nota) {
      nota = n;
      melhor = i;
    }
  });
  return melhor;
}

/** Abaixo disto, tenta uma segunda busca sem as palavras de ligação. */
const SEMELHANCA_MINIMA = 0.5;
const LIGACAO = /\b(a musica|a música|musica|música|a cancao|a canção|the|to|de|do|da|no spotify)\b/gi;

/** Resultado do player escrito para o modelo (que responde à pessoa). */
export function textoResultado(r: ResultadoPlayer, sucesso: string): string {
  if (r.ok) return `${sucesso} (aparelho: ${r.dispositivo}).`;
  throw new ErroFerramenta(`${r.mensagem} Explique isso ao usuário; não tente de novo.`);
}

function rotulo(i: { nome: string; artista: string; tipo?: string }): string {
  return `"${i.nome}"${i.artista ? ` — ${i.artista}` : ''}${i.tipo === 'playlist' ? ' (playlist)' : ''}`;
}

const esquemaBusca = {
  busca: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('O que procurar no Spotify: música, artista, álbum ou playlist (ex.: "Coldplay Yellow", "lofi para focar").'),
  tipo: z
    .enum(['faixa', 'playlist', 'qualquer'])
    .optional()
    .describe('Padrão: faixa. Use playlist quando o usuário pedir playlist, estilo ou "algo para…".'),
};

@Injectable()
export class FerramentasSpotify {
  constructor(
    private readonly spotify: SpotifyApiService,
    private readonly perfil: PerfilService,
  ) {}

  todas(): Ferramenta[] {
    return [
      this.tocar(),
      this.controlar(),
      this.agoraTocando(),
      this.definirTrilha(),
    ] as Ferramenta[];
  }

  private async buscarUm(
    empresaId: string,
    usuarioId: string,
    busca: string,
    tipo: 'faixa' | 'playlist' | 'qualquer',
  ): Promise<ItemSpotify> {
    const procurar = async (q: string) => {
      try {
        return await this.spotify.buscar(empresaId, usuarioId, q);
      } catch (err) {
        if (err instanceof ErroSpotify) throw new ErroFerramenta(err.message);
        throw err;
      }
    };
    let item = escolherItem(await procurar(busca), tipo, busca);
    // Resultado pouco parecido: uma segunda busca, sem as palavras de ligação
    // que o ditado costuma inventar ("forget to forget" → "forget forget").
    const enxuta = busca.replace(LIGACAO, ' ').replace(/\s+/g, ' ').trim();
    if (enxuta && enxuta !== busca && (!item || semelhancaItem(busca, item) < SEMELHANCA_MINIMA)) {
      const outro = escolherItem(await procurar(enxuta), tipo, enxuta);
      if (outro && (!item || semelhancaItem(enxuta, outro) > semelhancaItem(busca, item))) item = outro;
    }
    if (!item) throw new ErroFerramenta(`Nada encontrado no Spotify para "${busca}". Peça outro nome ao usuário.`);
    return item;
  }

  private tocar() {
    return definirFerramenta({
      nome: 'spotify_tocar',
      descricao:
        'Procura e toca uma música ou playlist no Spotify do PRÓPRIO usuário (no app do Spotify aberto no computador ou celular dele). ' +
        'Use quando ele pedir para tocar/colocar/ouvir algo específico. Para só pausar, continuar ou pular, use spotify_controlar.',
      esquema: z
        .object({
          ...esquemaBusca,
          volume: z.number().int().min(0).max(100).optional().describe('Volume (0–100), só se o usuário pediu.'),
        })
        .strict(),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      categoria: 'musica',
      resumir: (e) => `Tocar "${e.busca}" no Spotify`,
      avaliar: avaliarBaixo,
      executar: async ({ busca, tipo, volume }, ctx) => {
        const item = await this.buscarUm(ctx.user.empresaId, ctx.user.id, busca, tipo ?? 'faixa');
        const r = await this.spotify.tocar(ctx.user.empresaId, ctx.user.id, item.uri, volume);
        return { conteudo: textoResultado(r, `Tocando ${rotulo(item)}`) };
      },
    });
  }

  private controlar() {
    return definirFerramenta({
      nome: 'spotify_controlar',
      descricao:
        'Controla o Spotify do PRÓPRIO usuário: pausar, continuar, próxima ou anterior; ou ajustar o volume do Spotify (0–100). ' +
        'Para tocar algo novo, use spotify_tocar.',
      esquema: z
        .object({
          acao: z.enum(['pausar', 'continuar', 'proxima', 'anterior', 'volume']),
          volume: z.number().int().min(0).max(100).optional().describe('Obrigatório quando acao = volume.'),
        })
        .strict()
        .refine((e) => e.acao !== 'volume' || e.volume !== undefined, {
          message: 'Informe o volume (0–100) para acao = volume.',
          path: ['volume'],
        }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      categoria: 'musica',
      resumir: (e) =>
        e.acao === 'volume'
          ? `Spotify: volume em ${e.volume}%`
          : `Spotify: ${{ pausar: 'pausar', continuar: 'continuar', proxima: 'próxima música', anterior: 'música anterior' }[e.acao]}`,
      avaliar: avaliarBaixo,
      executar: async ({ acao, volume }, ctx) => {
        if (acao === 'volume') {
          const r = await this.spotify.volume(ctx.user.empresaId, ctx.user.id, volume ?? 50);
          return { conteudo: textoResultado(r, `Volume do Spotify em ${volume}%`) };
        }
        const r = await this.spotify.controlar(ctx.user.empresaId, ctx.user.id, acao);
        const feito = { pausar: 'Pausado', continuar: 'Tocando de novo', proxima: 'Pulou para a próxima', anterior: 'Voltou para a anterior' }[acao];
        return { conteudo: textoResultado(r, feito) };
      },
    });
  }

  private agoraTocando() {
    return definirFerramenta({
      nome: 'spotify_tocando_agora',
      descricao:
        'Diz o que está tocando agora no Spotify do PRÓPRIO usuário (música, artista, aparelho e volume) e qual é a trilha do bom dia configurada.',
      esquema: z.object({}).strict(),
      risco: 'leitura',
      permissao: 'conectores.visualizar',
      categoria: 'musica',
      dadosExternos: true,
      executar: async (_e, ctx) => {
        const linhas: string[] = [];
        try {
          const agora = await this.spotify.agoraTocando(ctx.user.empresaId, ctx.user.id);
          linhas.push(
            agora
              ? `${agora.tocando ? 'Tocando' : 'Pausado'}: ${rotulo(agora)}` +
                  `${agora.dispositivo ? ` | aparelho: ${agora.dispositivo}` : ''}` +
                  `${agora.volume !== null ? ` | volume: ${agora.volume}%` : ''}`
              : 'Nada tocando no Spotify agora (ou o app está fechado).',
          );
        } catch (err) {
          if (err instanceof ErroSpotify) throw new ErroFerramenta(err.message);
          throw err;
        }
        const { dados } = await this.perfil.obter(ctx.user.empresaId, ctx.user.id);
        const t = dados.trilhaBomDia;
        linhas.push(
          t?.uri
            ? `Trilha do bom dia: ${rotulo(t)}${t.ativa === 'sim' ? '' : ' (desligada)'}.`
            : 'Nenhuma trilha do bom dia configurada.',
        );
        return { conteudo: linhas.join('\n') };
      },
    });
  }

  private definirTrilha() {
    return definirFerramenta({
      nome: 'spotify_definir_trilha_bom_dia',
      descricao:
        'Troca a "trilha do bom dia": a música do Spotify que começa junto com o Resumo Matinal ("Oracle, bom dia"). ' +
        'Use "atual": true para usar a música que está tocando agora; senão informe a busca. "desligar": true desliga a trilha.',
      esquema: z
        .object({
          busca: esquemaBusca.busca.optional(),
          tipo: esquemaBusca.tipo,
          atual: z.boolean().optional().describe('Usar a música tocando agora.'),
          desligar: z.boolean().optional().describe('Desligar a trilha do bom dia.'),
        })
        .strict()
        .refine((e) => Boolean(e.busca) || e.atual || e.desligar, {
          message: 'Informe busca, atual: true ou desligar: true.',
        }),
      risco: 'escrita_interna',
      permissao: 'conectores.visualizar',
      categoria: 'musica',
      resumir: (e) =>
        e.desligar
          ? 'Desligar a trilha do bom dia'
          : e.atual
            ? 'Usar a música tocando agora como trilha do bom dia'
            : `Trocar a trilha do bom dia para "${e.busca}"`,
      avaliar: avaliarBaixo,
      executar: async ({ busca, tipo, atual, desligar }, ctx) => {
        const { empresaId, id: usuarioId } = ctx.user;
        const { dados } = await this.perfil.obter(empresaId, usuarioId);
        const anterior = dados.trilhaBomDia;
        if (desligar) {
          if (!anterior?.uri) return { conteudo: 'Não havia trilha do bom dia configurada.' };
          await this.perfil.salvarCategoria(empresaId, usuarioId, 'trilhaBomDia', { ...anterior, ativa: '' });
          return { conteudo: `Trilha do bom dia desligada (${rotulo(anterior)} continua salva).` };
        }
        let item: { uri: string; nome: string; artista: string; capa: string | null };
        if (atual) {
          let agora;
          try {
            agora = await this.spotify.agoraTocando(empresaId, usuarioId);
          } catch (err) {
            if (err instanceof ErroSpotify) throw new ErroFerramenta(err.message);
            throw err;
          }
          if (!agora) throw new ErroFerramenta('Nada está tocando no Spotify agora. Peça o nome da música.');
          item = { uri: agora.uri, nome: agora.nome, artista: agora.artista, capa: null };
        } else {
          item = await this.buscarUm(empresaId, usuarioId, busca ?? '', tipo ?? 'faixa');
        }
        await this.perfil.salvarCategoria(empresaId, usuarioId, 'trilhaBomDia', {
          uri: item.uri,
          nome: item.nome,
          artista: item.artista,
          capa: item.capa ?? '',
          volumeFala: anterior?.volumeFala || VOLUME_FALA_PADRAO,
          ativa: 'sim',
        });
        return { conteudo: `Trilha do bom dia agora é ${rotulo(item)}.` };
      },
    });
  }
}
