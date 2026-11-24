import axios from "@/utils/axios";
import { ehDesktop } from "@/utils/desktop";

// Estado dos conectores no backend (ts/api, módulo src/conectores).
// O catálogo continua estático no front (src/app/data/conectores.ts);
// daqui só consumimos o ESTADO de conexão por empresa — o mesmo lido e
// alterado pelo servidor MCP (/mcp).

/** Credenciais de formulário: só os NOMES dos campos, nunca os valores. */
export interface CredenciaisResumo {
  campos: string[];
  atualizadoEm: string | null;
}

/** Uma conta conectada (Gmail, Outlook e IMAP podem ter várias). */
export interface ContaConectada {
  /** Identificador da conta no conector (e-mail em minúsculas; "" se única). */
  contaRef: string;
  /** Rótulo exibido (e-mail/usuário autorizado). */
  conta: string | null;
  connectedAt: string;
  hasCredentials: boolean;
  credenciais: CredenciaisResumo | null;
}

export interface ConectorStatus {
  id: string;
  connected: boolean;
  connectedAt: string | null;
  /** Conta/workspace autorizada via OAuth (ex.: nome do time Slack). */
  workspace: string | null;
  /** True quando há credenciais OAuth reais (não só o toggle de estado). */
  hasCredentials: boolean;
  /**
   * Credenciais informadas por formulário (Teams, WhatsApp, OneDrive,
   * YouTube, Zapier, IMAP), quando houver. `null` nos demais. O servidor
   * devolve apenas quais campos estão preenchidos — valor nenhum volta.
   */
  credenciais: CredenciaisResumo | null;
  /** Todas as contas conectadas, da mais antiga para a mais nova. */
  contas?: ContaConectada[];
}

/** Resultado de "Ressincronizar", por conta. */
export interface ResultadoSincronizacao {
  conta: string | null;
  ok: boolean;
  erro?: string;
}

/** Estado de conexão de todos os conectores da empresa. */
export async function fetchConectoresApi(): Promise<ConectorStatus[]> {
  const { data } = await axios.get<ConectorStatus[]>("/conectores");
  return data;
}

/**
 * Grava as credenciais do conector e o ativa.
 *
 * Substitui o conjunto inteiro de campos — o formulário sempre envia todos.
 * O servidor recusa (400) id de campo fora da spec e obrigatório em branco.
 * `conta`: nos conectores com várias contas (IMAP), a conta sendo editada;
 * ausente, cria uma conta nova.
 */
export async function salvarCredenciaisConectorApi(
  id: string,
  campos: Record<string, string>,
  conta?: string | null,
): Promise<ConectorStatus> {
  const { data } = await axios.put<ConectorStatus>(
    `/conectores/${encodeURIComponent(id)}/credenciais`,
    { campos },
    { params: conta ? { conta } : undefined },
  );
  return data;
}

/** Ativa um conector (idempotente). */
export async function connectConectorApi(id: string): Promise<void> {
  await axios.post(`/conectores/${encodeURIComponent(id)}/conectar`);
}

/**
 * Desativa um conector (idempotente). Com `conta`, só aquela conta; sem ela,
 * todas as contas do conector.
 */
export async function disconnectConectorApi(
  id: string,
  conta?: string | null,
): Promise<void> {
  await axios.delete(`/conectores/${encodeURIComponent(id)}`, {
    params: conta ? { conta } : undefined,
  });
}

/**
 * "Ressincronizar": força a renovação do token (OAuth) ou um novo login
 * (IMAP), confirma a conta no provedor e devolve o estado atualizado com o
 * resultado por conta.
 */
export async function ressincronizarConectorApi(
  id: string,
  conta?: string | null,
): Promise<ConectorStatus & { sincronizacao: ResultadoSincronizacao[] }> {
  const { data } = await axios.post<
    ConectorStatus & { sincronizacao: ResultadoSincronizacao[] }
  >(`/conectores/${encodeURIComponent(id)}/sincronizar`, undefined, {
    params: conta ? { conta } : undefined,
  });
  return data;
}

/** Conectores com várias contas por pessoa. */
const MULTICONTA = new Set(["gmail", "outlook", "imap"]);

export function ehMulticonta(connectorId: string): boolean {
  return MULTICONTA.has(connectorId);
}

/** Conectores que aceitam "Ressincronizar". */
const RESSINCRONIZAVEIS = new Set([
  "gmail",
  "outlook",
  "imap",
  "google-calendar",
  "google-drive",
  "spotify",
]);

export function suportaRessincronizar(connectorId: string): boolean {
  return RESSINCRONIZAVEIS.has(connectorId);
}

// Conectores com OAuth real: cada um tem sua família de rotas no backend
// (`/conectores/<familia>/<provedor>/...`).
const OAUTH_BASE: Record<string, string> = {
  slack: "/conectores/slack",
  gmail: "/conectores/email/gmail",
  outlook: "/conectores/email/outlook",
  "google-calendar": "/conectores/agenda/google-calendar",
  "google-drive": "/conectores/drive/google-drive",
  spotify: "/conectores/musica/spotify",
};

/**
 * URL de autorização OAuth do conector — o navegador deve ser redirecionado
 * para ela. No Oracle Desktop o pedido leva `origem=desktop`: a autorização
 * acontece no navegador do sistema e a API devolve o usuário ao app. Falha com 503 se o servidor não tem as credenciais do provedor
 * (SLACK_*, GOOGLE_*, MICROSOFT_*).
 *
 * `adicionarConta`: pede ao provedor o seletor de contas, para conectar uma
 * conta diferente das já conectadas (Gmail, Outlook).
 */
export async function getOauthAuthorizeUrlApi(
  connectorId: string,
  opcoes: { adicionarConta?: boolean } = {},
): Promise<string> {
  const base = OAUTH_BASE[connectorId];
  if (!base) {
    throw new Error(`Conector "${connectorId}" não tem fluxo OAuth.`);
  }
  const params: Record<string, string> = {};
  if (ehDesktop()) params.origem = "desktop";
  if (opcoes.adicionarConta) params.adicionar = "1";
  const { data } = await axios.get<{ url: string }>(`${base}/autorizar`, {
    params: Object.keys(params).length ? params : undefined,
  });
  return data.url;
}

// Conectores que sabem confirmar a conta autorizada contra a API do provedor
// (o Slack não expõe essa rota).
const CONTA_SUPORTADA = [
  "gmail",
  "outlook",
  "google-calendar",
  "google-drive",
  "spotify",
];

/** True quando o conector oferece o botão "Testar conexão". */
export function suportaTesteDeConexao(connectorId: string): boolean {
  return CONTA_SUPORTADA.includes(connectorId);
}

/**
 * Confirma a conexão contra a API do provedor (renovando o token se preciso)
 * e devolve a conta autorizada.
 */
export async function checkContaConectorApi(
  connectorId: string,
  conta?: string | null,
): Promise<string> {
  const base = OAUTH_BASE[connectorId];
  if (!base || !suportaTesteDeConexao(connectorId)) {
    throw new Error(`Conector "${connectorId}" não confirma a conta.`);
  }
  const { data } = await axios.get<{ conta: string }>(`${base}/conta`, {
    params: conta ? { conta } : undefined,
  });
  return data.conta;
}
