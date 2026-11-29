// ----------------------------------------------------------------------
// Catálogo das funções de IA (widget migrado do Oracle/Confi).
// Fonte única de verdade compartilhada entre a tela de IA (Ia.tsx) e o bloco
// "AI Studio" da sidebar (AiStudioGroup) — assim os dois nunca ficam fora de
// sincronia.
// ----------------------------------------------------------------------

import { ElementType } from "react";
import {
  MagnifyingGlassIcon,
  PresentationChartBarIcon,
  DocumentTextIcon,
  DocumentCheckIcon,
  ClipboardDocumentIcon,
  ViewColumnsIcon,
  ScissorsIcon,
  PhotoIcon,
  VideoCameraIcon,
  MicrophoneIcon,
  SparklesIcon,
  ChartBarSquareIcon,
  TableCellsIcon,
  ArrowUpTrayIcon,
} from "@heroicons/react/24/outline";
import i18n from "@/i18n/config";
import { isFeatureTemporarilyDisabled } from "@/app/data/temporarilyDisabledFeatures";

export interface AiFunction {
  id: string;
  label: string;
  desc: string;
  Icon: ElementType;
  tint: string;
}

/**
 * Quando true, o AI Studio inteiro fica bloqueado (grade opaca + modal
 * “Em breve”), e a allowlist abaixo não tem efeito. Hoje é false: o Studio
 * está parcialmente aberto. Uploads do Repositório (áudio/transcrição) têm
 * flags próprias em `temporarilyDisabledFeatures.ts` — não remova as funções.
 */
export const AI_STUDIO_DISABLED = isFeatureTemporarilyDisabled("aiStudio");

/**
 * Allowlist de funções liberadas enquanto o AI Studio está parcialmente ativo.
 * - `null` → todas as funções da grade liberadas (quando `AI_STUDIO_DISABLED` é false)
 * - `Set([...])` → só esses ids ficam clicáveis; o restante permanece opaco
 *
 * Hoje `null`: todas as ferramentas do Lab liberadas no Oracle. Antes eram só
 * "apresentacao" e "planilha" — para restringir de novo, volte a um `Set`.
 *
 * É uma lista de PERMITIDOS, e não de bloqueados,
 * pelo mesmo motivo de `CONECTORES_HABILITADOS`: uma função nova no catálogo
 * entra desabilitada por padrão, em vez de ser liberada em silêncio.
 *
 * Para liberar outra, acrescente o id (os ids estão em `FUNCTIONS`, abaixo);
 * para devolver a grade inteira, volte a `null`.
 */
export const AI_STUDIO_ENABLED_FUNCTION_IDS: ReadonlySet<string> | null = null;

/**
 * Funções OCULTAS: somem da grade de /ia e do collapse AI Studio da sidebar, e
 * os pontos de entrada (deep link `?fn=`, ações das Notas) as tratam como
 * desabilitadas. Diferente da allowlist acima, que deixa a função visível e
 * opaca. As telas, janelas e criações salvas continuam no código — para
 * reexibir, tire o id daqui.
 */
export const AI_STUDIO_HIDDEN_FUNCTION_IDS: ReadonlySet<string> = new Set([
  "apresentacao",
  "carrossel",
  "cortes",
  "imagem",
  "video",
]);

/** Indica se uma função do AI Studio está oculta. */
export function isAiStudioFunctionHidden(id: string): boolean {
  return AI_STUDIO_HIDDEN_FUNCTION_IDS.has(id);
}

/** Indica se uma função da grade do AI Studio está temporariamente desabilitada. */
export function isAiStudioFunctionDisabled(id: string): boolean {
  if (AI_STUDIO_DISABLED) return true;
  if (isAiStudioFunctionHidden(id)) return true;
  if (AI_STUDIO_ENABLED_FUNCTION_IDS == null) return false;
  return !AI_STUDIO_ENABLED_FUNCTION_IDS.has(id);
}

/**
 * Ordena as funções com as ATIVAS no topo e, dentro de cada bloco (ativas,
 * desabilitadas), por rótulo traduzido. Usada no collapse AI Studio da sidebar e
 * na grade de /ia, para as duas listas terem a mesma ordem.
 */
export function sortAiFunctionsActiveFirst(
  fns: readonly AiFunction[],
  labelOf: (fn: AiFunction) => string,
  locale: string,
): AiFunction[] {
  return [...fns].sort((a, b) => {
    const da = isAiStudioFunctionDisabled(a.id);
    const db = isAiStudioFunctionDisabled(b.id);
    if (da !== db) return da ? 1 : -1;
    return labelOf(a).localeCompare(labelOf(b), locale, {
      sensitivity: "base",
    });
  });
}

/**
 * Funções do AI Studio que abrem uma TELA própria, e não um modal: id → caminho
 * relativo ao produto.
 *
 * São quatro os pontos de entrada de uma função (card da grade, deep link
 * `?fn=`, item da sidebar e ações de IA das Notas). Sem esta tabela cada um
 * decidiria por conta própria para onde mandar o usuário, e sairiam de sincronia
 * na primeira função que virasse tela.
 */
const AI_STUDIO_FUNCTION_SCREENS: Record<string, string> = {
  apresentacao: "ia/apresentacao",
  planilha: "ia/planilha",
  analise: "ia/analise",
  artigo: "ia/artigo",
  ata: "ia/ata",
  carrossel: "ia/carrossel",
  dashboard: "ia/dashboard",
  imagem: "ia/imagem",
  melhorar: "ia/melhorar",
};

