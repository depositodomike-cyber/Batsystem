import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { OauthProviderService } from './oauth-provider.service';
import { getProviderJson } from './provider-fetch';
import { capacidadesAgenda, segmentoId, type CapacidadesAgenda } from './agenda-capacidades';

/**
 * Um evento da agenda, já normalizado — mesmo contrato para qualquer
 * provedor de calendário (hoje só o Google Calendar), então a UI não sabe
 * de onde veio o evento.
 */
export interface AgendaEvento {
  id: string;
  titulo: string;
  descricao?: string;
  local?: string;
  /** ISO 8601. Em evento de dia inteiro é a meia-noite local do dia. */
  inicio: string;
  fim: string;
  diaInteiro: boolean;
  organizador?: string;
  participantes?: { email: string; nome?: string; confirmacao?: string; organizador?: boolean }[];
  /** Link do evento no calendário do provedor. */
  link?: string;
  /** Sala virtual (Meet/Hangouts), quando o evento tem uma. */
  reuniaoUrl?: string;
  /** Evento cancelado continua na listagem do provedor por um tempo. */
  cancelado?: boolean;
  /** Agenda (calendário) de onde o evento veio. */
  calendarioId?: string;
  /** Cor da agenda (#rrggbb). */
  cor?: string;
  /** Versão do evento no provedor: escritas conferem que ninguém mudou antes. */
  etag?: string;
  /** A pessoa pode alterar/excluir este evento (direito na agenda + papel no evento). */
  podeEditar?: boolean;
  /** Resposta da própria pessoa ao convite, quando é convidada. */
  minhaResposta?: RespostaConvite;
  /** Ocorrência de uma série recorrente. */
  recorrente?: boolean;
}

export type RespostaConvite = 'accepted' | 'declined' | 'tentative' | 'needsAction';

/** Uma agenda (calendário) da lista da pessoa. */
export interface AgendaCalendario {
  id: string;
  nome: string;
  descricao?: string;
  cor: string;
  fuso?: string;
  primaria: boolean;
  /** owner | writer | reader | freeBusyReader */
  acesso: string;
  /** Marcada como visível na lista do Google. */
  selecionada: boolean;
  /** Criada pelo Oracle: só essas podem ser renomeadas/excluídas daqui. */
  criadaPeloOracle: boolean;
}

/** Teto de eventos por requisição (o provedor pagina acima disso). */
const LIMITE_MAX = 100;
const LIMITE_PADRAO = 25;
/** Teto de eventos por agenda numa janela (semana/mês). */
const LIMITE_JANELA = 250;
/** Teto de agendas lidas de uma vez. */
const MAX_CALENDARIOS = 25;

const API = 'https://www.googleapis.com/calendar/v3';

interface GoogleEvent {
  id: string;
  etag?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  recurringEventId?: string;
  guestsCanModify?: boolean;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: {
    email?: string;
    displayName?: string;
    responseStatus?: string;
    self?: boolean;
    organizer?: boolean;
  }[];
  conferenceData?: {
    entryPoints?: { uri?: string; entryPointType?: string }[];
  };
}

interface GoogleCalendarListEntry {
  id: string;
  summary?: string;
  summaryOverride?: string;
  description?: string;
  backgroundColor?: string;
  timeZone?: string;
  primary?: boolean;
  accessRole?: string;
  selected?: boolean;
  hidden?: boolean;
  deleted?: boolean;
}

/** Rótulo em português do RSVP do convidado. */
const CONFIRMACAO: Record<string, string> = {
  accepted: 'Confirmado',
  declined: 'Recusado',
  tentative: 'Talvez',
  needsAction: 'Sem resposta',
};

const RESPOSTAS = new Set<string>(['accepted', 'declined', 'tentative', 'needsAction']);

/** Direito de escrita na agenda. */
export function podeEscreverNa(acesso: string | undefined): boolean {
  return acesso === 'owner' || acesso === 'writer';
}

/**
 * Leitura da agenda real do tenant, usando o token OAuth já guardado pelo
 * OauthProviderService (que renova sozinho quando expira). Mesmo desenho do
 * EmailApiService — só muda a API do outro lado.
 */
@Injectable()
export class AgendaApiService {
  private readonly logger = new Logger(AgendaApiService.name);

  constructor(
    private readonly oauth: OauthProviderService,
    private readonly prisma: PrismaService,
  ) {}

