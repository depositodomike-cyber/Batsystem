import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CryptoService } from '@/ai/crypto';
import {
  Connector,
  ConnectorCategory,
  connectorCategories,
  connectors,
  getConnector,
} from './catalog';
import { camposDoConector, exigeCredenciais } from './credenciais-spec';
import { OauthProviderService } from './oauth-provider.service';
import { CONECTOR_IMAP, configDeCampos, ImapMailService } from './imap-mail.service';
import {
  chaveConexao,
  contaRefDe,
  ehMulticonta,
  ehPessoal,
  titularDe,
  visiveisPara,
} from './titular';

/** Linha de empresa_conectores, só com o que o resumo precisa. */
interface Vinculo {
  id: string;
  connectorId: string;
  contaRef: string;
  criadoEm: Date;
  teamName: string | null;
  accessTokenEncrypted: string | null;
  credenciaisEncrypted: string | null;
  credenciaisAtualizadoEm: Date | null;
}

/** Uma conta conectada (Gmail e IMAP podem ter várias). */
export interface ContaConectada {
  /** Identificador da conta no conector (e-mail em minúsculas; "" se única). */
  contaRef: string;
  /** Rótulo exibido (e-mail/usuário autorizado). */
  conta: string | null;
  connectedAt: Date;
  hasCredentials: boolean;
  credenciais: CredenciaisResumo | null;
}

/** Resultado de ressincronizar uma conta. */
export interface ResultadoSincronizacao {
  conta: string | null;
  ok: boolean;
  erro?: string;
}

/**
 * Teto por campo. Nenhuma credencial de provedor chega perto disso — o maior
 * caso real são tokens permanentes da Meta, na casa das centenas de caracteres —
 * então o limite existe para barrar payload absurdo, não para apertar o usuário.
 */
const MAX_TAMANHO_CAMPO = 4096;

/** Credenciais de formulário: só os NOMES dos campos preenchidos. */
export interface CredenciaisResumo {
  campos: string[];
  atualizadoEm: Date | null;
}

/** Conector do catálogo + estado de conexão do tenant. */
export interface ConnectorWithStatus extends Connector {
  connected: boolean;
  connectedAt: Date | null;
  /** Conta/workspace autorizada via OAuth (ex.: nome do time Slack). */
  workspace: string | null;
  /** True quando há credenciais OAuth reais (não só o toggle de estado). */
  hasCredentials: boolean;
  /**
   * Credenciais informadas por formulário, quando houver — apenas os nomes dos
   * campos, nunca os valores. `null` em conector que não usa formulário ou que
   * ainda não recebeu credenciais.
   */
  credenciais: CredenciaisResumo | null;
  /**
   * Todas as contas conectadas, da mais antiga para a mais nova. Nos
   * conectores de conta única tem no máximo um item; `workspace` e
   * `credenciais` acima espelham a primeira.
   */
  contas: ContaConectada[];
}

/**
 * Estado dos conectores por empresa. O catálogo é estático (catalog.ts);
 * aqui só gerenciamos quais conectores cada tenant ativou. Usado tanto
 * pelo REST do app quanto pelas ferramentas do servidor MCP.
 */