/** Caminho da tela de uma função, ou `null` se ela ainda for um modal. */
export function aiFunctionScreenPath(
  id: string,
  productCode: string,
): string | null {
  const rota = AI_STUDIO_FUNCTION_SCREENS[id];
  return rota ? `/${productCode}/${rota}` : null;
}

// Funções nativas de inteligência (criar apresentação, editar vídeo, melhorar
// texto…). Cada uma abre um modal — ou uma tela, quando listada em
// `AI_STUDIO_FUNCTION_SCREENS`.
export const FUNCTIONS: AiFunction[] = [
  {
    id: "analise",
    label: "Análise de conteúdo",
    desc: "Analisa um arquivo ou link em 17 seções.",
    Icon: MagnifyingGlassIcon,
    tint: "text-sky-500",
  },
  {
    id: "apresentacao",
    label: "Criar apresentação",
    desc: "Roteiro editável → .pptx, slides ou book HTML.",
    Icon: PresentationChartBarIcon,
    tint: "text-orange-500",
  },
  {
    id: "planilha",
    label: "Criar planilha",
    desc: "Plano de abas e cálculos revisável → .xlsx funcional.",
    Icon: TableCellsIcon,
    tint: "text-green-500",
  },
  {
    id: "artigo",
    label: "Criar artigo",
    desc: "Artigo completo em Markdown, com refino.",
    Icon: DocumentTextIcon,
    tint: "text-blue-500",
  },
  {
    id: "ata",
    label: "Criar Ata",
    desc: "Ata executiva a partir de transcrição/arquivo.",
    Icon: ClipboardDocumentIcon,
    tint: "text-emerald-500",
  },
  {
    id: "carrossel",
    label: "Criar carrossel",
    desc: "Cards + legenda + hashtags, com prévia e refino.",
    Icon: ViewColumnsIcon,
    tint: "text-violet-500",
  },
  {
    id: "cortes",
    label: "Criar cortes",
    desc: "Editor de vídeo no navegador: recorta e exporta MP4.",
    Icon: ScissorsIcon,
    tint: "text-rose-500",
  },
  {
    id: "imagem",
    label: "Criar imagem",
    desc: "Imagem por IA (OpenAI): tamanho, qualidade, fundo…",
    Icon: PhotoIcon,
    tint: "text-amber-500",
  },
  {
    id: "video",
    label: "Criar vídeo",
    desc: "Avatar falante (HeyGen) a partir de um roteiro.",
    Icon: VideoCameraIcon,
    tint: "text-indigo-500",
  },
  {
    id: "melhorar",
    label: "Melhorar texto",
    desc: "Reescreve com mais clareza, com desfazer.",
    Icon: SparklesIcon,
    tint: "text-teal-500",
  },
  {
    id: "dashboard",
    label: "Criar Dashboard",
    desc: "Painel HTML com KPIs e gráficos a partir dos seus dados.",
    Icon: ChartBarSquareIcon,
    tint: "text-cyan-500",
  },
];

// Ações de upload — não aparecem na grade do AI Studio. A janela única
// `upload` abre no topbar; os ids documento/audio/transcricao seguem como
// deep links (`?fn=`) e rótulos de envio para grupos.
export const UPLOAD_FUNCTIONS: AiFunction[] = [
  {
    id: "upload",
    label: "Upload",
    desc: "Documento, áudio, transcrição ou Notas Autoadesivas.",
    Icon: ArrowUpTrayIcon,
    tint: "text-sky-500",
  },
  {
    id: "documento",
    label: "Upload Documento",
    desc: "Documento bruto → documento de referência.",
    Icon: DocumentTextIcon,
    tint: "text-sky-500",
  },
  {
    id: "transcricao",
    label: "Upload Transcrição",
    desc: "Transcrição colada → ata estratégica.",
    Icon: DocumentCheckIcon,
    tint: "text-emerald-500",
  },
  {
    id: "audio",
    label: "Upload Áudio",
    desc: "Áudio/vídeo → transcrição e ata.",
    Icon: MicrophoneIcon,
    tint: "text-rose-500",
  },
];

/** Funções exibidas na grade de /ia e na sidebar (sem as ocultas). */
export const VISIBLE_FUNCTIONS: AiFunction[] = FUNCTIONS.filter(
  (f) => !isAiStudioFunctionHidden(f.id),
);

/** Todas as ações do AI Studio (grade + uploads). */
export const ALL_AI_FUNCTIONS: AiFunction[] = [
  ...FUNCTIONS,
  ...UPLOAD_FUNCTIONS,
];

/** Indica se o id é uma função da grade do AI Studio (não upload). */
export function isAiStudioFunction(id: string): boolean {
  return FUNCTIONS.some((f) => f.id === id);
}

/** Indica se o id é uma ação de upload (modal único ou deep link de aba). */
export function isUploadFunction(id: string | null): boolean {
  return id !== null && UPLOAD_FUNCTIONS.some((f) => f.id === id);
}

/** Rótulo de uma ação do AI Studio pelo id (ex.: "artigo" → "Criar artigo"). */
export function aiFunctionLabel(id: string): string {
  const fallback = ALL_AI_FUNCTIONS.find((f) => f.id === id)?.label ?? id;
  return i18n.t(`ai.${id}`, { defaultValue: fallback });
}
