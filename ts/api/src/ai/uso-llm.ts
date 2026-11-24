// Leitura do consumo de tokens que cada provedor reporta, num formato único.
//
// `entrada` é sempre o TOTAL de tokens de entrada (com os de cache), para não
// mudar o significado do campo para quem já o usa (AiUsage, orçamentos). Os
// detalhes — cache lido, cache gravado, raciocínio — só aparecem quando o
// provedor os reporta: ausência quer dizer "não informado", nunca zero.
import type { LlmUsage } from './providers';

interface UsageAnthropicBruto {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** Usage da API Messages da Anthropic. `input_tokens` NÃO inclui o cache. */
export function usageAnthropic(u?: UsageAnthropicBruto | null): LlmUsage | undefined {
  if (!u) return undefined;
  const lido = u.cache_read_input_tokens ?? undefined;
  const gravado = u.cache_creation_input_tokens ?? undefined;
  return {
    entrada: (u.input_tokens || 0) + (lido || 0) + (gravado || 0),
    saida: u.output_tokens || 0,
    ...(lido != null ? { cacheLeitura: lido } : {}),
    ...(gravado != null ? { cacheEscrita: gravado } : {}),
  };
}

interface UsageOpenAiChatBruto {
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
}

/**
 * Usage da Chat Completions (OpenAI e OpenRouter). `prompt_tokens` JÁ inclui os
 * tokens em cache; o raciocínio vem dentro de `completion_tokens`.
 */
export function usageOpenAiChat(u?: UsageOpenAiChatBruto | null): LlmUsage | undefined {
  if (!u) return undefined;
  const lido = u.prompt_tokens_details?.cached_tokens ?? undefined;
  const raciocinio = u.completion_tokens_details?.reasoning_tokens ?? undefined;
  return {
    entrada: u.prompt_tokens || 0,
    saida: u.completion_tokens || 0,
    ...(lido != null ? { cacheLeitura: lido } : {}),
    ...(raciocinio != null ? { raciocinio } : {}),
  };
}

interface UsageOpenAiResponsesBruto {
  input_tokens?: number | null;
  output_tokens?: number | null;
  input_tokens_details?: { cached_tokens?: number | null } | null;
  output_tokens_details?: { reasoning_tokens?: number | null } | null;
}

/** Usage da API Responses da OpenAI (mesma semântica da Chat Completions). */
export function usageOpenAiResponses(
  u?: UsageOpenAiResponsesBruto | null,
): LlmUsage | undefined {
  if (!u) return undefined;
  const lido = u.input_tokens_details?.cached_tokens ?? undefined;
  const raciocinio = u.output_tokens_details?.reasoning_tokens ?? undefined;
  return {
    entrada: u.input_tokens || 0,
    saida: u.output_tokens || 0,
    ...(lido != null ? { cacheLeitura: lido } : {}),
    ...(raciocinio != null ? { raciocinio } : {}),
  };
}

/** Soma `b` em `a` (in place), preservando "não informado" quando os dois não têm o campo. */
export function somarUsage(a: LlmUsage, b?: LlmUsage | null): LlmUsage {
  if (!b) return a;
  a.entrada += b.entrada || 0;
  a.saida += b.saida || 0;
  for (const k of ['cacheLeitura', 'cacheEscrita', 'raciocinio'] as const) {
    if (b[k] != null) a[k] = (a[k] ?? 0) + (b[k] as number);
  }
  return a;
}
