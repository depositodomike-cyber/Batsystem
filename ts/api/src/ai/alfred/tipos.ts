// Tipos do Alfred: o roteamento inteligente de modelos de texto.
//
// Regra da casa: o que não sabemos fica `'desconhecido'` — nunca um palpite.
// Preço local só existe com fonte (URL) e data da consulta.

import type { ModoModeloIa } from '@prisma/client';

export type Desconhecido = 'desconhecido';
export const DESCONHECIDO: Desconhecido = 'desconhecido';

/** Provedores de texto que o servidor sabe chamar. */
export type ProvedorLlm = 'anthropic' | 'openai' | 'openrouter';

export type ModoIa = ModoModeloIa;

/** Preço por milhão de tokens, sempre com a origem do número. */
export interface PrecoLocal {
  entradaPorMTok: number;
  saidaPorMTok: number;
  /**
   * Preço da entrada lida do cache do provedor. Ausente = sem preço de cache
   * documentado: a estimativa cobra esses tokens pelo preço normal de entrada.
   */
  cacheLeituraPorMTok?: number;
  /** Preço da entrada gravada no cache (Anthropic, TTL de 5 minutos). */
  cacheEscritaPorMTok?: number;
  moeda: 'USD';
  /** URL da tabela oficial ou da API de onde o preço veio. */
  fonte: string;
  /** Data (AAAA-MM-DD) em que o preço foi consultado. */
  consultadoEm: string;
}

/**
 * Nível de capacidade para o roteamento, de 1 (tarefas triviais: classificar,
 * titular) a 4 (raciocínio longo e difícil). É uma CLASSIFICAÇÃO LOCAL do
 * Oracle, usada só para decidir se um modelo serve para uma tarefa; não é um
 * número publicado pelo provedor.
 */
export type NivelCapacidade = 1 | 2 | 3 | 4;

export interface MetaModelo {
  provider: ProvedorLlm;
  model: string;
  nome: string;
  nivel: NivelCapacidade | Desconhecido;
  /** Janela de contexto em tokens. */
  contextoTokens: number | Desconhecido;
  /** Aceita chamada de ferramentas (tool use). */
  ferramentas: boolean | Desconhecido;
  /** Faz busca na web pelo próprio provedor. */
  web: boolean | Desconhecido;
  preco: PrecoLocal | Desconhecido;
  /**
   * `verificado` só quando o id termina em `:free` E todos os preços que a
   * API do OpenRouter informa são zero. Qualquer dúvida = não gratuito.
   */
  gratuito: 'verificado' | 'nao' | Desconhecido;
}

/** Um modelo pronto para ser chamado, com a chave já descriptografada. */
export interface CandidatoIa {
  /** Id da conexão BYOK; ausente no modo gerenciado (trial) e no Alfred Free. */
  id?: string;
  provider: ProvedorLlm;
  model: string;
  apiKey: string;
  managed: boolean;
  /** true só para modelos gratuitos verificados do Alfred Free. */
  gratuito?: boolean;
}

/** Saída do analisador de tarefa (determinístico, sem LLM). */
export interface AnaliseTarefa {
  fonte: string;
  /** Nível mínimo de capacidade que a tarefa pede. */
  complexidade: NivelCapacidade;
  precisaFerramentas: boolean;
  precisaWeb: boolean;
  /** Estimativa de tokens de entrada (caracteres / 4). */
  entradaEstimada: number;
  /** Estimativa de tokens de saída usada para comparar custo. */
  saidaEstimada: number;
  /** A chamada leva dado privado do usuário ou da organização. */
  sensivel: boolean;
  motivosSensivel: string[];
  /** Por que a complexidade ficou nesse nível (para o log). */
  motivosComplexidade: string[];
}

/** Um candidato avaliado: entrou na lista (com custo) ou saiu (com motivo). */
export interface CandidatoAvaliado {
  provider: ProvedorLlm;
  model: string;
  incluido: boolean;
  motivo?: string;
  custoEstimadoUsd: number | Desconhecido;
}

/** Plano de chamada: a lista final (ordem de tentativa) e o porquê. */
export interface PlanoModelo {
  modo: ModoIa;
  candidatos: CandidatoIa[];
  avaliados: CandidatoAvaliado[];
  /** Observação geral (ex.: "nenhum adequado; usando a fila"). */
  observacao?: string;
}

/** O que a resposta conta ao usuário sobre o modelo que de fato atendeu. */
export interface ModeloUsado {
  provider: ProvedorLlm;
  model: string;
  modo: ModoIa;
  gratuito: boolean;
}
