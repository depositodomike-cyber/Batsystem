import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/prisma/prisma.service';
import { getProvider, type LlmUsage, type LlmWebResult } from './providers';
import { AlfredBloqueadoException, AlfredService } from './alfred/alfred.service';
import { DecisoesModeloService, type TentativaFalha } from './alfred/decisoes.service';
import { analisarTarefa, type EntradaAnalise } from './alfred/analisador';
import { custoEstimado, metaDoModelo } from './alfred/catalogo-modelos';
import { URL_MODELOS_OPENROUTER } from './alfred/openrouter-descoberta';
import {
  DESCONHECIDO,
  type AnaliseTarefa,
  type CandidatoIa,
  type ModeloUsado,
  type PlanoModelo,
} from './alfred/tipos';
import {
  validarFerramentas,
  type DefinicaoFerramenta,
  type EscolhaFerramenta,
  type LlmToolsResult,
  type MensagemComFerramentas,
} from './tool-use';
import { AiConnectionsService } from './connections.service';
import {
  ehChaveRejeitada,
  ehFalhaDeProvedor,
  statusDoErro,
} from './falha-provedor';
import { blocoTitulosVault, REGRA_CONEXOES_VAULT } from './conexoes-vault';
import { VaultService } from '@/vault/vault.service';
import { UsoTokensService } from '@/uso/uso-tokens.service';
import { MemoriasService } from '@/memorias/memorias.service';
import { PerfilService } from '@/perfil/perfil.service';
import { execucaoAtual } from './contexto-execucao';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatInput {
  empresaId: string;
  /** Repositório ativo — escopa o vault lido para montar as conexões. */
  repositorioId: string | null;
  usuarioId: string;
  squadId: string;
  agentId?: string;
  messages: ChatTurn[];
}

/** Quem pediu a chamada e o que o analisador viu nela (para o Alfred e o log). */
interface ContextoChamada {
  empresaId: string;
  usuarioId: string;
  fonte: string;
  analise: AnaliseTarefa;
  /**
   * Execução do orquestrador a que a chamada pertence: explícita (turno do
   * executor) ou herdada do contexto da execução (revisor, agentes, web...).
   */
  execucaoId?: string;
  /** Etapa/agente que originou a chamada, herdados do contexto da execução. */
  etapa?: string;
  agente?: string;
  agentePai?: string;
  /** Início da chamada (Date.now()), para a latência. */
  inicio: number;
}

type ContextoBase = Omit<ContextoChamada, 'inicio' | 'etapa' | 'agente' | 'agentePai'>;

/** Resultado do failover: o que respondeu, quem respondeu e o caminho até lá. */
interface Atendimento<T> {
  resultado: T;
  candidato: CandidatoIa;
  plano: PlanoModelo;
  tentativas: TentativaFalha[];
}

/**
 * Teto MÍNIMO de saída enviado ao provedor. Passos internos pedem respostas
 * curtíssimas (roteador: 80 tokens; rota do Auto: 8; título: 24), mas modelos
 * que raciocinam gastam o teto antes de escrever — medido no Alfred Free: o
 * roteador recebia texto VAZIO (80 de saída, 83 de raciocínio) e todo pedido
 * caía na rota direta. A folga não encarece modelos que não raciocinam (eles
 * param sozinhos); o Alfred continua analisando a tarefa pelo teto pedido.
 */
export const PISO_SAIDA_TOKENS = 1024;
const comFolga = (maxTokens: number) => Math.max(maxTokens, PISO_SAIDA_TOKENS);

