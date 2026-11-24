import axios from "@/utils/axios";

// Leitura dos conectores Google (somente leitura) — Calendar e Drive.
// Os tokens ficam cifrados no servidor; o navegador só recebe os dados já
// normalizados.

export interface AgendaEvento {
  id: string;
  titulo: string;
  descricao?: string;
  local?: string;
  inicio: string;
  fim: string;
  diaInteiro: boolean;
  organizador?: string;
  participantes?: { email: string; nome?: string; confirmacao?: string; organizador?: boolean }[];
  link?: string;
  reuniaoUrl?: string;
  cancelado?: boolean;
  /** Agenda de onde veio. */
  calendarioId?: string;
  /** Cor da agenda (#rrggbb). */
  cor?: string;
  /** Versão no Google: edições conferem que ninguém mudou antes. */
  etag?: string;
  /** Direito na agenda + papel no evento. */
  podeEditar?: boolean;
  /** Resposta da própria pessoa, quando é convidada. */
  minhaResposta?: RespostaConvite;
  recorrente?: boolean;
}

export type RespostaConvite = "accepted" | "declined" | "tentative" | "needsAction";

export interface AgendaCalendario {
  id: string;
  nome: string;
  descricao?: string;
  cor: string;
  fuso?: string;
  primaria: boolean;
  /** owner | writer | reader | freeBusyReader */
  acesso: string;
  selecionada: boolean;
  criadaPeloOracle: boolean;
}

/** O que a conexão permite (escopos concedidos). */
export interface CapacidadesAgenda {
  conectado: boolean;
  ler: boolean;
  eventos: boolean;
  criarAgendas: boolean;
  lista: boolean;
}

export interface NovoEventoAgenda {
  titulo: string;
  inicio: string;
  fim: string;
  diaInteiro?: boolean;
  descricao?: string;
  local?: string;
  participantes?: string[];
  calendarioId?: string;
  comMeet?: boolean;
}

export interface NovaAgenda {
  nome: string;
  descricao?: string;
  fuso?: string;
  cor?: string;
}

const AGENDA = "/conectores/agenda/google-calendar";
const enc = encodeURIComponent;

export async function listarEventosAgendaApi(
  limite = 100,
): Promise<{ conta: string | null; eventos: AgendaEvento[] }> {
  const { data } = await axios.get<{ conta: string | null; eventos: AgendaEvento[] }>(
    `${AGENDA}/eventos`,
    { params: { limite } },
  );
  return data;
}

/** Eventos de todas as agendas visíveis (ou das pedidas) numa janela. */
export async function listarEventosJanelaApi(
  inicio: Date,
  fim: Date,
  calendarios?: string[],
): Promise<{ conta: string | null; eventos: AgendaEvento[] }> {
  const { data } = await axios.get<{ conta: string | null; eventos: AgendaEvento[] }>(
    `${AGENDA}/eventos`,
    {
      params: {
        inicio: inicio.toISOString(),
        fim: fim.toISOString(),
        ...(calendarios?.length ? { calendarios: calendarios.join(",") } : {}),
      },
    },
  );
  return data;
}

export async function capacidadesAgendaApi(): Promise<CapacidadesAgenda> {
  const { data } = await axios.get<CapacidadesAgenda>(`${AGENDA}/capacidades`);
  return data;
}

export async function listarCalendariosApi(): Promise<AgendaCalendario[]> {
  const { data } = await axios.get<{ calendarios: AgendaCalendario[] }>(`${AGENDA}/calendarios`);
  return data.calendarios;
}

export async function criarEventoAgendaApi(
  evento: NovoEventoAgenda,
): Promise<{ id: string | null; link: string | null }> {
  const { data } = await axios.post(`${AGENDA}/eventos`, evento);
  return data;
}

export async function editarEventoAgendaApi(
  calendarioId: string,
  eventoId: string,
  campos: Partial<NovoEventoAgenda> & { avisarConvidados?: boolean; etag?: string },
): Promise<void> {
  await axios.patch(`${AGENDA}/eventos/${enc(calendarioId)}/${enc(eventoId)}`, campos);
}

export async function excluirEventoAgendaApi(
  calendarioId: string,
  eventoId: string,
  opcoes: { etag?: string; avisar?: boolean } = {},
): Promise<void> {
  await axios.delete(`${AGENDA}/eventos/${enc(calendarioId)}/${enc(eventoId)}`, {
    params: {
      ...(opcoes.etag ? { etag: opcoes.etag } : {}),
      ...(opcoes.avisar ? { avisar: "true" } : {}),
    },
  });
}

export async function responderConviteApi(
  calendarioId: string,
  eventoId: string,
  resposta: Exclude<RespostaConvite, "needsAction">,
): Promise<void> {
  await axios.post(`${AGENDA}/eventos/${enc(calendarioId)}/${enc(eventoId)}/resposta`, { resposta });
}

