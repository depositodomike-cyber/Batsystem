import axios from "@/utils/axios";

import type { EmailItem } from "@/app/data/emails";

// Caixa de entrada real dos conectores de e-mail (ts/api, EmailApiService).
// O backend já normaliza Gmail, Outlook e IMAP para o mesmo formato — daqui
// para cima a página não sabe de qual provedor veio a mensagem.

export interface CaixaDeEntrada {
  /** Conta autorizada (ex.: voce@empresa.com), quando o provedor devolve. */
  conta: string | null;
  emails: EmailItem[];
  /** Cursor para os e-mails mais antigos; `null` quando não há mais. */
  proximaPagina: string | null;
}

/**
 * Uma página da caixa de entrada do provedor conectado. `conta` escolhe qual
 * conta (ausente = a primeira); `cursor` é o `proximaPagina` anterior.
 */
export async function fetchCaixaDeEntradaApi(
  provedor: string,
  opcoes: { limite?: number; conta?: string | null; cursor?: string | null } = {},
): Promise<CaixaDeEntrada> {
  const { data } = await axios.get<CaixaDeEntrada>(
    `/conectores/email/${encodeURIComponent(provedor)}/mensagens`,
    {
      params: {
        limite: opcoes.limite ?? 25,
        ...(opcoes.conta ? { conta: opcoes.conta } : {}),
        ...(opcoes.cursor ? { cursor: opcoes.cursor } : {}),
      },
    },
  );
  return {
    conta: data.conta ?? null,
    emails: data.emails ?? [],
    proximaPagina: data.proximaPagina ?? null,
  };
}
