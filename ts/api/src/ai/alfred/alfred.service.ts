import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { CryptoService } from '../crypto';
import { AiConnectionsService, type PublicConnection } from '../connections.service';
import { metaDoModelo } from './catalogo-modelos';
import { ordenarGratuitos, ordenarPagos } from './avaliador';
import { descobertaOpenRouter, type DescobertaOpenRouter } from './openrouter-descoberta';
import type { PoliticaSensiveisFree } from '@prisma/client';
import { sensivelLiberado } from './liberacao';
import type { AnaliseTarefa, CandidatoIa, ModoIa, PlanoModelo } from './tipos';

/**
 * Por que o Alfred Free recusou:
 * - `confirmar_sensivel`: há dado sensível e a política é "perguntar" — a
 *   interface pergunta ao usuário e reenvia COM a liberação desta pergunta;
 * - `sensivel`: há dado sensível e a política é "bloquear";
 * - `web`, `sem_chave`: limitações do modo gratuito.
 */
export type CodigoBloqueio = 'confirmar_sensivel' | 'sensivel' | 'web' | 'sem_chave';

/**
 * O Alfred Free recusou a tarefa ANTES de chamar qualquer modelo. 422: o
 * pedido é válido, mas não neste modo. O corpo leva `codigo` e `motivos` para
 * a interface decidir o que oferecer; a mensagem é para o usuário.
 */
export class AlfredBloqueadoException extends UnprocessableEntityException {
  constructor(
    mensagem: string,
    readonly motivos: string[] = [],
    readonly codigo: CodigoBloqueio = 'sensivel',
  ) {
    super({ statusCode: 422, error: 'Unprocessable Entity', message: mensagem, codigo, motivos });
  }
}

/** `codigo` e `motivos` de um bloqueio do Alfred Free, para eventos SSE de erro. */
export function detalhesDoBloqueio(err: unknown): { codigo?: CodigoBloqueio; motivos?: string[] } {
  return err instanceof AlfredBloqueadoException
    ? { codigo: err.codigo, motivos: err.motivos }
    : {};
}

export interface PreferenciaModelo {
  modo: ModoIa;
  connectionId: string | null;
  /** Alfred Free com dado sensível: perguntar, bloquear ou livre. */
  freeSensiveis: PoliticaSensiveisFree;
}

export interface OpcoesModelo extends PreferenciaModelo {
  conexoes: PublicConnection[];
  /** Há uma chave OpenRouter ativa cadastrada (requisito do Alfred Free). */
  alfredFreeDisponivel: boolean;
}

const MODOS: ModoIa[] = ['fila', 'manual', 'alfred', 'alfred_free'];
const POLITICAS: PoliticaSensiveisFree[] = ['perguntar', 'bloquear', 'livre'];
const PADRAO: PreferenciaModelo = { modo: 'fila', connectionId: null, freeSensiveis: 'perguntar' };
const MAX_EXECUCOES_RASTREADAS = 500;

/**
 * Escolhe os modelos de cada chamada de texto conforme o modo do usuário:
 *  - `fila`: a fila de Configurações → IA, exatamente como antes;
 *  - `manual`: o modelo escolhido no seletor primeiro, a fila como reserva;
 *  - `alfred`: o pago cadastrado mais barato que é adequado à tarefa;
 *  - `alfred_free`: só gratuitos verificados, NUNCA um pago.
 */