  /** O que a conexão desta pessoa permite (sem conexão: nada). */
  async capacidades(empresaId: string, usuarioId: string): Promise<CapacidadesAgenda & { conectado: boolean }> {
    const scopes = await this.oauth.escoposConcedidos(empresaId, usuarioId, 'google-calendar', 'agenda');
    return { conectado: scopes !== null, ...capacidadesAgenda(scopes ?? '') };
  }

  /**
   * Próximos eventos do calendário principal, do mais próximo ao mais
   * distante. `singleEvents` expande as séries recorrentes em ocorrências —
   * é o que a agenda mostra.
   */
  async listUpcoming(
    empresaId: string,
    /** Dono da conexão: a agenda é pessoal. */
    usuarioId: string,
    provedor: string,
    limite = LIMITE_PADRAO,
    /** Janela opcional (ISO). Sem ela: a partir de agora, sem fim. */
    janela: { inicio?: string; fim?: string } = {},
  ): Promise<AgendaEvento[]> {
    const max = Math.min(
      Math.max(1, Math.trunc(limite) || LIMITE_PADRAO),
      LIMITE_MAX,
    );
    const token = await this.token(empresaId, usuarioId, provedor);
    return this.listGoogle(token, 'primary', max, janela, { acesso: 'owner' });
  }