export async function criarAgendaApi(agenda: NovaAgenda): Promise<{ id: string }> {
  const { data } = await axios.post(`${AGENDA}/calendarios`, agenda);
  return data;
}

export async function editarAgendaApi(calendarioId: string, agenda: Partial<NovaAgenda>): Promise<void> {
  await axios.patch(`${AGENDA}/calendarios/${enc(calendarioId)}`, agenda);
}

export async function excluirAgendaApi(calendarioId: string): Promise<void> {
  await axios.delete(`${AGENDA}/calendarios/${enc(calendarioId)}`);
}

export async function ajustarAgendaNaListaApi(
  calendarioId: string,
  ajuste: { cor?: string; oculta?: boolean },
): Promise<void> {
  await axios.patch(`${AGENDA}/calendarios/${enc(calendarioId)}/lista`, ajuste);
}

export interface DriveArquivo {
  id: string;
  nome: string;
  tipo: string;
  tipoRotulo: string;
  modificadoEm: string | null;
  dono: string | null;
  link: string | null;
  tamanho: number | null;
  importavel: boolean;
  /** Pasta (navegável; importar = importar o conteúdo). */
  pasta: boolean;
  pais: string[];
}

export interface DriveArquivoNaArvore extends DriveArquivo {
  /** Subpastas entre a pasta importada e o arquivo ("" = direto nela). */
  caminho: string;
}

const DRIVE = "/conectores/drive/google-drive";

/**
 * Conteúdo de uma pasta (`pasta`: "root", "compartilhados" ou id) ou, com
 * `busca`, arquivos e pastas de todo o Drive.
 */
export async function listarArquivosDriveApi(opts: {
  pasta?: string;
  busca?: string;
  pagina?: string;
} = {}): Promise<{ arquivos: DriveArquivo[]; proximaPagina: string | null }> {
  const { data } = await axios.get<{ arquivos: DriveArquivo[]; proximaPagina: string | null }>(
    `${DRIVE}/arquivos`,
    {
      params: {
        ...(opts.pasta ? { pasta: opts.pasta } : {}),
        ...(opts.busca ? { q: opts.busca } : {}),
        ...(opts.pagina ? { pagina: opts.pagina } : {}),
      },
    },
  );
  return data;
}

/** Pasta e o caminho da raiz até ela (breadcrumb). */
export async function pastaDriveApi(
  id: string,
): Promise<{ id: string; nome: string; caminho: { id: string; nome: string }[] }> {
  const { data } = await axios.get(`${DRIVE}/pastas/${encodeURIComponent(id)}`);
  return data;
}

/** Todos os arquivos dentro da pasta, recursivamente, com caminho relativo. */
export async function arvoreDriveApi(id: string): Promise<{
  pasta: { id: string; nome: string };
  arquivos: DriveArquivoNaArvore[];
  truncado: boolean;
}> {
  const { data } = await axios.get(`${DRIVE}/pastas/${encodeURIComponent(id)}/arvore`);
  return data;
}

/** Conta Google conectada ao Drive. */
export async function contaDriveApi(): Promise<string> {
  const { data } = await axios.get<{ conta: string }>(`${DRIVE}/conta`);
  return data.conta;
}

export async function conteudoArquivoDriveApi(
  id: string,
): Promise<{ arquivo: DriveArquivo; texto: string; truncado: boolean }> {
  const { data } = await axios.get<{ arquivo: DriveArquivo; texto: string; truncado: boolean }>(
    `/conectores/drive/google-drive/arquivos/${encodeURIComponent(id)}/conteudo`,
  );
  return data;
}

// O interceptor de `@/utils/axios` rejeita com `{ statusCode, message }`; um
// erro cru do axios traz `response.data.message`. Aceita os dois formatos.
type ErroApi = {
  statusCode?: number;
  message?: string | string[];
  response?: { status?: number; data?: { message?: string | string[] } };
};

function partes(err: unknown): { status?: number; msg: string } {
  const e = (err ?? {}) as ErroApi;
  const m = e.response?.data?.message ?? e.message;
  return {
    status: e.response?.status ?? e.statusCode,
    msg: Array.isArray(m) ? m.join(" ") : (m ?? ""),
  };
}

/** Mensagem do servidor (NestJS) ou a padrão. */
export function mensagemDoErro(err: unknown, padrao: string): string {
  return partes(err).msg || padrao;
}

/** O conector ainda não foi autorizado ("ainda não foi autorizado"). */
export function ehNaoConectado(err: unknown): boolean {
  return /ainda não foi autorizado/i.test(partes(err).msg);
}
