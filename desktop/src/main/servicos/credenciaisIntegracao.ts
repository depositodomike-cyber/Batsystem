import { dialog, type BrowserWindow } from "electron";
import { estadoBackend, reiniciarBackend } from "./backend";
import { lerConfig, salvarConfig, variavelDaApi } from "./segredos";

/**
 * Credenciais do APP de uma integração (client id/secret criados pelo dono no
 * portal do provedor), gravadas só no backend.bin (DPAPI) — sem trocar o banco,
 * ao contrário da importação do ambiente de desenvolvimento.
 *
 * Lista fechada: cada integração declara exatamente quais variáveis aceita e
 * o formato de cada uma. Nada fora disso chega à configuração da API, e toda
 * gravação pede confirmação num diálogo nativo (que a interface não controla).
 * Valores nunca voltam para a interface nem vão para log.
 */

interface SpecIntegracao {
  rotulo: string;
  campos: Record<string, { variavel: string; formato: RegExp }>;
}

const INTEGRACOES: Record<string, SpecIntegracao> = {
  spotify: {
    rotulo: "Spotify",
    campos: {
      clientId: { variavel: "SPOTIFY_CLIENT_ID", formato: /^[A-Za-z0-9]{16,128}$/ },
      clientSecret: { variavel: "SPOTIFY_CLIENT_SECRET", formato: /^[A-Za-z0-9]{16,128}$/ },
    },
  },
  // Financeiro (Meu Pluggy): app criado em dashboard.pluggy.ai. Client ID é
  // um UUID; o secret novo começa com "pluggy_sk_" (os antigos são UUID).
  pluggy: {
    rotulo: "Pluggy",
    campos: {
      clientId: { variavel: "PLUGGY_CLIENT_ID", formato: /^[A-Za-z0-9-]{16,64}$/ },
      clientSecret: { variavel: "PLUGGY_CLIENT_SECRET", formato: /^[A-Za-z0-9_-]{16,200}$/ },
    },
  },
};

export interface ResultadoCredenciais {
  ok: boolean;
  mensagem: string;
}

export type ValidacaoCredenciais =
  | { ok: true; integracao: string; rotulo: string; env: Record<string, string> }
  | { ok: false; mensagem: string };

/** Confere integração e campos (sem efeito). Exportada para os testes. */
export function validarCredenciais(integracao: unknown, campos: unknown): ValidacaoCredenciais {
  if (typeof integracao !== "string" || !Object.hasOwn(INTEGRACOES, integracao)) {
    return { ok: false, mensagem: "Integração desconhecida." };
  }
  const spec = INTEGRACOES[integracao];
  if (typeof campos !== "object" || campos === null || Array.isArray(campos)) {
    return { ok: false, mensagem: "Credenciais em formato inválido." };
  }
  const recebidos = campos as Record<string, unknown>;
  for (const k of Object.keys(recebidos)) {
    if (!Object.hasOwn(spec.campos, k)) return { ok: false, mensagem: `Campo não aceito: ${k}.` };
  }
  const env: Record<string, string> = {};
  for (const [campo, { variavel, formato }] of Object.entries(spec.campos)) {
    const v = typeof recebidos[campo] === "string" ? (recebidos[campo] as string).trim() : "";
    if (!formato.test(v)) {
      return { ok: false, mensagem: `${campo === "clientId" ? "Client ID" : "Client Secret"} inválido: copie exatamente o valor do painel do ${spec.rotulo}.` };
    }
    // Cinto de segurança: a variável também tem de estar na allowlist da API (GD-08).
    if (!variavelDaApi(variavel)) return { ok: false, mensagem: "Variável não permitida." };
    env[variavel] = v;
  }
  return { ok: true, integracao, rotulo: spec.rotulo, env };
}

/** Quais integrações já têm credenciais gravadas (só sim/não, nunca valores). */
export function integracoesConfiguradas(): Record<string, boolean> {
  const env = lerConfig()?.env ?? {};
  const out: Record<string, boolean> = {};
  for (const [id, spec] of Object.entries(INTEGRACOES)) {
    out[id] = Object.values(spec.campos).every(({ variavel }) => Boolean(env[variavel]));
  }
  return out;
}