/** Enquadramento da plataforma, anexado ao prompt da persona. */
const PLATFORM_FRAMING = `Você atua dentro do Oracle, o sistema pessoal de inteligência do seu dono — uma central que reúne conhecimento, investigações, automações, monitoramento e produtividade pessoal de uma única pessoa.
Responda em português do Brasil, de forma prática, estruturada e objetiva.
Quando fizer sentido, finalize com recomendações acionáveis e próximos passos.
Não invente métricas, dados de conectores ou fatos que não tenham sido fornecidos no contexto.`;

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly connections: AiConnectionsService,
    private readonly uso: UsoTokensService,
    private readonly vault: VaultService,
    private readonly memorias: MemoriasService,
    private readonly perfil: PerfilService,
    /**
     * Opcionais: sem o Alfred (ex.: testes antigos) tudo segue a fila de
     * prioridade, exatamente como antes do roteamento existir.
     */
    @Optional() private readonly alfred?: AlfredService,
    @Optional() private readonly decisoes?: DecisoesModeloService,
  ) {}

  /**
   * Anexa as DIRETRIZES ativas do tenant ao fim do system prompt. Toda chamada
   * de IA passa por aqui (chat de squad, completar e completarWeb), então uma
   * diretriz criada na tela Diretrizes vale para qualquer coisa que a IA
   * produza — não só para o chat. Fica no fim de propósito: é a última coisa
   * que o modelo lê antes da tarefa, o que reforça a precedência das regras.
   *
   * Se a consulta ao banco falhar, a chamada segue sem as diretrizes: melhor
   * responder sem os guardrails do que derrubar a funcionalidade inteira.
   */
  private async comDiretrizes(
    empresaId: string,
    usuarioId: string,
    system: string,
  ): Promise<string> {
    // Preferências de comunicação do Perfil Pessoal (do USUÁRIO, valem em
    // qualquer organização). Vêm antes das diretrizes: as regras da
    // organização continuam sendo a última palavra.
    const preferencias = await this.perfil.blocoPreferencias(usuarioId);
    const comPerfil = preferencias ? `${system}\n\n${preferencias}` : system;
    try {
      const bloco = await this.memorias.blocoSystem(empresaId);
      return bloco ? `${comPerfil}\n\n${bloco}` : comPerfil;
    } catch (err) {
      this.logger.warn(`Falha ao carregar Diretrizes: ${String(err)}`);
      return comPerfil;
    }
  }

  /**
   * Persona de um AGENTE (o antigo "squad") no nível consolidado: uma voz só,
   * com o repertório dos conselheiros como base interna. É o mesmo texto que o
   * chat de squad sempre usou; saiu daqui para o Assistente (/ai/prompt)
   * poder usá-lo quando um agente participa da conversa. `null` = agente
   * inexistente ou inativo.
   *
   * Com `dono`, o id também pode ser de um agente PERSONALIZADO — mas só do
   * próprio usuário (empresa + usuário do JWT) e não excluído. Agente de outra
   * pessoa simplesmente não existe para quem pergunta.
   */
  async personaDoAgente(
    id: string,
    dono?: {
      empresaId: string;
      usuarioId: string;
      /** Organização ativa: libera os agentes DELA além dos pessoais. */
      organizacaoId?: string | null;
    },
  ): Promise<{ id: string; titulo: string; texto: string } | null> {
    const squad = await this.prisma.squad.findFirst({
      where: { id, active: true },
      include: {
        agents: { where: { active: true }, orderBy: { order: 'asc' } },
      },
    });
    if (!squad) {
      if (!dono) return null;
      const pessoal = await this.prisma.agenteUsuario.findFirst({
        where: {
          id,
          empresaId: dono.empresaId,
          excluidoEm: null,
          // Pessoal do próprio usuário, ou da organização ativa.
          OR: [
            { usuarioId: dono.usuarioId, organizacaoId: null },
            ...(dono.organizacaoId
              ? [{ organizacaoId: dono.organizacaoId }]
              : []),
          ],
        },
      });
      if (!pessoal) return null;

      // Versão da organização de um agente do sistema: mantém o repertório do
      // original e soma o que a organização configurou por cima.
      if (pessoal.sistemaId) {
        const original = await this.prisma.squad.findFirst({
          where: { id: pessoal.sistemaId, active: true },
          include: {
            agents: { where: { active: true }, orderBy: { order: 'asc' } },
          },
        });
        if (original) {
          const partes = [
            `Você é o agente "${pessoal.nome}", configurado pelo dono do sistema a partir de um agente pré-programado.`,
            textoDoSquad(
              pessoal.descricao || original.description,
              original.agents,
            ),
            pessoal.instrucoes &&
              `Instruções do dono do sistema para este agente (siga-as ao responder):\n${pessoal.instrucoes}`,
          ].filter(Boolean);
          return {
            id: pessoal.id,
            titulo: pessoal.nome,
            texto: partes.join('\n\n'),
          };
        }
      }

      const autor = pessoal.organizacaoId ? 'do espaço do dono' : 'do dono do sistema';
      const partes = [
        `Você é o agente "${pessoal.nome}", um especialista configurado ${
          pessoal.organizacaoId ? 'no espaço do dono' : 'pelo próprio dono do sistema'
        }.`,
        pessoal.descricao && `Especialidade: ${pessoal.descricao}`,
        pessoal.instrucoes &&
          `Instruções ${autor} para este agente (siga-as ao responder):\n${pessoal.instrucoes}`,
        'Responda a partir desta especialidade, de forma direta, e termine com os próximos passos práticos quando fizer sentido.',
      ].filter(Boolean);
      return { id: pessoal.id, titulo: pessoal.nome, texto: partes.join('\n\n') };
    }

    const texto = textoDoSquad(squad.description, squad.agents);
    return { id: squad.id, titulo: squad.title, texto };
  }

  /**
   * Parte ESTÁVEL do system do chat de squad: persona do agente (ou nível-squad)
   * + enquadramento. As conexões com o vault, que mudam a cada pergunta, entram
   * depois das diretrizes (`chatStream`) para não quebrar o prefixo em cache.
   */
  private async buildSystem(input: ChatInput): Promise<string> {
    // A resposta do squad pode ser salva como documento/nota na Memória: fecha
    // com o bloco de conexões, ligando-a às notas que já existem no vault.
    if (input.agentId) {
      const agent = await this.prisma.squadAgent.findFirst({
        where: {
          id: input.agentId,
          squadId: input.squadId,
          active: true,
          squad: { active: true },
        },
      });
      if (agent) {
        return `${agent.prompt}

---
${PLATFORM_FRAMING}`;
      }
    }

    const persona = await this.personaDoAgente(input.squadId);
    if (!persona) {
      throw new NotFoundException('Squad não encontrado.');
    }
    return `${persona.texto}

---
${PLATFORM_FRAMING}`;
  }

  /**
   * Regra do bloco "🔗 Conexões no Vault" + os títulos das notas do vault que
   * conversam com a pergunta atual (alvos possíveis dos [[wikilinks]]). Se o
   * vault não estiver acessível, a regra vale mesmo assim — o modelo cria os
   * links marcados como "(novo)".
   */
  private async buildConexoesContext(input: ChatInput): Promise<string> {
    const ultima = [...input.messages].reverse().find((m) => m.role === 'user');
    let titulos: string[] = [];
    try {
      titulos = await this.vault.titulos(
        input.empresaId,
        input.repositorioId,
        ultima?.text ?? '',
        40,
      );
    } catch {
      /* sem vault sincronizado: segue só com a regra */
    }
    return `\n${REGRA_CONEXOES_VAULT}\n${blocoTitulosVault(titulos)}`;
  }

  /**
   * Resolve os modelos de IA do tenant em ordem de prioridade:
   * 1) Conexões BYOK da empresa (a fila definida em Configurações → IA); senão
   * 2) Modo gerenciado: nossa chave Anthropic, apenas enquanto o trial está ativo.
   *
   * A ordem importa: o primeiro é o principal e os seguintes são os reservas do
   * failover — se um modelo cair, o próximo assume.
   */
  private async resolveCandidatos(empresaId: string): Promise<CandidatoIa[]> {
    const conns = await this.connections.listDecrypted(empresaId);
    if (conns.length > 0) {
      return conns.map((c) => ({ ...c, managed: false }));
    }

    const managedKey = this.config.get<string>('ANTHROPIC_API_KEY');
    if (managedKey) {
      const assinatura = await this.prisma.assinatura.findUnique({
        where: { empresaId },
      });
      const trialAtivo =
        !!assinatura &&
        assinatura.status === 'trial' &&
        assinatura.trialEndsAt.getTime() > Date.now();
      if (trialAtivo) {
        return [
          {
            provider: 'anthropic',
            model: this.config.get<string>('AI_MODEL', 'claude-opus-4-8'),
            apiKey: managedKey,
            managed: true,
          },
        ];
      }
    }

    throw new ServiceUnavailableException(
      'Nenhuma IA conectada. Conecte um provedor de IA em Conexões.',
    );
  }

  /**
   * Lista de tentativa da chamada conforme o modo do usuário (Alfred). Sem o
   * Alfred injetado, é a fila de prioridade de sempre.
   */
  private async planejar(c: ContextoChamada): Promise<PlanoModelo> {
    const fila = () => this.resolveCandidatos(c.empresaId);
    if (!this.alfred) {
      return { modo: 'fila', candidatos: await fila(), avaliados: [] };
    }
    try {
      return await this.alfred.planejar({
        empresaId: c.empresaId,
        usuarioId: c.usuarioId,
        analise: c.analise,
        execucaoId: c.execucaoId,
        fila,
      });
    } catch (err) {
      if (err instanceof AlfredBloqueadoException) {
        // Bloqueio também é decisão: fica no log, sem nenhuma chamada feita.
        this.decisoes?.registrar({
          empresaId: c.empresaId,
          usuarioId: c.usuarioId,
          execucaoId: c.execucaoId,
          fonte: c.fonte,
          modo: 'alfred_free',
          analise: c.analise,
          avaliados: [],
          tentativas: [],
          status: 'bloqueado',
          motivo: err.message,
          gratuito: true,
          ...this.atribuicao(c),
        });
      }
      throw err;
    }
  }

  /**
   * Isolamento do Alfred Free (última barreira antes do provedor): no modo
   * gratuito, só um gratuito verificado do OpenRouter pode ser chamado. Fora
   * dele, nenhum modelo do OpenRouter é chamado. Viola = lança sem chamar.
   */
  private exigirIsolamento(plano: PlanoModelo, c: CandidatoIa): void {
    const gratuito =
      c.gratuito === true && c.provider === 'openrouter' && c.model.endsWith(':free');
    if (plano.modo === 'alfred_free' ? !gratuito : c.provider === 'openrouter') {
      throw new ServiceUnavailableException(
        'Chamada bloqueada pelo isolamento do Alfred Free (modelo gratuito × pago).',
      );
    }
  }

  /**
   * Executa a chamada no primeiro modelo da lista e, se ele falhar por culpa
   * do provedor, tenta o próximo. Se todos falharem, registra a decisão e
   * traduz o último erro. No Alfred Free a lista só tem gratuitos: o
   * fallback NUNCA chega a um modelo pago.
   */
  private async comFailover<T>(
    c: ContextoChamada,
    executar: (candidato: CandidatoIa) => Promise<T>,
  ): Promise<Atendimento<T>> {
    const plano = await this.planejar(c);
    const tentativas: TentativaFalha[] = [];
    let ultimoErro: unknown;

    for (let i = 0; i < plano.candidatos.length; i++) {
      const candidato = plano.candidatos[i];
      this.exigirIsolamento(plano, candidato);
      try {
        return { resultado: await executar(candidato), candidato, plano, tentativas };
      } catch (err) {
        ultimoErro = err;
        tentativas.push(this.descreverFalha(candidato, err));
        const tentarProximo =
          ehFalhaDeProvedor(err) && i < plano.candidatos.length - 1;
        this.registrarFalha(candidato, err, tentarProximo);
        if (!tentarProximo) break;
      }
    }

    this.registrarDecisaoFalha(c, plano, tentativas, ultimoErro);
    this.traduzErroProvedor(ultimoErro, plano.modo);
  }

  private descreverFalha(candidato: CandidatoIa, err: unknown): TentativaFalha {
    return {
      provider: candidato.provider,
      model: candidato.model,
      status: statusDoErro(err),
      erro: (err instanceof Error ? err.message : String(err)).slice(0, 300),
    };
  }

  private registrarDecisaoFalha(
    c: ContextoChamada,
    plano: PlanoModelo,
    tentativas: TentativaFalha[],
    err: unknown,
  ): void {
    this.decisoes?.registrar({
      empresaId: c.empresaId,
      usuarioId: c.usuarioId,
      execucaoId: c.execucaoId,
      fonte: c.fonte,
      modo: plano.modo,
      analise: c.analise,
      avaliados: plano.avaliados,
      tentativas,
      status: 'falhou',
      motivo: err instanceof Error ? err.message : String(err ?? 'sem modelo para tentar'),
      gratuito: plano.modo === 'alfred_free',
      ...this.atribuicao(c),
    });
  }

  /**
   * Fecha uma chamada bem-sucedida: tokens (com provedor e modelo), log de
   * decisão com o custo estimado e o "modelo usado" que volta ao cliente.
   */
  private concluir<T>(
    c: ContextoChamada,
    a: Atendimento<T>,
    usage: LlmUsage | undefined,
    extra: { chamadasFerramenta?: number } = {},
  ): ModeloUsado {
    const { candidato, plano } = a;
    const gratuito = candidato.gratuito === true;
    const meta = metaDoModelo(candidato.provider, candidato.model);
    const custo = gratuito
      ? 0
      : usage
        ? custoEstimado(meta, usage.entrada, usage.saida, usage)
        : DESCONHECIDO;
    const custoUsd = custo === DESCONHECIDO ? null : custo;
    if (usage) {
      this.uso.registrar({
        empresaId: c.empresaId,
        usuarioId: c.usuarioId,
        entrada: usage.entrada,
        saida: usage.saida,
        fonte: c.fonte,
        provider: candidato.provider,
        model: candidato.model,
      });
    }
    this.decisoes?.registrar({
      empresaId: c.empresaId,
      usuarioId: c.usuarioId,
      execucaoId: c.execucaoId,
      fonte: c.fonte,
      modo: plano.modo,
      analise: c.analise,
      avaliados: plano.avaliados,
      tentativas: a.tentativas,
      provider: candidato.provider,
      model: candidato.model,
      status: 'ok',
      motivo: plano.observacao,
      tokensEntrada: usage?.entrada,
      tokensSaida: usage?.saida,
      custoEstimadoUsd: custoUsd,
      tokensCacheLeitura: usage?.cacheLeitura,
      tokensCacheEscrita: usage?.cacheEscrita,
      tokensRaciocinio: usage?.raciocinio,
      chamadasFerramenta: extra.chamadasFerramenta,
      ...this.atribuicao(c),
      precoFonte: gratuito
        ? URL_MODELOS_OPENROUTER
        : meta.preco === DESCONHECIDO
          ? DESCONHECIDO
          : `${meta.preco.fonte} (${meta.preco.consultadoEm})`,
      gratuito,
    });
    this.alfred?.contabilizar(c.execucaoId, custoUsd);
    return { provider: candidato.provider, model: candidato.model, modo: plano.modo, gratuito };
  }

  /**
   * Completa o contexto da chamada com o que vem da execução em curso
   * (AsyncLocalStorage): a chamada é atribuída à execução, etapa e agente que a
   * originaram sem que o chamador precise repassar nada.
   */
  private contexto(c: ContextoBase): ContextoChamada {
    const ex = execucaoAtual();
    return {
      ...c,
      execucaoId: c.execucaoId ?? ex?.execucaoId,
      etapa: ex?.etapa,
      agente: ex?.agente,
      agentePai: ex?.agentePai,
      inicio: Date.now(),
    };
  }

  /** Campos de atribuição e latência comuns a todo registro de decisão. */
  private atribuicao(c: ContextoChamada) {
    return {
      etapa: c.etapa,
      agente: c.agente,
      agentePai: c.agentePai,
      latenciaMs: Date.now() - c.inicio,
    };
  }

  /** Monta a análise da tarefa (determinística) a partir do que a chamada leva. */
  private analisar(e: EntradaAnalise): AnaliseTarefa {
    return analisarTarefa(e);
  }

  /**
   * Loga a falha de um modelo da fila e, quando o provedor rejeitou a chave,
   * marca a conexão como inválida para a interface sinalizar ao usuário.
   */
  private registrarFalha(
    candidato: CandidatoIa,
    err: unknown,
    tentarProximo: boolean,
  ): void {
    const status = statusDoErro(err);
    this.logger.warn(
      `Falha em ${candidato.provider}/${candidato.model}` +
        (status ? ` (HTTP ${status})` : '') +
        (tentarProximo
          ? ': tentando o próximo modelo da fila.'
          : ': sem outro modelo para assumir.'),
    );
    if (candidato.id && ehChaveRejeitada(err)) {
      void this.connections.marcarInvalida(candidato.id);
    }
  }

  /**
   * Gera a resposta do agente em streaming (chunks de texto). O failover só
   * acontece ANTES do primeiro chunk: depois que o cliente já recebeu texto,
   * não há como rebobinar a resposta, então o erro é propagado.
   */
  async *chatStream(input: ChatInput): AsyncGenerator<string> {
    const messages = input.messages.filter((m) => m.text && m.text.trim());
    if (messages.length === 0) {
      throw new BadRequestException('Envie ao menos uma mensagem.');
    }

    // Ordem pensada para o prompt caching: persona + enquadramento + diretrizes
    // (estáveis) primeiro; os títulos do vault que mudam a cada pergunta, no fim.
    const base = await this.buildSystem(input);
    const comRegras = await this.comDiretrizes(input.empresaId, input.usuarioId, base);
    const system = comRegras + (await this.buildConexoesContext(input));
    const c = this.contexto({
      empresaId: input.empresaId,
      usuarioId: input.usuarioId,
      fonte: 'chat',
      analise: this.analisar({
        fonte: 'chat',
        system,
        textos: messages.map((m) => m.text),
        maxTokens: 4096,
        diretrizesAplicadas: comRegras !== base,
        ferramentas: [],
        resultadosDeFerramentas: [],
        precisaWeb: false,
      }),
    });
    const plano = await this.planejar(c);
    const tentativas: TentativaFalha[] = [];
    let ultimoErro: unknown;

    for (let i = 0; i < plano.candidatos.length; i++) {
      const candidato = plano.candidatos[i];
      this.exigirIsolamento(plano, candidato);
      let emitiu = false;
      let usage: LlmUsage | undefined;
      try {
        const stream = getProvider(candidato.provider).streamChat({
          apiKey: candidato.apiKey,
          model: candidato.model,
          system,
          messages,
          onUsage: (u) => {
            usage = u;
          },
        });
        for await (const chunk of stream) {
          emitiu = true;
          yield chunk;
        }
        this.concluir(c, { resultado: null, candidato, plano, tentativas }, usage);
        return;
      } catch (err) {
        ultimoErro = err;
        tentativas.push(this.descreverFalha(candidato, err));
        const tentarProximo =
          !emitiu && ehFalhaDeProvedor(err) && i < plano.candidatos.length - 1;
        this.registrarFalha(candidato, err, tentarProximo);
        if (!tentarProximo) break;
      }
    }

    this.registrarDecisaoFalha(c, plano, tentativas, ultimoErro);
    this.traduzErroProvedor(ultimoErro, plano.modo);
  }

  /**
   * Traduz erros do provedor de IA (SDK Anthropic/OpenAI) em mensagens claras
   * para o usuário. Sem isto, uma chave inválida ou modelo indisponível vira um
   * 500 opaco ("Erro na busca") sem pista do que corrigir. Só é chamado depois
   * que TODOS os modelos da fila falharam.
   */
  private traduzErroProvedor(err: unknown, modo: PlanoModelo['modo'] = 'fila'): never {
    if (modo === 'alfred_free') {
      // Nada de "reconecte o provedor": o usuário precisa saber que o Alfred
      // Free esgotou os GRATUITOS e que não houve (nem haverá) chamada paga.
      throw new ServiceUnavailableException(
        'Nenhum modelo gratuito respondeu agora. O Alfred Free não usa modelos pagos; ' +
          'tente de novo em instantes ou escolha Alfred no seletor do topo.',
      );
    }
    const status = statusDoErro(err);
    if (status === 401 || status === 403) {
      throw new ServiceUnavailableException(
        'A chave de IA conectada é inválida ou sem permissão. Reconecte o provedor em Conexões.',
      );
    }
    if (status === 429) {
      throw new ServiceUnavailableException(
        'Limite de uso da IA atingido no provedor. Tente novamente em instantes.',
      );
    }
    if (status === 404) {
      throw new ServiceUnavailableException(
        'O modelo de IA configurado não está disponível. Verifique o modelo em Conexões.',
      );
    }
    const msg = err instanceof Error ? err.message : 'erro desconhecido';
    throw new ServiceUnavailableException(`Falha ao consultar a IA: ${msg}`);
  }

  /**
   * Resposta única (não-streaming) usada por relatórios longos — ex.: a Análise
   * de conteúdo. Percorre a lista de modelos (fila ou Alfred) com failover e
   * chama o provedor com um limite de tokens maior que o chat.
   */
  async completar(
    empresaId: string,
    usuarioId: string,
    system: string,
    user: string,
    maxTokens = 16000,
    fonte = 'completar',
    /**
     * `semDiretrizes` só para chamadas internas que não produzem texto para o
     * usuário (ex.: o classificador de rota do Prompt, que responde uma única
     * palavra). Em tudo que vira resposta, as diretrizes entram.
     */
    opts: { semDiretrizes?: boolean } = {},
  ): Promise<{ text: string; truncated: boolean; modelo?: ModeloUsado }> {
    const systemFinal = opts.semDiretrizes
      ? system
      : await this.comDiretrizes(empresaId, usuarioId, system);
    const c = this.contexto({
      empresaId,
      usuarioId,
      fonte,
      analise: this.analisar({
        fonte,
        system: systemFinal,
        textos: [user],
        maxTokens,
        diretrizesAplicadas: systemFinal !== system,
        ferramentas: [],
        resultadosDeFerramentas: [],
        precisaWeb: false,
      }),
    });
    const a = await this.comFailover(c, (candidato) =>
      getProvider(candidato.provider).complete({
        apiKey: candidato.apiKey,
        model: candidato.model,
        system: systemFinal,
        user,
        maxTokens: comFolga(maxTokens),
      }),
    );
    const modelo = this.concluir(c, a, a.resultado.usage);
    return { text: a.resultado.text, truncated: a.resultado.truncated, modelo };
  }

  /**
   * Resposta única com busca na web (fontes citadas) — usada pelo modo "Web" do
   * Prompt e pela ferramenta `buscar_web`. Anthropic e OpenAI pesquisam de
   * verdade; um provedor sem busca cai numa resposta comum sem fontes. No
   * Alfred Free a busca é bloqueada (a do OpenRouter é paga).
   */
  async completarWeb(
    empresaId: string,
    usuarioId: string,
    system: string,
    user: string,
    maxTokens = 4000,
  ): Promise<LlmWebResult & { modelo?: ModeloUsado }> {
    const systemFinal = await this.comDiretrizes(empresaId, usuarioId, system);
    const c = this.contexto({
      empresaId,
      usuarioId,
      fonte: 'web',
      analise: this.analisar({
        fonte: 'web',
        system: systemFinal,
        textos: [user],
        maxTokens,
        diretrizesAplicadas: systemFinal !== system,
        ferramentas: [],
        resultadosDeFerramentas: [],
        precisaWeb: true,
      }),
    });
    const a = await this.comFailover(c, (candidato) => {
      const provider = getProvider(candidato.provider);
      const params = {
        apiKey: candidato.apiKey,
        model: candidato.model,
        system: systemFinal,
        user,
        maxTokens: comFolga(maxTokens),
      };
      return provider.completeWeb
        ? provider.completeWeb(params)
        : provider.complete(params).then(
            (r): LlmWebResult => ({
              text: r.text,
              fontes: [],
              truncated: r.truncated,
              usage: r.usage,
            }),
          );
    });
    const modelo = this.concluir(c, a, a.resultado.usage);
    return { ...a.resultado, modelo };
  }

  /**
   * UM turno com ferramentas, com o mesmo failover das outras chamadas. O
   * histórico vai no formato neutro (`tool-use.ts`), então cada turno pode
   * cair num provedor diferente da lista sem quebrar a conversa. Quem roda o
   * loop (executar as chamadas e mandar os resultados no próximo turno) é o
   * chamador — e é por isso que um fallback aqui NUNCA repete uma ferramenta:
   * só o pedido ao modelo é reenviado.
   *
   * `semDiretrizes` segue a regra de `completar`: só para passos internos
   * (roteamento, planejamento); turnos que produzem texto para o usuário
   * levam as diretrizes.
   */
  async completarComFerramentas(
    empresaId: string,
    usuarioId: string,
    p: {
      system: string;
      mensagens: MensagemComFerramentas[];
      ferramentas: DefinicaoFerramenta[];
      maxTokens?: number;
      escolha?: EscolhaFerramenta;
      fonte?: string;
      semDiretrizes?: boolean;
      /** Execução do orquestrador (log de decisão e teto de custo). */
      execucaoId?: string;
    },
  ): Promise<LlmToolsResult & { modelo: string; modeloUsado?: ModeloUsado }> {
    validarFerramentas(p.ferramentas);
    if (p.mensagens.length === 0) {
      throw new BadRequestException('Envie ao menos uma mensagem.');
    }
    const systemFinal = p.semDiretrizes
      ? p.system
      : await this.comDiretrizes(empresaId, usuarioId, p.system);
    const fonte = p.fonte ?? 'ferramentas';
    const maxTokens = p.maxTokens ?? 4000;
    const c = this.contexto({
      empresaId,
      usuarioId,
      fonte,
      execucaoId: p.execucaoId,
      analise: this.analisar({
        fonte,
        system: systemFinal,
        ...textosDasMensagens(p.mensagens),
        maxTokens,
        diretrizesAplicadas: systemFinal !== p.system,
        // Com escolha "nenhuma" o modelo não chama ferramentas neste turno.
        ferramentas: p.escolha === 'nenhuma' ? [] : p.ferramentas.map((f) => f.nome),
        precisaWeb: false,
        // As definições vão no request mesmo com escolha "nenhuma": ocupam a janela.
        tokensFerramentas: Math.ceil(JSON.stringify(p.ferramentas).length / 4),
      }),
    });
    const a = await this.comFailover(c, (candidato) =>
      getProvider(candidato.provider).completeWithTools({
        apiKey: candidato.apiKey,
        model: candidato.model,
        system: systemFinal,
        mensagens: p.mensagens,
        ferramentas: p.ferramentas,
        maxTokens: comFolga(maxTokens),
        escolha: p.escolha,
      }),
    );
    const modeloUsado = this.concluir(c, a, a.resultado.usage, {
      chamadasFerramenta: a.resultado.chamadas.length,
    });
    return {
      ...a.resultado,
      modelo: `${a.candidato.provider}/${a.candidato.model}`,
      modeloUsado,
    };
  }
}

