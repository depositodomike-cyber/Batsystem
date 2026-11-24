import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { jsonEstavel } from '../diagnostico';
import type { Fonte } from '@/ai/prompt.service';

// Cache de RESULTADOS de ferramentas de leitura. Não é Memory nem Repository:
// é um reaproveitamento temporário, só em memória do processo, nunca gravado.
//
// Dois escopos:
// - mesma execução: uma chamada idêntica (mesma ferramenta e entrada) devolve
//   o que já foi obtido nesta execução — o modelo não paga a mesma busca duas
//   vezes;
// - entre execuções: só ferramentas que declaram `cache.ttlMs`, dentro do
//   prazo, e o resultado vai marcado com a hora em que foi obtido, para nunca
//   parecer dado atual.
//
// Isolamento: a chave leva empresa, usuário, organização e repositório (o
// mesmo escopo em que a ferramenta rodou). Erros nunca entram. Qualquer
// escrita bem-sucedida do usuário limpa o que ele tem no escopo entre
// execuções (pode ter mudado a origem).

/** Prazo do escopo "mesma execução" (uma execução não dura mais que isso). */
const TTL_EXECUCAO_MS = 60 * 60 * 1000;
/** Teto de entradas: o mais antigo sai primeiro. */
const MAX_ENTRADAS = 500;

export interface EscopoCache {
  empresaId: string;
  usuarioId: string;
  organizacaoId: string | null;
  repositorioId: string | null;
}

export interface ResultadoGuardado {
  conteudo: string;
  fontes: Fonte[];
  obtidoEm: number;
  /** Etapa em que foi obtido (escopo da execução). */
  etapa?: string;
}

interface Entrada extends ResultadoGuardado {
  expiraEm: number;
  usuario: string;
}

@Injectable()
export class CacheResultadosService {
  private readonly entradas = new Map<string, Entrada>();
  /** Relógio injetável (testes). */
  agora: () => number = () => Date.now();

  private usuario(e: EscopoCache): string {
    return `${e.empresaId}:${e.usuarioId}`;
  }

  private chave(e: EscopoCache, ferramenta: string, entrada: unknown, execucaoId?: string): string {
    const hash = createHash('sha256').update(jsonEstavel(entrada ?? {})).digest('hex').slice(0, 32);
    const escopo = `${this.usuario(e)}:${e.organizacaoId ?? '-'}:${e.repositorioId ?? '-'}`;
    return `${execucaoId ? `x:${execucaoId}` : 'g'}:${escopo}:${ferramenta}:${hash}`;
  }

  private ler(chave: string): ResultadoGuardado | undefined {
    const e = this.entradas.get(chave);
    if (!e) return undefined;
    if (e.expiraEm <= this.agora()) {
      this.entradas.delete(chave);
      return undefined;
    }
    return { conteudo: e.conteudo, fontes: e.fontes, obtidoEm: e.obtidoEm, etapa: e.etapa };
  }

  private gravar(chave: string, usuario: string, r: ResultadoGuardado, ttlMs: number): void {
    this.entradas.delete(chave);
    this.entradas.set(chave, { ...r, usuario, expiraEm: this.agora() + ttlMs });
    while (this.entradas.size > MAX_ENTRADAS) {
      const maisAntiga = this.entradas.keys().next().value as string;
      this.entradas.delete(maisAntiga);
    }
  }

  /** Resultado reaproveitável: primeiro o desta execução, depois o do prazo da ferramenta. */
  obter(
    e: EscopoCache,
    ferramenta: string,
    entrada: unknown,
    p: { execucaoId: string; ttlMs?: number },
  ): (ResultadoGuardado & { escopo: 'execucao' | 'prazo' }) | undefined {
    const daExecucao = this.ler(this.chave(e, ferramenta, entrada, p.execucaoId));
    if (daExecucao) return { ...daExecucao, escopo: 'execucao' };
    if (!p.ttlMs) return undefined;
    const doPrazo = this.ler(this.chave(e, ferramenta, entrada));
    return doPrazo ? { ...doPrazo, escopo: 'prazo' } : undefined;
  }

  /** Guarda um resultado bem-sucedido (escopo da execução e, se declarado, do prazo). */
  guardar(
    e: EscopoCache,
    ferramenta: string,
    entrada: unknown,
    r: ResultadoGuardado,
    p: { execucaoId: string; ttlMs?: number },
  ): void {
    const u = this.usuario(e);
    this.gravar(this.chave(e, ferramenta, entrada, p.execucaoId), u, r, TTL_EXECUCAO_MS);
    if (p.ttlMs) this.gravar(this.chave(e, ferramenta, entrada), u, r, p.ttlMs);
  }

  /** Limpa o escopo entre execuções do usuário (após uma escrita: a origem pode ter mudado). */
  invalidarUsuario(e: Pick<EscopoCache, 'empresaId' | 'usuarioId'>): number {
    const u = `${e.empresaId}:${e.usuarioId}`;
    let n = 0;
    for (const [k, v] of this.entradas) {
      if (v.usuario === u && k.startsWith('g:')) {
        this.entradas.delete(k);
        n++;
      }
    }
    return n;
  }
}

/** "há N min" — relativo, para não depender do fuso de quem lê. */
export function haQuantoTempo(obtidoEm: number, agora = Date.now()): string {
  const s = Math.max(0, Math.round((agora - obtidoEm) / 1000));
  if (s < 60) return 'há menos de 1 min';
  const min = Math.round(s / 60);
  return min < 60 ? `há ${min} min` : `há ${Math.round(min / 60)} h`;
}