/** Efeitos usados na gravação — substituíveis nos testes. */
export interface DepsCredenciais {
  estado: () => { modo: string | null; fase: string; erro: string | null };
  lerConfig: typeof lerConfig;
  salvarConfig: typeof salvarConfig;
  reiniciar: () => Promise<void>;
  /** true = o dono confirmou no diálogo nativo. */
  confirmar: (opcoes: Electron.MessageBoxOptions) => Promise<boolean>;
}

function depsReais(win: BrowserWindow | null): DepsCredenciais {
  return {
    estado: estadoBackend,
    lerConfig,
    salvarConfig,
    reiniciar: reiniciarBackend,
    confirmar: async (opcoes) => {
      const r = win ? await dialog.showMessageBox(win, opcoes) : await dialog.showMessageBox(opcoes);
      return r.response === 0;
    },
  };
}

/** Só os 4 últimos caracteres: o dono reconhece o app sem o valor aparecer inteiro. */
function mascarar(v: string): string {
  return `••••${v.slice(-4)}`;
}

/** Servidor embutido e pronto? Senão, a mensagem para o usuário. */
function impedimento(estado: ReturnType<DepsCredenciais["estado"]>): string | null {
  if (estado.modo !== "embutido") {
    return "O Oracle está usando a API de desenvolvimento: configure as credenciais no ts/api/.env.";
  }
  if (estado.fase !== "pronto") return "O servidor do Oracle ainda não está pronto. Tente de novo em instantes.";
  return null;
}

export async function salvarCredenciaisIntegracao(
  win: BrowserWindow | null,
  integracao: unknown,
  campos: unknown,
  deps: DepsCredenciais = depsReais(win),
): Promise<ResultadoCredenciais> {
  const v = validarCredenciais(integracao, campos);
  if (!v.ok) return v;
  const antes = impedimento(deps.estado());
  if (antes) return { ok: false, mensagem: antes };
  const atual = deps.lerConfig();
  if (!atual) return { ok: false, mensagem: "Configuração do servidor ausente." };

  const nomes = Object.keys(v.env);
  const substitui = nomes.some((n) => Boolean(atual.env[n]));
  const id = Object.entries(v.env).find(([n]) => n.endsWith("_CLIENT_ID"))?.[1];
  const confirmou = await deps.confirmar({
    type: "question",
    buttons: [`Salvar credenciais do ${v.rotulo}`, "Cancelar"],
    defaultId: 0,
    cancelId: 1,
    title: `Credenciais do ${v.rotulo}`,
    message: substitui
      ? `Substituir as credenciais do ${v.rotulo} já gravadas neste computador?`
      : `Gravar o Client ID e o Client Secret do ${v.rotulo} neste computador?`,
    detail:
      (id ? `Client ID: ${mascarar(id)}\n\n` : "") +
      "Ficam cifradas pelo Windows, junto da configuração do Oracle. O servidor do Oracle reinicia " +
      "em alguns segundos para usar as credenciais. O banco e os seus dados não são alterados.",
  });
  if (!confirmou) return { ok: false, mensagem: "Cancelado." };

  // O diálogo pode ter ficado aberto: confere de novo e RELÊ a configuração,
  // para não regravar uma cópia antiga por cima do que mudou nesse meio-tempo
  // (chaves, segredos da API, seed). Só as variáveis validadas entram.
  const depois = impedimento(deps.estado());
  if (depois) return { ok: false, mensagem: depois };
  const cfg = deps.lerConfig();
  if (!cfg) return { ok: false, mensagem: "Configuração do servidor ausente." };
  deps.salvarConfig({ ...cfg, env: { ...cfg.env, ...v.env } });

  await deps.reiniciar();
  const final = deps.estado();
  if (final.fase !== "pronto") {
    return { ok: false, mensagem: final.erro ?? "O servidor não voltou depois de salvar as credenciais." };
  }
  return { ok: true, mensagem: `Credenciais do ${v.rotulo} salvas. Agora conecte a sua conta.` };
}