  /** Agendas da lista da pessoa (principal primeiro, depois por nome). */
  async listarCalendarios(empresaId: string, usuarioId: string): Promise<AgendaCalendario[]> {
    const token = await this.token(empresaId, usuarioId, 'google-calendar');
    const data = await getProviderJson<{ items?: GoogleCalendarListEntry[] }>(
      { logger: this.logger, label: 'Google Calendar', recurso: 'às agendas' },
      `${API}/users/me/calendarList?maxResults=250&showHidden=false`,
      token,
    );
    const criadas = new Set(
      (
        await this.prisma.agendaCriada.findMany({
          where: { empresaId, usuarioId },
          select: { calendarioId: true },
        })
      ).map((a) => a.calendarioId),
    );
    return (data.items ?? [])
      .filter((c) => !c.deleted && !c.hidden)
      .map((c) => ({
        id: c.id,
        nome: c.summaryOverride || c.summary || c.id,
        ...(c.description ? { descricao: c.description } : {}),
        cor: c.backgroundColor || '#1a73e8',
        ...(c.timeZone ? { fuso: c.timeZone } : {}),
        primaria: !!c.primary,
        acesso: c.accessRole ?? 'reader',
        selecionada: c.selected !== false,
        criadaPeloOracle: criadas.has(c.id),
      }))
      .sort((a, b) => Number(b.primaria) - Number(a.primaria) || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  /**
   * Eventos de várias agendas numa janela (semana/mês da tela). Sem
   * `calendarios`, lê as marcadas como visíveis. Uma agenda com erro não
   * derruba as outras.
   */
  async listarEventos(
    empresaId: string,
    usuarioId: string,
    janela: { inicio: string; fim: string; calendarios?: string[] },
  ): Promise<AgendaEvento[]> {
    const calendarios = await this.listarCalendarios(empresaId, usuarioId);
    const pedidos = janela.calendarios?.length
      ? calendarios.filter((c) => janela.calendarios!.includes(c.id))
      : calendarios.filter((c) => c.selecionada);
    const token = await this.token(empresaId, usuarioId, 'google-calendar');
    const listas = await Promise.all(
      pedidos.slice(0, MAX_CALENDARIOS).map((c) =>
        this.listGoogle(token, c.id, LIMITE_JANELA, janela, c).catch((err) => {
          this.logger.warn(`Agenda ${c.id} não lida: ${String(err)}`);
          return [] as AgendaEvento[];
        }),
      ),
    );
    return listas.flat().sort((a, b) => a.inicio.localeCompare(b.inicio));
  }

  /** Um evento, na versão atual do provedor (para aprovações e conferência de etag). */
  async lerEvento(
    empresaId: string,
    usuarioId: string,
    calendarioId: string,
    eventoId: string,
  ): Promise<AgendaEvento> {
    const token = await this.token(empresaId, usuarioId, 'google-calendar');
    const calendarios = await this.listarCalendarios(empresaId, usuarioId);
    // "primary" é apelido: na lista a principal aparece pelo e-mail (GH-23).
    const cal = calendarios.find((c) => c.id === calendarioId || (calendarioId === 'primary' && c.primaria));
    const e = await getProviderJson<GoogleEvent & { kind?: string }>(
      { logger: this.logger, label: 'Google Calendar', recurso: 'ao evento' },
      `${API}/calendars/${segmentoId(calendarioId)}/events/${segmentoId(eventoId)}`,
      token,
    );
    // Só evento de verdade segue para aprovação (defesa extra do GH-17).
    if (e.kind && e.kind !== 'calendar#event') {
      throw new BadRequestException('O id informado não é de um evento.');
    }
    return mapGoogle(e, { id: calendarioId, cor: cal?.cor, acesso: cal?.acesso ?? 'reader' });
  }

  private async token(empresaId: string, usuarioId: string, provedor: string): Promise<string> {
    if (provedor !== 'google-calendar') {
      // Provedor desconhecido já falha em getAccessToken; guarda de tipo.
      await this.oauth.getAccessToken(empresaId, usuarioId, provedor, 'agenda');
      throw new BadRequestException(`Provedor "${provedor}" não lê agenda.`);
    }
    return this.oauth.getAccessToken(empresaId, usuarioId, provedor, 'agenda');
  }

  private async listGoogle(
    token: string,
    calendarioId: string,
    max: number,
    janela: { inicio?: string; fim?: string } = {},
    cal: { id?: string; cor?: string; acesso: string },
  ): Promise<AgendaEvento[]> {
    const params = new URLSearchParams({
      timeMin: janela.inicio ?? new Date().toISOString(),
      ...(janela.fim ? { timeMax: janela.fim } : {}),
      maxResults: String(max),
      singleEvents: 'true',
      orderBy: 'startTime',
    });
    const data = await getProviderJson<{ items?: GoogleEvent[] }>(
      { logger: this.logger, label: 'Google Calendar', recurso: 'à agenda' },
      `${API}/calendars/${segmentoId(calendarioId)}/events?${params.toString()}`,
      token,
    );
    return (data.items ?? []).map((e) => mapGoogle(e, { ...cal, id: cal.id ?? calendarioId }));
  }
}

/** Evento do Google → contrato da UI. */
export function mapGoogle(
  e: GoogleEvent,
  cal: { id: string; cor?: string; acesso: string },
): AgendaEvento {
  // `date` (sem hora) = dia inteiro; `dateTime` já vem com offset.
  const diaInteiro = !!e.start?.date;
  const inicio = instante(e.start);
  const meet =
    e.hangoutLink ??
    e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')
      ?.uri;

  const participantes = (e.attendees ?? [])
    .filter((a) => !!a.email)
    .map((a) => ({
      email: a.email as string,
      ...(a.displayName ? { nome: a.displayName } : {}),
      ...(a.responseStatus
        ? {
            confirmacao: CONFIRMACAO[a.responseStatus] ?? a.responseStatus,
          }
        : {}),
      ...(a.organizer ? { organizador: true } : {}),
    }));

  const eu = (e.attendees ?? []).find((a) => a.self);
  // Sem convidados, ou sendo o organizador, quem escreve na agenda edita;
  // como convidado, só se o organizador deixou (guestsCanModify).
  const souOrganizador = !e.organizer || !!e.organizer.self || !eu;
  const podeEditar = podeEscreverNa(cal.acesso) && (souOrganizador || !!e.guestsCanModify);

  return {
    id: e.id,
    titulo: e.summary || '(sem título)',
    ...(e.description ? { descricao: e.description } : {}),
    ...(e.location ? { local: e.location } : {}),
    inicio,
    fim: instante(e.end) || inicio,
    diaInteiro,
    ...(e.organizer?.email
      ? { organizador: e.organizer.displayName || e.organizer.email }
      : {}),
    ...(participantes.length ? { participantes } : {}),
    ...(e.htmlLink ? { link: e.htmlLink } : {}),
    ...(meet ? { reuniaoUrl: meet } : {}),
    ...(e.status === 'cancelled' ? { cancelado: true } : {}),
    calendarioId: cal.id,
    ...(cal.cor ? { cor: cal.cor } : {}),
    ...(e.etag ? { etag: e.etag } : {}),
    podeEditar,
    ...(eu && !eu.organizer && eu.responseStatus && RESPOSTAS.has(eu.responseStatus)
      ? { minhaResposta: eu.responseStatus as RespostaConvite }
      : {}),
    ...(e.recurringEventId ? { recorrente: true } : {}),
  };
}

/** `{dateTime}` ou `{date}` do Google → ISO 8601. */
function instante(
  quando: { dateTime?: string; date?: string } | undefined,
): string {
  if (quando?.dateTime) return new Date(quando.dateTime).toISOString();
  // Dia inteiro: `2026-07-23` é interpretado como meia-noite local, não UTC,
  // para o evento não escorregar de dia em fusos negativos.
  if (quando?.date) return new Date(`${quando.date}T00:00:00`).toISOString();
  return '';
}
