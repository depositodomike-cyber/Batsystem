// AÇÕES do Assistente a partir do chat: enviar/responder e-mail, criar/editar/
// excluir/responder eventos, criar agendas
// e criar/editar regras. Todas são escritas: nenhuma roda sem a
// aprovação humana dos parâmetros exatos (PoliticaExecucaoService) — o resumo
// abaixo é o texto que a pessoa lê no cartão de aprovação, então ele mostra
// tudo o que vai sair (destinatários, assunto, corpo, convidados).
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AcoesConectoresService } from '@/conectores/acoes-conectores.service';
import { AgendaApiService, type AgendaEvento } from '@/conectores/agenda-api.service';
import { ID_GOOGLE_VALIDO } from '@/conectores/agenda-capacidades';
import { MemoriasService } from '@/memorias/memorias.service';
import { PrismaService } from '@/prisma/prisma.service';
import {
  definirFerramenta,
  ErroFerramenta,
  type AvaliacaoDinamica,
  type ContextoFerramenta,
  type Ferramenta,
} from './ferramenta';

/** Teto do corpo de e-mail e da descrição do evento. */
export const MAX_CORPO_EMAIL = 20_000;
/** Quanto do corpo aparece no resumo (o parâmetro completo fica no cartão). */
const TRECHO_RESUMO = 400;

const email = z.string().trim().email().max(254);
const listaEmails = z.array(email).min(1).max(20);

/** Id de agenda/evento do Google: nada de "."/"..", barra ou espaço (GH-17). */
const idGoogle = z.string().trim().regex(ID_GOOGLE_VALIDO, 'Id inválido.');

/** Texto de terceiros no cartão: uma linha, sem aspas nem barras verticais, curto (GH-18). */
const limpo = (t: string, max = 120) => {
  const s = t.replace(/[\u0000-\u001f\u007f"|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

const trecho = (t: string) => (t.length > TRECHO_RESUMO ? `${t.slice(0, TRECHO_RESUMO)}…` : t);

/** Linha da aprovação de uma resposta: destino real, remetente e assunto. */
export function detalheResposta(o: { de: string; responderPara: string; assunto: string }): string {
  const desvio = o.responderPara !== o.de ? ' | ⚠ ATENÇÃO: o Reply-To manda a resposta para outro endereço que não o remetente' : '';
  return `Vai para: ${o.responderPara} | Remetente original: ${o.de} | Assunto: ${o.assunto || '(sem assunto)'}${desvio}`;
}

/**
 * Retrato do evento como está AGORA, para o cartão de aprovação: o dono vê o
 * que vai mudar/sumir, quem será avisado e se é série. Termina com a versão
 * (etag) que a execução exige — mudou depois da aprovação, nada é aplicado.
 */
export function detalheEvento(e: AgendaEvento): string {
  const quando = e.diaInteiro
    ? `dia inteiro, ${e.inicio.slice(0, 10)}`
    : `${e.inicio.replace('T', ' ').slice(0, 16)} → ${e.fim.replace('T', ' ').slice(11, 16)} (UTC)`;
  const todos = e.participantes ?? [];
  const convidados = todos.length
    ? ` | Convidados (serão avisados): ${todos.map((p) => limpo(p.email, 254)).slice(0, 20).join(', ')}` +
      `${todos.length > 20 ? ` e +${todos.length - 20} outros` : ''}`
    : '';
  const serie = e.recorrente ? ' | Série recorrente: só esta ocorrência' : '';
  return `Evento atual: "${limpo(e.titulo)}" — ${quando}${e.local ? ` | Local: ${limpo(e.local)}` : ''}${convidados}${serie} | Versão: ${e.etag ?? '?'}`;
}

/** Versão (etag) gravada no resumo aprovado por `detalheEvento`. */
export function versaoAprovada(resumo: string | undefined): string | undefined {
  const v = resumo?.match(/\| Versão: (\S+)$/)?.[1];
  return v && v !== '?' ? v : undefined;
}

/** Mensagem de erro do serviço (BadRequest etc.) devolvida ao modelo como ErroFerramenta. */
async function comoErroFerramenta<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ErroFerramenta) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new ErroFerramenta(`${msg} Explique isso ao usuário.`);
  }
}

@Injectable()
export class FerramentasAcoes {
  constructor(
    private readonly acoes: AcoesConectoresService,
    private readonly memorias: MemoriasService,
    private readonly prisma: PrismaService,
    private readonly agenda: AgendaApiService,
  ) {}