/**
 * Textos de um histórico com ferramentas (para o analisador) e os nomes das
 * ferramentas cujos RESULTADOS já estão nele (o resultado não carrega o nome:
 * vem da chamada com o mesmo id).
 */
function textosDasMensagens(mensagens: MensagemComFerramentas[]): {
  textos: string[];
  resultadosDeFerramentas: string[];
} {
  const nomePorId = new Map<string, string>();
  const textos: string[] = [];
  const resultados: string[] = [];
  for (const m of mensagens) {
    for (const b of m.blocos) {
      if (b.tipo === 'chamada') nomePorId.set(b.id, b.nome);
    }
  }
  for (const m of mensagens) {
    for (const b of m.blocos) {
      if (b.tipo === 'chamada') textos.push(JSON.stringify(b.entrada));
      else if (b.tipo === 'texto') textos.push(b.texto);
      else if (b.tipo === 'resultado') {
        textos.push(b.conteudo);
        resultados.push(nomePorId.get(b.idChamada) ?? 'desconhecida');
      }
    }
  }
  return { textos, resultadosDeFerramentas: resultados };
}

/**
 * Persona de um agente do sistema (squad): uma voz única que integra o
 * repertório dos conselheiros. Usada pelo original e pela versão que uma
 * organização editou.
 */
function textoDoSquad(
  descricao: string,
  conselheirosAtivos: {
    reference: string;
    position: string;
    contribution: string;
  }[],
): string {
  const conselheiros = conselheirosAtivos
    .map((a) => `- ${a.reference} (${a.position}): ${a.contribution}`)
    .join('\n');
  return `Você responde como a inteligência consolidada deste squad: uma única voz que já integrou internamente o conhecimento dos conselheiros abaixo. Eles são seu repertório interno — o usuário NÃO quer ouvir a opinião de cada um separadamente.
Quando utilizar este squad: ${descricao}

Repertório interno do squad (não enderece um por um):
${conselheiros}

Como responder:
- Entregue UMA resposta única, direta e resumida — sem seções por conselheiro, sem "Fulano diria...", sem listar a contribuição de cada membro.
- Sintetize os pontos em comum e resolva as divergências relevantes, em vez de enumerá-las.
- Mencione o nome de um conselheiro apenas quando uma perspectiva específica for decisiva (no máximo um ou dois, de passagem).
- Priorize a concisão: vá ao ponto e termine com os próximos passos práticos.`;
}
