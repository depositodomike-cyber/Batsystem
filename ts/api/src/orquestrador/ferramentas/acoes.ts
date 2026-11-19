// AÇÕES do Assistente a partir do chat: enviar/responder e-mail, criar evento
// na agenda e criar/editar regras. Todas são escritas: nenhuma roda sem a
// aprovação humana dos parâmetros exatos (PoliticaExecucaoService) — o resumo
// abaixo é o texto que a pessoa lê no cartão de aprovação, então ele mostra
// tudo o que vai sair (destinatários, assunto, corpo, convidados).
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AcoesConectoresService } from '@/conectores/acoes-conectores.service';
import { MemoriasService } from '@/memorias/memorias.service';
import { PrismaService } from '@/prisma/prisma.service';
import { definirFerramenta, ErroFerramenta, type Ferramenta } from './ferramenta';

/** Teto do corpo de e-mail e da descrição do evento. */
export const MAX_CORPO_EMAIL = 20_000;
/** Quanto do corpo aparece no resumo (o parâmetro completo fica no cartão). */
const TRECHO_RESUMO = 400;

const email = z.string().trim().email().max(254);
const listaEmails = z.array(email).min(1).max(20);

const trecho = (t: string) => (t.length > TRECHO_RESUMO ? `${t.slice(0, TRECHO_RESUMO)}…` : t);

/** Linha da aprovação de uma resposta: destino real, remetente e assunto. */
export function detalheResposta(o: { de: string; responderPara: string; assunto: string }): string {
  const desvio = o.responderPara !== o.de ? ' | ⚠ ATENÇÃO: o Reply-To manda a resposta para outro endereço que não o remetente' : '';
  return `Vai para: ${o.responderPara} | Remetente original: ${o.de} | Assunto: ${o.assunto || '(sem assunto)'}${desvio}`;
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
  ) {}

  todas(): Ferramenta[] {
    return [
      this.enviarEmail(),
      this.responderEmail(),
      this.criarEventoAgenda(),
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
          const resumo = ctx.execucao?.aprovacaoId
            ? (
                await this.prisma.aprovacaoAcao.findFirst({
                  where: {
                    id: ctx.execucao.aprovacaoId,
                    empresaId: ctx.user.empresaId,
                    solicitanteId: ctx.user.id,
                    status: 'aprovada',
                  },
                  select: { resumo: true },
                })
              )?.resumo
            : undefined;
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
      }),
      risco: 'escrita_externa',
      permissao: 'conectores.visualizar',
      resumir: ({ titulo, inicio, fim, diaInteiro, local, descricao, participantes }) =>
        `Criar na Google Agenda: "${titulo}" — ${diaInteiro ? `dia inteiro, ${inicio.slice(0, 10)} → ${fim.slice(0, 10)}` : `${inicio} → ${fim}`}` +
        `${local ? `, em ${local}` : ''}` +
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