  todas(): Ferramenta[] {
    return [
      this.enviarEmail(),
      this.responderEmail(),
      this.criarEventoAgenda(),
      this.editarEventoAgenda(),
      this.excluirEventoAgenda(),
      this.responderConviteAgenda(),
      this.criarAgenda(),
      this.listarRegras(),
      this.criarRegra(),
      this.editarRegra(),
    ] as Ferramenta[];
  }

  // ---------------------------------------------------------------- e-mail

  private enviarEmail() {
    return definirFerramenta({
      nome: 'enviar_email',
      dadosExternos: true,
      descricao:
        'Envia um e-mail NOVO pela conta do PRÓPRIO usuário (Gmail ou Outlook conectado). ' +
        'Use só quando o usuário pedir para enviar/mandar um e-mail; escreva o texto completo. ' +
        'O usuário aprova destinatários, assunto e corpo antes do envio. Para responder um e-mail recebido, use responder_email.',
      esquema: z.object({
        provedor: z.enum(['gmail', 'outlook']).optional().describe('Padrão: gmail.'),
        para: listaEmails.describe('Destinatários (endereços de e-mail).'),
        cc: z.array(email).max(20).optional().describe('Cópia (opcional).'),
        assunto: z.string().trim().min(1).max(250),
        corpo: z.string().trim().min(1).max(MAX_CORPO_EMAIL).describe('Texto puro do e-mail.'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ provedor, para, cc, assunto, corpo }) =>
        `Enviar e-mail pelo ${provedor === 'outlook' ? 'Outlook' : 'Gmail'} para ${para.join(', ')}` +
        `${cc?.length ? ` (cc: ${cc.join(', ')})` : ''} — assunto "${assunto}":\n\n${trecho(corpo)}`,
      executar: async ({ provedor, para, cc, assunto, corpo }, ctx) =>
        comoErroFerramenta(async () => {
          await this.acoes.enviarEmail(ctx.user.empresaId, ctx.user.id, provedor ?? 'gmail', {
            para,
            cc,
            assunto,
            corpo,
          });
          return { conteudo: `E-mail enviado para ${para.join(', ')} com o assunto "${assunto}".` };
        }),
    });
  }

  private responderEmail() {
    return definirFerramenta({
      nome: 'responder_email',
      dadosExternos: true,
      descricao:
        'Responde a um e-mail da caixa do PRÓPRIO usuário, na mesma conversa. Use o id que ler_emails mostra. ' +
        'Use só quando o usuário pedir para responder; escreva a resposta completa. O usuário aprova o texto antes do envio.',
      esquema: z.object({
        provedor: z.enum(['gmail', 'outlook']).optional().describe('Padrão: gmail.'),
        mensagemId: z.string().trim().min(1).max(512).describe('Id do e-mail (campo "id" de ler_emails).'),
        corpo: z.string().trim().min(1).max(MAX_CORPO_EMAIL).describe('Texto puro da resposta.'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ provedor, corpo }) =>
        `Responder pelo ${provedor === 'outlook' ? 'Outlook' : 'Gmail'}:\n\n${trecho(corpo)}`,
      // GH-03: o destino real (Reply-To ou From) é lido ANTES e vai no resumo
      // que o dono aprova; na execução, só envia se ainda for o mesmo.
      avaliar: async ({ provedor, mensagemId }, ctx) => {
        try {
          const o = await this.acoes.lerOriginal(ctx.user.empresaId, ctx.user.id, provedor ?? 'gmail', mensagemId);
          return { decisao: 'aprovar', risco: 'escrita_externa', detalhe: detalheResposta(o) };
        } catch (err) {
          return {
            decisao: 'negar',
            risco: 'bloqueado',
            motivo: `Não consegui ler o e-mail a responder: ${err instanceof Error ? err.message : String(err)} Explique ao usuário.`,
          };
        }
      },
      executar: async ({ provedor, mensagemId, corpo }, ctx) =>
        comoErroFerramenta(async () => {
          const resumo = await this.resumoAprovado(ctx);
          const destino = resumo?.match(/Vai para: (.+?) \| /)?.[1];
          if (!destino) throw new ErroFerramenta('Resposta sem aprovação com o destinatário; nada foi enviado.');
          const r = await this.acoes.responderEmail(
            ctx.user.empresaId,
            ctx.user.id,
            provedor ?? 'gmail',
            mensagemId,
            corpo,
            destino,
          );
          return { conteudo: `Resposta enviada para ${r.para} ("${r.assunto}").` };
        }),
    });
  }

  // ---------------------------------------------------------------- agenda

  private criarEventoAgenda() {
    return definirFerramenta({
      nome: 'criar_evento_agenda',
      dadosExternos: true,
      descricao:
        'Cria um evento na Google Agenda do PRÓPRIO usuário. Datas em ISO 8601 com fuso (ex.: 2026-11-20T14:00:00-03:00); ' +
        'para dia inteiro use diaInteiro=true e datas AAAA-MM-DD (fim = dia seguinte). Com participantes, o Google envia os convites. ' +
        'Use só quando o usuário pedir para marcar/agendar algo. O usuário aprova os dados antes.',
      esquema: z.object({
        titulo: z.string().trim().min(1).max(200),
        inicio: z.string().trim().min(10).max(40),
        fim: z.string().trim().min(10).max(40),
        diaInteiro: z.boolean().optional(),
        descricao: z.string().trim().max(MAX_CORPO_EMAIL).optional(),
        local: z.string().trim().max(300).optional(),
        participantes: z.array(email).max(50).optional().describe('E-mails dos convidados (recebem convite).'),
        calendarioId: idGoogle.optional().describe('Agenda de destino (calendarioId de ler_agenda). Padrão: a principal.'),
        comMeet: z.boolean().optional().describe('Cria uma sala do Google Meet.'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ titulo, inicio, fim, diaInteiro, local, descricao, participantes, calendarioId, comMeet }) =>
        `Criar na Google Agenda${calendarioId && calendarioId !== 'primary' ? ` (agenda ${calendarioId})` : ''}: "${titulo}" — ${diaInteiro ? `dia inteiro, ${inicio.slice(0, 10)} → ${fim.slice(0, 10)}` : `${inicio} → ${fim}`}` +
        `${local ? `, em ${local}` : ''}${comMeet ? ', com Google Meet' : ''}` +
        `${participantes?.length ? `. Convites serão enviados para: ${participantes.join(', ')}` : ''}.` +
        `${descricao ? `\n\nDescrição${participantes?.length ? ' (vai para os convidados)' : ''}:\n${trecho(descricao)}` : ''}`,
      executar: async (evento, ctx) =>
        comoErroFerramenta(async () => {
          const inicio = Date.parse(evento.inicio);
          const fim = Date.parse(evento.fim);
          if (Number.isNaN(inicio) || Number.isNaN(fim) || fim < inicio) {
            throw new ErroFerramenta('Datas inválidas: use ISO 8601 e fim depois do início.');
          }
          const r = await this.acoes.criarEvento(ctx.user.empresaId, ctx.user.id, evento);
          return { conteudo: `Evento "${evento.titulo}" criado na agenda.${r.link ? ` Link: ${r.link}` : ''}` };
        }),
    });
  }

  /**
   * Alterar um evento existente. GH-03: `avaliar` lê o evento ANTES e põe no
   * resumo aprovado como ele está e a versão (etag); `executar` só aplica se
   * a versão ainda for a mesma — o Google recusa (412) se alguém mudou antes.
   */
  private editarEventoAgenda() {
    return definirFerramenta({
      nome: 'editar_evento_agenda',
      dadosExternos: true,
      descricao:
        'Altera um evento EXISTENTE na Google Agenda do PRÓPRIO usuário (título, horário, local, descrição, convidados). ' +
        'Use o id e o calendarioId que ler_agenda mostra, e só em evento marcado "pode editar". Envie só os campos que mudam; ' +
        'participantes SUBSTITUI a lista inteira de convidados. Em série recorrente, altera só a ocorrência indicada. ' +
        'Use só quando o usuário pedir para mudar/remarcar algo. O usuário aprova antes.',
      esquema: z.object({
        eventoId: idGoogle,
        calendarioId: idGoogle.optional().describe('Padrão: a agenda principal.'),
        titulo: z.string().trim().min(1).max(200).optional(),
        inicio: z.string().trim().min(10).max(40).optional(),
        fim: z.string().trim().min(10).max(40).optional(),
        diaInteiro: z.boolean().optional(),
        descricao: z.string().trim().max(MAX_CORPO_EMAIL).optional(),
        local: z.string().trim().max(300).optional(),
        participantes: z.array(email).max(50).optional().describe('Lista COMPLETA de convidados após a mudança.'),
        avisarConvidados: z.boolean().optional().describe('Avisa os convidados da mudança (padrão: sim, se houver).'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: (e) => {
        const mudancas = [
          e.titulo !== undefined ? `título → "${e.titulo}"` : '',
          e.inicio || e.fim
            ? `horário → ${e.diaInteiro ? `dia inteiro, ${(e.inicio ?? '').slice(0, 10)} → ${(e.fim ?? '').slice(0, 10)}` : `${e.inicio ?? '(mantém)'} → ${e.fim ?? '(mantém)'}`}`
            : '',
          e.local !== undefined ? `local → ${e.local || '(sem local)'}` : '',
          e.participantes ? `convidados → ${e.participantes.join(', ') || '(nenhum)'}` : '',
          e.descricao !== undefined ? `descrição → ${trecho(e.descricao) || '(vazia)'}` : '',
        ].filter(Boolean);
        return `Alterar evento na Google Agenda: ${mudancas.join('; ') || '(nada)'}`;
      },
      avaliar: async (e, ctx) => this.avaliarEvento(e.calendarioId, e.eventoId, ctx, { exigeEdicao: true }),
      executar: async (e, ctx) =>
        comoErroFerramenta(async () => {
          if (e.inicio && e.fim) {
            const a = Date.parse(e.inicio);
            const b = Date.parse(e.fim);
            if (Number.isNaN(a) || Number.isNaN(b) || b < a) {
              throw new ErroFerramenta('Datas inválidas: use ISO 8601 e fim depois do início.');
            }
          }
          const etag = versaoAprovada(await this.resumoAprovado(ctx));
          if (!etag) throw new ErroFerramenta('Alteração sem aprovação da versão do evento; nada foi alterado.');
          const { eventoId, calendarioId, avisarConvidados, ...campos } = e;
          const r = await this.acoes.editarEvento(
            ctx.user.empresaId,
            ctx.user.id,
            calendarioId || 'primary',
            eventoId,
            { ...campos, avisarConvidados: avisarConvidados ?? true },
            etag,
          );
          return { conteudo: `Evento alterado na agenda.${r.link ? ` Link: ${r.link}` : ''}` };
        }),
    });
  }

  private excluirEventoAgenda() {
    return definirFerramenta({
      nome: 'excluir_evento_agenda',
      dadosExternos: true,
      descricao:
        'Exclui (cancela) um evento da Google Agenda do PRÓPRIO usuário. Use o id e o calendarioId de ler_agenda, só em evento ' +
        'marcado "pode editar". Em série recorrente, exclui só a ocorrência indicada. Para recusar um convite de outra pessoa, ' +
        'use responder_convite_agenda. Use só quando o usuário pedir para cancelar/apagar. O usuário aprova antes.',
      esquema: z.object({
        eventoId: idGoogle,
        calendarioId: idGoogle.optional().describe('Padrão: a agenda principal.'),
        avisarConvidados: z.boolean().optional().describe('Avisa os convidados do cancelamento (padrão: sim).'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ avisarConvidados }) =>
        `Excluir evento da Google Agenda${avisarConvidados === false ? ' (sem avisar os convidados)' : ''}`,
      avaliar: async (e, ctx) => this.avaliarEvento(e.calendarioId, e.eventoId, ctx, { exigeEdicao: true }),
      executar: async ({ eventoId, calendarioId, avisarConvidados }, ctx) =>
        comoErroFerramenta(async () => {
          const etag = versaoAprovada(await this.resumoAprovado(ctx));
          if (!etag) throw new ErroFerramenta('Exclusão sem aprovação da versão do evento; nada foi excluído.');
          await this.acoes.excluirEvento(ctx.user.empresaId, ctx.user.id, calendarioId || 'primary', eventoId, {
            etagEsperado: etag,
            avisarConvidados: avisarConvidados ?? true,
          });
          return { conteudo: 'Evento excluído da agenda.' };
        }),
    });
  }

  private responderConviteAgenda() {
    const RESPOSTA = { sim: 'accepted', talvez: 'tentative', nao: 'declined' } as const;
    const ROTULO = { sim: 'Sim (vou)', talvez: 'Talvez', nao: 'Não (recusar)' } as const;
    return definirFerramenta({
      nome: 'responder_convite_agenda',
      dadosExternos: true,
      descricao:
        'Responde a um convite de evento recebido na Google Agenda do PRÓPRIO usuário: sim, talvez ou não. ' +
        'Use o id e o calendarioId de ler_agenda. O organizador é avisado. O usuário aprova antes.',
      esquema: z.object({
        eventoId: idGoogle,
        calendarioId: idGoogle.optional().describe('Padrão: a agenda principal.'),
        resposta: z.enum(['sim', 'talvez', 'nao']),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ resposta }) => `Responder convite na Google Agenda: ${ROTULO[resposta]}`,
      avaliar: async (e, ctx) => this.avaliarEvento(e.calendarioId, e.eventoId, ctx, { exigeConvite: true }),
      executar: async ({ eventoId, calendarioId, resposta }, ctx) =>
        comoErroFerramenta(async () => {
          await this.acoes.responderConvite(
            ctx.user.empresaId,
            ctx.user.id,
            calendarioId || 'primary',
            eventoId,
            RESPOSTA[resposta],
          );
          return { conteudo: `Convite respondido: ${ROTULO[resposta]}.` };
        }),
    });
  }

  private criarAgenda() {
    return definirFerramenta({
      nome: 'criar_agenda',
      dadosExternos: true,
      descricao:
        'Cria uma AGENDA nova (calendário secundário, ex.: "Viagens", "Projeto X") na Google Agenda do PRÓPRIO usuário. ' +
        'Não é para criar evento (use criar_evento_agenda). O usuário aprova antes.',
      esquema: z.object({
        nome: z.string().trim().min(1).max(200),
        descricao: z.string().trim().max(2000).optional(),
        fuso: z.string().trim().max(60).optional().describe('Fuso IANA, ex.: America/Sao_Paulo.'),
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ nome, descricao }) =>
        `Criar a agenda "${nome}" na Google Agenda${descricao ? ` — ${trecho(descricao)}` : ''}`,
      executar: async (a, ctx) =>
        comoErroFerramenta(async () => {
          const r = await this.acoes.criarAgenda(ctx.user.empresaId, ctx.user.id, a);
          return { conteudo: `Agenda "${a.nome}" criada (calendarioId: ${r.id}).` };
        }),
    });
  }

  /**
   * Lê o evento que vai ser mexido e decide: nega se a pessoa não pode
   * (direito/convite) e, se pode, devolve o retrato atual para a aprovação,
   * com a versão que a execução vai exigir.
   */
  private async avaliarEvento(
    calendarioId: string | undefined,
    eventoId: string,
    ctx: ContextoFerramenta,
    regra: { exigeEdicao?: boolean; exigeConvite?: boolean },
  ): Promise<AvaliacaoDinamica> {
    let ev: AgendaEvento;
    try {
      ev = await this.agenda.lerEvento(ctx.user.empresaId, ctx.user.id, calendarioId || 'primary', eventoId);
    } catch (err) {
      return {
        decisao: 'negar',
        risco: 'bloqueado',
        motivo: `Não consegui ler o evento: ${err instanceof Error ? err.message : String(err)} Explique ao usuário.`,
      };
    }
    if (regra.exigeEdicao && !ev.podeEditar) {
      return {
        decisao: 'negar',
        risco: 'bloqueado',
        motivo:
          'O usuário não pode alterar este evento (é convidado ou a agenda é só leitura). ' +
          'Explique; se for um convite, ofereça responder_convite_agenda.',
      };
    }
    if (regra.exigeConvite && !ev.minhaResposta) {
      return {
        decisao: 'negar',
        risco: 'bloqueado',
        motivo: 'O usuário não é convidado deste evento (ou é o organizador). Explique ao usuário.',
      };
    }
    return { decisao: 'aprovar', risco: 'escrita_externa', detalhe: detalheEvento(ev) };
  }

  /** Texto que o dono aprovou nesta execução (base do GH-03). */
  private async resumoAprovado(ctx: ContextoFerramenta): Promise<string | undefined> {
    if (!ctx.execucao?.aprovacaoId) return undefined;
    return (
      await this.prisma.aprovacaoAcao.findFirst({
        where: {
          id: ctx.execucao.aprovacaoId,
          empresaId: ctx.user.empresaId,
          solicitanteId: ctx.user.id,
          status: 'aprovada',
        },
        select: { resumo: true },
      })
    )?.resumo;
  }

  // ---------------------------------------------------------------- regras

  private listarRegras() {
    return definirFerramenta({
      nome: 'listar_regras',
      descricao:
        'Lista as regras (diretrizes que a IA segue em toda resposta) com id, título, se está ativa e um trecho. ' +
        'Use antes de editar_regra, para achar o id.',
      esquema: z.object({
        filtro: z.string().trim().max(120).optional().describe('Palavra no título ou no texto.'),
      }),
      risco: 'leitura',
      permissao: 'ia.usar',
      executar: async ({ filtro }, ctx) => {
        const f = filtro?.toLowerCase();
        const regras = (await this.memorias.list(ctx.user.empresaId)).filter(
          (r) => !f || r.title.toLowerCase().includes(f) || r.content.toLowerCase().includes(f),
        );
        if (regras.length === 0) return { conteudo: 'Nenhuma regra encontrada.' };
        return {
          conteudo: regras
            .slice(0, 50)
            .map(
              (r) =>
                `- id: ${r.id} | ${r.active ? 'ativa' : 'inativa'}${r.corporate ? ' | fixa da organização' : ''} | ${r.title}: ${trecho(r.content).replace(/\s+/g, ' ')}`,
            )
            .join('\n'),
        };
      },
    });
  }

  private criarRegra() {
    return definirFerramenta({
      nome: 'criar_regra',
      descricao:
        'Cria uma regra que a IA passa a seguir em TODA resposta (ex.: "responda sempre em tópicos"). ' +
        'Use quando o usuário pedir algo como "a partir de agora, sempre…" ou "crie uma regra". O usuário aprova antes.',
      esquema: z.object({
        titulo: z.string().trim().min(3).max(160),
        conteudo: z.string().trim().min(3).max(2000).describe('A regra, em uma ou poucas frases.'),
      }),
      risco: 'escrita_interna',
      permissao: 'ia.usar',
      avisarComDadosExternos: 'Regras valem para toda a organização e entram em todas as respostas da IA.',
      resumir: ({ titulo, conteudo }) =>
        `Criar a regra "${titulo}" (vale para toda a organização): ${conteudo}`,
      executar: async ({ titulo, conteudo }, ctx) =>
        comoErroFerramenta(async () => {
          // Regra pessoal: fixar como regra da organização só pela tela de Regras.
          const r = await this.memorias.create(
            ctx.user.empresaId,
            { title: titulo, content: conteudo, source: 'Assistente' },
            false,
          );
          return { conteudo: `Regra criada (id ${r.id}): "${r.title}". Ela vale a partir da próxima resposta.` };
        }),
    });
  }

  private editarRegra() {
    return definirFerramenta({
      nome: 'editar_regra',
      descricao:
        'Altera uma regra existente: título, texto ou se está ativa. Use o id de listar_regras. ' +
        'Regras fixas da organização só podem ser alteradas pela tela de Regras. O usuário aprova antes.',
      esquema: z
        .object({
          id: z.string().trim().min(1).max(64),
          titulo: z.string().trim().min(3).max(160).optional(),
          conteudo: z.string().trim().min(3).max(2000).optional(),
          ativa: z.boolean().optional(),
        })
        .refine((v) => v.titulo !== undefined || v.conteudo !== undefined || v.ativa !== undefined, {
          message: 'Informe ao menos um campo para alterar.',
        }),
      risco: 'escrita_interna',
      permissao: 'ia.usar',
      avisarComDadosExternos: 'Regras valem para toda a organização e entram em todas as respostas da IA.',
      // O resumo mostra a regra ATUAL (título e texto), não só o id.
      avaliar: async ({ id }, ctx) => {
        const atual = (await this.memorias.list(ctx.user.empresaId)).find((r) => r.id === id);
        if (!atual) return { decisao: 'negar', risco: 'bloqueado', motivo: 'Regra não encontrada; use listar_regras.' };
        return {
          decisao: 'aprovar',
          risco: 'escrita_interna',
          detalhe: `Regra atual: "${atual.title}" (${atual.active ? 'ativa' : 'inativa'}): ${trecho(atual.content)}`,
        };
      },
      resumir: ({ id, titulo, conteudo, ativa }) =>
        [
          `Alterar a regra ${id}:`,
          titulo !== undefined ? `título → "${titulo}"` : '',
          conteudo !== undefined ? `texto → "${conteudo}"` : '',
          ativa !== undefined ? (ativa ? 'ativar' : 'desativar') : '',
        ]
          .filter(Boolean)
          .join(' '),
      executar: async ({ id, titulo, conteudo, ativa }, ctx) =>
        comoErroFerramenta(async () => {
          const r = await this.memorias.update(
            ctx.user.empresaId,
            id,
            { title: titulo, content: conteudo, active: ativa },
            false,
          );
          return { conteudo: `Regra "${r.title}" atualizada (${r.active ? 'ativa' : 'inativa'}).` };
        }),
    });
  }
}