@Injectable()
export class ConectoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly oauth: OauthProviderService,
    private readonly imap: ImapMailService,
  ) {}

  categories(): ConnectorCategory[] {
    return connectorCategories;
  }

  /**
   * Catálogo completo com o estado visto por `usuarioId`: conexões da
   * organização e as pessoais DELE (nunca as de outro membro). Sem usuário
   * (MCP), só as da organização. Opcionalmente filtrado.
   */
  async list(
    empresaId: string,
    usuarioId: string | null,
    filtro?: { categoria?: string; apenasConectados?: boolean },
  ): Promise<ConnectorWithStatus[]> {
    const vinculos: Vinculo[] = await this.prisma.empresaConector.findMany({
      where: visiveisPara(empresaId, usuarioId),
      orderBy: { criadoEm: 'asc' },
    });
    const byConnector = new Map<string, Vinculo[]>();
    for (const v of vinculos) {
      byConnector.set(v.connectorId, [...(byConnector.get(v.connectorId) ?? []), v]);
    }

    let lista = connectors.map((c) => this.comEstado(c, byConnector.get(c.id) ?? []));
    if (filtro?.categoria) {
      lista = lista.filter((c) => c.category === filtro.categoria);
    }
    if (filtro?.apenasConectados) {
      lista = lista.filter((c) => c.connected);
    }
    return lista.sort((a, b) => a.rank - b.rank);
  }

  async get(
    empresaId: string,
    usuarioId: string | null,
    connectorId: string,
  ): Promise<ConnectorWithStatus> {
    const conector = this.requireFromCatalog(connectorId);
    // Pessoal sem usuário (MCP): não há o que mostrar — aparece desconectado.
    const vinculos: Vinculo[] =
      ehPessoal(connectorId) && !usuarioId
        ? []
        : await this.prisma.empresaConector.findMany({
            where: { empresaId, connectorId, titular: titularDe(connectorId, usuarioId) },
            orderBy: { criadoEm: 'asc' },
          });
    return this.comEstado(conector, vinculos);
  }

  /** Conector do catálogo + o estado das contas conectadas. */
  private comEstado(conector: Connector, vinculos: Vinculo[]): ConnectorWithStatus {
    const contas: ContaConectada[] = vinculos.map((v) => ({
      contaRef: v.contaRef,
      conta: v.teamName ?? (v.contaRef || null),
      connectedAt: v.criadoEm,
      hasCredentials: Boolean(v.accessTokenEncrypted || v.credenciaisEncrypted),
      credenciais: this.resumoCredenciais(v),
    }));
    const primeiro = vinculos[0];
    return {
      ...conector,
      connected: vinculos.length > 0,
      connectedAt: primeiro?.criadoEm ?? null,
      workspace: primeiro?.teamName ?? null,
      hasCredentials: vinculos.some((v) => Boolean(v.accessTokenEncrypted)),
      credenciais: this.resumoCredenciais(primeiro),
      contas,
    };
  }

  /**
   * Ativa o conector (idempotente): pessoal, para `usuarioId`; da
   * organização, para a empresa. Quem pode fazer o quê é conferido antes,
   * no controller e no MCP.
   */
  async connect(
    empresaId: string,
    usuarioId: string | null,
    connectorId: string,
    origem: 'app' | 'mcp',
  ): Promise<ConnectorWithStatus> {
    this.requireFromCatalog(connectorId);
    // Telegram só conecta pelo código de vínculo enviado ao bot.
    if (connectorId === 'telegram') {
      throw new BadRequestException(
        'O Telegram conecta pelo código de vínculo: gere-o em Configurações → Conectores → Telegram.',
      );
    }
    if (connectorId === CONECTOR_IMAP) {
      throw new BadRequestException(
        'A caixa IMAP conecta pelo formulário: informe servidor, usuário e senha em Conectores → IMAP / Proton Mail.',
      );
    }
    const titular = titularDe(connectorId, usuarioId);
    await this.prisma.empresaConector.upsert({
      where: chaveConexao(empresaId, connectorId, usuarioId),
      create: { empresaId, connectorId, origem, titular, usuarioId: titular || null },
      update: {},
    });
    return this.get(empresaId, usuarioId, connectorId);
  }

  /**
   * Desativa o conector (idempotente). Pessoal: só a conexão de `usuarioId`.
   * `conta`: nos multiconta, desconecta só aquela conta; sem ela, todas.
   */
  async disconnect(
    empresaId: string,
    usuarioId: string | null,
    connectorId: string,
    conta?: string | null,
  ): Promise<ConnectorWithStatus> {
    this.requireFromCatalog(connectorId);
    const titular = titularDe(connectorId, usuarioId);
    const umaConta = Boolean(conta) && ehMulticonta(connectorId);
    const alvo = {
      empresaId,
      connectorId,
      titular,
      ...(umaConta ? { contaRef: contaRefDe(connectorId, conta) } : {}),
    };
    // Google: Gmail, Calendar e Drive da MESMA conta Google dividem a mesma
    // concessão; revogar derruba as três. Só revoga quando nenhum outro
    // conector Google dela continua conectado com aquela conta — senão
    // apenas esquece o vínculo local. A concessão é da PESSOA: só conta os
    // conectores Google dela.
    if (OauthProviderService.ehGoogle(connectorId)) {
      const saindo = await this.prisma.empresaConector.findMany({ where: alvo });
      const idsSaindo = saindo.map((v) => v.id);
      for (const v of saindo) {
        if (!v.accessTokenEncrypted && !v.refreshTokenEncrypted) continue;
        const outros = await this.prisma.empresaConector.count({
          where: {
            empresaId,
            titular,
            id: { notIn: idsSaindo },
            connectorId: { in: OauthProviderService.idsGoogle() },
            accessTokenEncrypted: { not: null },
            // Mesma conta Google (o e-mail autorizado). Sem rótulo, por
            // segurança, qualquer outro conector Google segura a revogação.
            ...(v.teamName ? { teamName: v.teamName } : {}),
          },
        });
        if (outros === 0) {
          await this.oauth.revogarGoogle(empresaId, usuarioId, connectorId, v.contaRef);
        }
      }
    }
    // Telegram: revoga o vínculo (o bot deixa de aceitar a conta). A fila já
    // recebida continua chegando às Notas — nada é descartado.
    if (connectorId === 'telegram' && usuarioId) {
      await this.prisma.telegramVinculo.updateMany({
        where: { usuarioId, revogadoEm: null },
        data: { revogadoEm: new Date() },
      });
      await this.prisma.telegramCodigoVinculo.deleteMany({ where: { usuarioId, usadoEm: null } });
    }
    await this.prisma.empresaConector.deleteMany({ where: alvo });
    return this.get(empresaId, usuarioId, connectorId);
  }

  /**
   * Ressincronizar: OAuth renova o token à força e relê a conta; IMAP faz
   * login de novo. Atualiza o rótulo (`teamName`) e devolve o resultado por
   * conta, além do estado atualizado do conector.
   */
  async sincronizar(
    empresaId: string,
    usuarioId: string,
    connectorId: string,
    conta?: string | null,
  ): Promise<ConnectorWithStatus & { sincronizacao: ResultadoSincronizacao[] }> {
    this.requireFromCatalog(connectorId);
    let sincronizacao: ResultadoSincronizacao[] = [];
    if (connectorId === CONECTOR_IMAP) {
      sincronizacao = await this.imap.sincronizar(empresaId, usuarioId, conta);
    } else if (OauthProviderService.ehOauth(connectorId)) {
      sincronizacao = await this.oauth.sincronizar(empresaId, usuarioId, connectorId, conta);
    }
    const estado = await this.get(empresaId, usuarioId, connectorId);
    if (conta && sincronizacao.length === 0 && ehMulticonta(connectorId)) {
      throw new NotFoundException('Conta não encontrada neste conector.');
    }
    return { ...estado, sincronizacao };
  }

  /**
   * Grava as credenciais de formulário e ativa o conector.
   *
   * Substitui o conjunto inteiro (não faz merge): o formulário sempre envia
   * todos os campos, e merge silencioso deixaria valor antigo de um campo que o
   * usuário apagou de propósito.
   */
  async salvarCredenciais(
    empresaId: string,
    /** Dono, nos conectores pessoais (IMAP); ignorado nos da organização. */
    usuarioId: string | null,
    connectorId: string,
    campos: Record<string, string>,
    /** Conta sendo editada, nos multiconta; ausente = conta nova. */
    conta?: string | null,
  ): Promise<ConnectorWithStatus> {
    this.requireFromCatalog(connectorId);

    if (!exigeCredenciais(connectorId)) {
      throw new BadRequestException(
        `O conector "${connectorId}" não se conecta por credenciais.`,
      );
    }

    const spec = camposDoConector(connectorId);
    const permitidos = new Set(spec.map((c) => c.id));

    // Campo fora da spec é erro, e não algo a ignorar: quase sempre significa
    // front e backend divergindo, e aceitar em silêncio guardaria credencial no
    // lugar errado. Mesma postura do `forbidNonWhitelisted` do ValidationPipe.
    const desconhecidos = Object.keys(campos).filter((k) => !permitidos.has(k));
    if (desconhecidos.length > 0) {
      throw new BadRequestException(
        `Campos não reconhecidos para "${connectorId}": ${desconhecidos.join(', ')}.`,
      );
    }

    // Valor precisa ser string: o DTO garante só que `campos` é objeto, então
    // um número ou objeto aninhado chegaria até aqui e viraria "[object Object]"
    // depois do JSON.stringify.
    const naoTexto = Object.entries(campos)
      .filter(([, v]) => typeof v !== 'string')
      .map(([k]) => k);
    if (naoTexto.length > 0) {
      throw new BadRequestException(
        `Valores devem ser texto: ${naoTexto.join(', ')}.`,
      );
    }

    const longos = Object.entries(campos)
      .filter(([, v]) => (v as string).length > MAX_TAMANHO_CAMPO)
      .map(([k]) => k);
    if (longos.length > 0) {
      throw new BadRequestException(
        `Valores acima de ${MAX_TAMANHO_CAMPO} caracteres: ${longos.join(', ')}.`,
      );
    }

    // Só o que veio preenchido é guardado — campo opcional em branco não vira
    // string vazia no JSON.
    const limpos: Record<string, string> = {};
    for (const [id, valor] of Object.entries(campos)) {
      const v = valor.trim();
      if (v !== '') limpos[id] = v;
    }

    const faltando = spec
      .filter((c) => c.obrigatorio && !limpos[c.id])
      .map((c) => c.id);
    if (faltando.length > 0) {
      throw new BadRequestException(
        `Campos obrigatórios ausentes: ${faltando.join(', ')}.`,
      );
    }

    // IMAP: valida a configuração e faz login antes de gravar — senha errada
    // ou Bridge fechado aparece já no formulário, não depois na caixa.
    let teamName: string | null = null;
    if (connectorId === CONECTOR_IMAP) {
      const cfg = configDeCampos(limpos);
      await this.imap.testar(cfg);
      teamName = cfg.usuario;
    }

    // Pessoal (IMAP): da pessoa, uma linha por conta (contaRef = usuário).
    // Da organização (Teams, Zapier...): titular "" e conta única.
    const titular = titularDe(connectorId, usuarioId);
    const contaRef = contaRefDe(connectorId, teamName);
    const credenciaisEncrypted = this.crypto.encrypt(JSON.stringify(limpos));
    const agora = new Date();
    await this.prisma.empresaConector.upsert({
      where: chaveConexao(empresaId, connectorId, usuarioId, contaRef),
      create: {
        empresaId,
        connectorId,
        origem: 'app',
        titular,
        contaRef,
        usuarioId: titular || null,
        credenciaisEncrypted,
        credenciaisAtualizadoEm: agora,
        ...(teamName ? { teamName } : {}),
      },
      update: {
        credenciaisEncrypted,
        credenciaisAtualizadoEm: agora,
        ...(teamName ? { teamName } : {}),
      },
    });
    // Editou a conta e trocou o usuário: a linha antiga vira a nova.
    const anterior = contaRefDe(connectorId, conta);
    if (ehMulticonta(connectorId) && conta && anterior !== contaRef) {
      await this.prisma.empresaConector.deleteMany({
        where: { empresaId, connectorId, titular, contaRef: anterior },
      });
    }
    return this.get(empresaId, usuarioId, connectorId);
  }

  /**
   * Nomes dos campos preenchidos, decifrando o JSON guardado.
   *
   * Nunca devolve valor. Se a decifragem falhar (ENCRYPTION_KEY trocada), trata
   * como ausente em vez de derrubar a listagem inteira dos conectores.
   */
  private resumoCredenciais(
    vinculo?: {
      credenciaisEncrypted: string | null;
      credenciaisAtualizadoEm: Date | null;
    } | null,
  ): CredenciaisResumo | null {
    if (!vinculo?.credenciaisEncrypted) return null;
    try {
      const dados = JSON.parse(
        this.crypto.decrypt(vinculo.credenciaisEncrypted),
      ) as Record<string, unknown>;
      return {
        campos: Object.keys(dados),
        atualizadoEm: vinculo.credenciaisAtualizadoEm,
      };
    } catch {
      return null;
    }
  }

  private requireFromCatalog(connectorId: string): Connector {
    const conector = getConnector(connectorId);
    if (!conector) {
      throw new NotFoundException(
        `Conector "${connectorId}" não existe no catálogo.`,
      );
    }
    return conector;
  }
}