@Injectable()
export class AlfredService {
  private readonly logger = new Logger(AlfredService.name);
  /** Custo estimado acumulado por execução do orquestrador (teto opcional). */
  private readonly gastoPorExecucao = new Map<string, number>();
  /** Trocável nos testes; em produção, a instância única do processo. */
  descoberta: DescobertaOpenRouter = descobertaOpenRouter;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly connections: AiConnectionsService,
    private readonly config: ConfigService,
  ) {}

  // ---------- preferência ----------

  /** Modo atual do usuário. Falha de banco = `fila` (comportamento original). */
  async preferencia(usuarioId: string): Promise<PreferenciaModelo> {
    try {
      const p = await this.prisma.preferenciaModeloIa.findUnique({ where: { usuarioId } });
      if (!p) return { ...PADRAO };
      return {
        modo: p.modo,
        connectionId: p.connectionId ?? null,
        freeSensiveis: p.freeSensiveis ?? 'perguntar',
      };
    } catch (err) {
      this.logger.warn(`Falha ao ler o modo de modelo; usando a fila: ${String(err)}`);
      return { ...PADRAO };
    }
  }

  async opcoes(empresaId: string, usuarioId: string): Promise<OpcoesModelo> {
    const [pref, conexoes, chaveFree] = await Promise.all([
      this.preferencia(usuarioId),
      this.connections.listPublic(empresaId),
      this.prisma.aiCredential.count({
        where: { empresaId, provider: 'openrouter', status: 'ativa' },
      }),
    ]);
    return { ...pref, conexoes, alfredFreeDisponivel: chaveFree > 0 };
  }

  async definir(
    empresaId: string,
    usuarioId: string,
    entrada: { modo: string; connectionId?: string | null; freeSensiveis?: string },
  ): Promise<OpcoesModelo> {
    const modo = entrada.modo as ModoIa;
    if (!MODOS.includes(modo)) throw new BadRequestException('Modo de modelo inválido.');
    const politica = entrada.freeSensiveis as PoliticaSensiveisFree | undefined;
    if (politica !== undefined && !POLITICAS.includes(politica)) {
      throw new BadRequestException('Política de dados sensíveis inválida.');
    }
    const comPolitica = politica ? { freeSensiveis: politica } : {};
    let connectionId: string | null = null;
    if (modo === 'manual') {
      const id = (entrada.connectionId || '').trim();
      const existe = id
        ? await this.prisma.aiConnection.count({ where: { id, empresaId } })
        : 0;
      if (!existe) throw new BadRequestException('Escolha um modelo cadastrado.');
      connectionId = id;
    }
    await this.prisma.preferenciaModeloIa.upsert({
      where: { usuarioId },
      create: { usuarioId, empresaId, modo, connectionId, ...comPolitica },
      update: { modo, connectionId, ...comPolitica },
    });
    return this.opcoes(empresaId, usuarioId);
  }

  // ---------- planejamento ----------

  /**
   * Monta a lista de tentativa da chamada. `fila` resolve a fila do tenant
   * (inclusive o modo gerenciado do trial) — é o mesmo resolvedor de sempre.
   */
  async planejar(p: {
    empresaId: string;
    usuarioId: string;
    analise: AnaliseTarefa;
    execucaoId?: string;
    fila: () => Promise<CandidatoIa[]>;
  }): Promise<PlanoModelo> {
    this.conferirTeto(p.execucaoId);
    const pref = await this.preferencia(p.usuarioId);

    if (pref.modo === 'alfred_free') {
      return this.planoGratuito(p.empresaId, p.analise, pref.freeSensiveis);
    }

    const fila = await p.fila();
    if (pref.modo === 'manual') {
      const i = pref.connectionId ? fila.findIndex((c) => c.id === pref.connectionId) : -1;
      if (i < 0) {
        return { modo: 'manual', candidatos: fila, avaliados: [], observacao: 'modelo escolhido não está mais na fila; usando a fila' };
      }
      return {
        modo: 'manual',
        candidatos: [fila[i], ...fila.filter((_, j) => j !== i)],
        avaliados: [],
      };
    }
    if (pref.modo === 'alfred') {
      const r = ordenarPagos(
        p.analise,
        fila.map((c, posicao) => ({ item: c, meta: metaDoModelo(c.provider, c.model), posicao })),
      );
      if (r.incluidos.length === 0) {
        return {
          modo: 'alfred',
          candidatos: fila.filter((c) => c.provider !== 'openrouter'),
          avaliados: r.avaliados,
          observacao: 'nenhum modelo cadastrado atende todos os requisitos; usando a fila',
        };
      }
      return { modo: 'alfred', candidatos: r.incluidos, avaliados: r.avaliados };
    }
    return { modo: 'fila', candidatos: fila, avaliados: [] };
  }

  private async planoGratuito(
    empresaId: string,
    analise: AnaliseTarefa,
    politica: PoliticaSensiveisFree,
  ): Promise<PlanoModelo> {
    // Dado sensível: a política do usuário decide. "livre" não checa nada;
    // "perguntar" só segue com a liberação DESTA pergunta; "bloquear" nunca.
    let observacao: string | undefined;
    if (analise.sensivel) {
      const motivos = analise.motivosSensivel.join(', ');
      if (politica === 'livre') {
        observacao = `dados sensíveis enviados (política livre): ${motivos}`;
      } else if (politica === 'perguntar' && sensivelLiberado()) {
        observacao = `dados sensíveis enviados com a liberação do usuário: ${motivos}`;
      } else if (politica === 'perguntar') {
        throw new AlfredBloqueadoException(
          `Esta pergunta leva dados sensíveis (${motivos}). Os modelos gratuitos podem registrar o conteúdo. ` +
            'Confirme para enviar mesmo assim, ou escolha Alfred ou um modelo cadastrado no seletor do topo.',
          analise.motivosSensivel,
          'confirmar_sensivel',
        );
      } else {
        throw new AlfredBloqueadoException(
          `O Alfred Free não envia dados sensíveis a modelos gratuitos (${motivos}). ` +
            'Escolha Alfred ou um modelo cadastrado no seletor do topo para esta tarefa.',
          analise.motivosSensivel,
          'sensivel',
        );
      }
    }
    // Vale em qualquer política: a busca do OpenRouter é paga, e o Alfred
    // Free nunca faz chamada paga.
    if (analise.precisaWeb) {
      throw new AlfredBloqueadoException(
        'A busca na web não está disponível no Alfred Free (a busca do OpenRouter é paga). ' +
          'Escolha Alfred ou um modelo cadastrado para pesquisar na web.',
        ['busca na web'],
        'web',
      );
    }
    const cred = await this.prisma.aiCredential.findFirst({
      where: { empresaId, provider: 'openrouter', status: 'ativa' },
      orderBy: { criadoEm: 'asc' },
    });
    if (!cred) {
      throw new AlfredBloqueadoException(
        'O Alfred Free precisa de uma chave do OpenRouter. Cadastre-a em Configurações → IA.',
        ['sem chave OpenRouter'],
        'sem_chave',
      );
    }
    let apiKey: string;
    try {
      apiKey = this.crypto.decrypt(cred.apiKeyEncrypted);
    } catch {
      throw new AlfredBloqueadoException(
        'A chave do OpenRouter não pôde ser lida. Cadastre-a de novo em Configurações → IA.',
        ['chave ilegível'],
        'sem_chave',
      );
    }
    const modelos = await this.descoberta.gratuitos(apiKey);
    const r = ordenarGratuitos(analise, modelos);
    if (r.incluidos.length === 0) {
      // Sem gratuito que sirva: erro claro. NUNCA cai para um modelo pago.
      throw new ServiceUnavailableException(
        'Nenhum modelo gratuito verificado atende esta tarefa agora. O Alfred Free não usa modelos pagos; ' +
          'tente de novo mais tarde ou escolha Alfred no seletor do topo.',
      );
    }
    return {
      modo: 'alfred_free',
      candidatos: r.incluidos.map((m) => ({
        provider: 'openrouter',
        model: m.model,
        apiKey,
        managed: false,
        gratuito: true,
      })),
      avaliados: r.avaliados,
      observacao,
    };
  }

  // ---------- orçamento ----------

  /** Teto de custo estimado por execução (USD). 0/ausente = sem teto. */
  private teto(): number {
    const v = Number(this.config.get<string>('ALFRED_TETO_USD_EXECUCAO') ?? 0);
    return Number.isFinite(v) && v > 0 ? v : 0;
  }

  private conferirTeto(execucaoId?: string): void {
    const teto = this.teto();
    if (!teto || !execucaoId) return;
    if ((this.gastoPorExecucao.get(execucaoId) ?? 0) >= teto) {
      throw new ServiceUnavailableException(
        `Orçamento de custo desta execução atingido (US$ ${teto.toFixed(2)}).`,
      );
    }
  }

  /** Soma o custo de uma chamada à execução (só quando o custo é conhecido). */
  contabilizar(execucaoId: string | undefined, custoUsd: number | null): void {
    if (!execucaoId || custoUsd == null || !this.teto()) return;
    this.gastoPorExecucao.set(execucaoId, (this.gastoPorExecucao.get(execucaoId) ?? 0) + custoUsd);
    if (this.gastoPorExecucao.size > MAX_EXECUCOES_RASTREADAS) {
      const maisAntiga = this.gastoPorExecucao.keys().next().value;
      if (maisAntiga) this.gastoPorExecucao.delete(maisAntiga);
    }
  }
}
