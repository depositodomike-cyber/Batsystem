import axios from "@/utils/axios";
import type { AiConnection } from "./aiConnection";
import { PROVEDORES_PADRAO } from "./aiCredential";

/**
 * Seletor de modelo do Topbar (por usuário, guardado no servidor — vale para
 * o chat e para tudo que usa IA de texto: briefing, insights, geradores…).
 *
 * - `fila`: a ordem de Configurações → IA (comportamento original);
 * - `manual`: um modelo cadastrado primeiro, a fila como reserva;
 * - `alfred`: o pago cadastrado mais barato que serve para a tarefa;
 * - `alfred_free`: só modelos gratuitos verificados; nunca um pago.
 */
export type ModoIa = "fila" | "manual" | "alfred" | "alfred_free";

/**
 * Alfred Free com dado sensível (memória, e-mails, anexos, diretrizes, dados
 * pessoais): `perguntar` a cada pergunta, `bloquear` sempre, ou `livre`
 * (sem checagem). Em nenhum caso há chamada paga.
 */
export type PoliticaSensiveis = "perguntar" | "bloquear" | "livre";

export interface OpcoesModelo {
  modo: ModoIa;
  connectionId: string | null;
  freeSensiveis: PoliticaSensiveis;
  conexoes: AiConnection[];
  /** Há uma chave OpenRouter ativa (requisito do Alfred Free). */
  alfredFreeDisponivel: boolean;
}

/** O modelo que de fato respondeu, como a API devolve na resposta. */
export interface ModeloUsado {
  provider: string;
  model: string;
  modo: ModoIa;
  gratuito: boolean;
}

export async function obterModoIa(): Promise<OpcoesModelo> {
  const { data } = await axios.get<OpcoesModelo>("/ai/modo");
  return data;
}

export async function definirModoIa(
  modo: ModoIa,
  connectionId?: string | null,
  freeSensiveis?: PoliticaSensiveis,
): Promise<OpcoesModelo> {
  const { data } = await axios.put<OpcoesModelo>("/ai/modo", {
    modo,
    ...(modo === "manual" ? { connectionId } : {}),
    ...(freeSensiveis ? { freeSensiveis } : {}),
  });
  return data;
}

/**
 * Erro de IA com o motivo estruturado do servidor. `confirmar_sensivel` = o
 * Alfred Free precisa da confirmação do usuário para enviar esta pergunta.
 */
export class ErroIa extends Error {
  constructor(
    message: string,
    readonly codigo?: string,
    readonly motivos: string[] = [],
  ) {
    super(message);
    this.name = "ErroIa";
  }
}

/** Código do bloqueio do Alfred Free, venha o erro do SSE ou do axios. */
export function bloqueioDoErro(e: unknown): { codigo?: string; motivos: string[] } {
  if (e instanceof ErroIa) return { codigo: e.codigo, motivos: e.motivos };
  if (e && typeof e === "object" && "codigo" in e) {
    const o = e as { codigo?: unknown; motivos?: unknown };
    return {
      codigo: typeof o.codigo === "string" ? o.codigo : undefined,
      motivos: Array.isArray(o.motivos) ? (o.motivos as string[]) : [],
    };
  }
  return { motivos: [] };
}

/** Nome do modelo pelo catálogo; o id cru se o catálogo não conhece. */
export function nomeDoModelo(provider: string, model: string): string {
  return (
    PROVEDORES_PADRAO.find((p) => p.id === provider)?.models.find(
      (m) => m.id === model && m.modality === "text",
    )?.name ?? model
  );
}

/** Rótulo curto do modo, para a linha "via …" das respostas. */
export const ROTULO_MODO: Record<ModoIa, string> = {
  fila: "Fila",
  manual: "Manual",
  alfred: "Alfred",
  alfred_free: "Alfred Free",
};
