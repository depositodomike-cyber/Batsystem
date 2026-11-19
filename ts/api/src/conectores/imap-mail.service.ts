import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ImapFlow, type ImapFlowOptions } from 'imapflow';
import { simpleParser, type AddressObject } from 'mailparser';
import { createTransport } from 'nodemailer';
import type { ConnectionOptions } from 'tls';
import { PrismaService } from '@/prisma/prisma.service';
import { CryptoService } from '@/ai/crypto';
import { htmlParaTexto, parseRemetente, type EmailItem, type PaginaEmails } from './email-formato';
import { chaveConexao, contaRefDe, titularDe } from './titular';

export const CONECTOR_IMAP = 'imap';

/** Tempo máximo para conectar/autenticar — o Bridge fora do ar não pode travar a tela. */
const TIMEOUT_MS = 15_000;

/** Configuração de uma conta IMAP/SMTP, já validada. */
export interface ConfigImap {
  host: string;
  portaImap: number;
  /** Ausente = só leitura (envio indisponível). */
  portaSmtp: number | null;
  /** `tls` = TLS direto (993/465); `starttls` = sobe para TLS depois de conectar. */
  seguranca: 'starttls' | 'tls';
  usuario: string;
  senha: string;
  /** Aceita certificado autoassinado — só vale para host loopback. */
  certificadoLocal: boolean;
}

/** Uma mensagem a enviar pelo SMTP da conta. */
export interface MensagemSaida {
  para: string | string[];
  cc?: string | string[];
  cco?: string | string[];
  assunto: string;
  /** Corpo em texto puro. */
  texto: string;
  /** Corpo HTML opcional (o texto vai junto como alternativa). */
  html?: string;
  /** Message-ID ao qual esta mensagem responde. */
  emRespostaA?: string;
}

/** Resultado de ressincronizar uma conta. */
export interface ResultadoSincronizacao {
  conta: string | null;
  ok: boolean;
  erro?: string;
}

/** Presets do formulário. Proton Mail Bridge escuta só na máquina local. */
export const PRESET_PROTON_BRIDGE = {
  host: '127.0.0.1',
  portaImap: 1143,
  portaSmtp: 1025,
  seguranca: 'starttls' as const,
};

/** 127.0.0.0/8, ::1 e localhost — onde o Proton Mail Bridge escuta. */
export function ehLoopback(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') return true;
  return /^127(\.\d{1,3}){3}$/.test(h);
}

function porta(valor: string | undefined, campo: string): number | null {
  if (valor === undefined || valor.trim() === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new BadRequestException(`${campo} inválida: use um número entre 1 e 65535.`);
  }
  return n;
}

/**
 * Campos do formulário (credenciais-spec `imap`) → configuração validada.
 * Recusa "confiar em certificado local" fora de loopback: aceitar
 * certificado autoassinado de um servidor remoto abriria a senha a um
 * intermediário.
 */
export function configDeCampos(campos: Record<string, string | undefined>): ConfigImap {
  const host = (campos.host ?? '').trim();
  const usuario = (campos.usuario ?? '').trim();
  const senha = campos.senha ?? '';
  if (!host) throw new BadRequestException('Informe o servidor IMAP.');
  if (!usuario || !senha) throw new BadRequestException('Informe o usuário e a senha da conta.');
  const portaImap = porta(campos.portaImap, 'Porta IMAP');
  if (!portaImap) throw new BadRequestException('Informe a porta IMAP.');
  const seguranca = (campos.seguranca ?? 'starttls').trim().toLowerCase();
  if (seguranca !== 'starttls' && seguranca !== 'tls') {
    throw new BadRequestException('Segurança deve ser STARTTLS ou TLS.');
  }
  const certificadoLocal = (campos.certificadoLocal ?? '').trim().toLowerCase() === 'sim';
  if (certificadoLocal && !ehLoopback(host)) {
    throw new BadRequestException(
      'Só é possível confiar em certificado local quando o servidor é esta máquina (127.0.0.1 ou localhost).',
    );
  }
  return {
    host,
    portaImap,
    portaSmtp: porta(campos.portaSmtp, 'Porta SMTP'),
    seguranca,
    usuario,
    senha,
    certificadoLocal,
  };
}

/** TLS: valida o certificado sempre, exceto o autoassinado do Bridge local. */
function opcoesTls(cfg: ConfigImap): ConnectionOptions {
  if (cfg.certificadoLocal && ehLoopback(cfg.host)) return { rejectUnauthorized: false };
  return { servername: cfg.host };
}

/** Erro do imapflow/nodemailer → mensagem para a tela (sem vazar a senha). */
function mensagemDeErro(err: unknown, cfg: ConfigImap): string {
  const e = err as { code?: string; authenticationFailed?: boolean; responseText?: string; message?: string };
  if (e?.authenticationFailed || e?.code === 'EAUTH') {
    return 'Usuário ou senha recusados pelo servidor. No Proton Mail Bridge, use a senha que o Bridge mostra (não a senha da conta Proton).';
  }
  if (e?.code === 'ECONNREFUSED') {
    return ehLoopback(cfg.host)
      ? `Nada respondeu em ${cfg.host}:${cfg.portaImap}. O Proton Mail Bridge está aberto nesta máquina?`
      : `O servidor ${cfg.host}:${cfg.portaImap} recusou a conexão.`;
  }
  if (e?.code === 'ETIMEDOUT' || e?.code === 'CONNECT_TIMEOUT' || e?.code === 'GREETING_TIMEOUT') {
    return `O servidor ${cfg.host} não respondeu a tempo.`;
  }
  if (e?.code === 'ENOTFOUND') return `Servidor ${cfg.host} não encontrado.`;
  if (/self[- ]signed|certificate/i.test(e?.message ?? '')) {
    return ehLoopback(cfg.host)
      ? 'O certificado do servidor local não é confiável. Marque "Confiar no certificado local" (Proton Mail Bridge).'
      : 'O certificado TLS do servidor não é válido.';
  }
  return e?.responseText || e?.message || 'Falha ao falar com o servidor de e-mail.';
}

function enderecos(a: AddressObject | AddressObject[] | undefined): string {
  if (!a) return '';
  const lista = Array.isArray(a) ? a : [a];
  return lista
    .flatMap((x) => x.value)
    .map((v) => v.address ?? '')
    .filter(Boolean)
    .join(', ');
}

/**
 * Caixa IMAP/SMTP genérica — serve ao Proton Mail Bridge (que expõe a conta
 * Proton como IMAP/SMTP em 127.0.0.1) e a qualquer provedor com IMAP.
 *
 * Cada conta é uma linha PESSOAL em empresa_conectores (`connectorId` =
 * "imap", `contaRef` = usuário da conta) com as credenciais cifradas em
 * `credenciaisEncrypted`. A conexão é aberta por requisição e fechada ao
 * fim — nada de conexão IMAP ociosa presa à API.
 *
 * `enviar` fica pronto para a ferramenta de chat `enviar_email`.
 */
@Injectable()
export class ImapMailService {
  private readonly logger = new Logger(ImapMailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  /** Login de teste (IMAP, e SMTP se houver porta); erro vira 400 legível. */
  async testar(cfg: ConfigImap): Promise<void> {
    await this.comCliente(cfg, async () => undefined);
    if (cfg.portaSmtp) {
      const transporte = this.transporte(cfg);
      try {
        await transporte.verify();
      } catch (err) {
        throw new BadRequestException(`SMTP: ${mensagemDeErro(err, { ...cfg, portaImap: cfg.portaSmtp })}`);
      } finally {
        transporte.close();
      }
    }
  }

  /**
   * Uma página da INBOX, da mais recente para a mais antiga. O cursor é o
   * menor UID já entregue: a próxima página traz os UIDs abaixo dele.
   */
  async listar(
    empresaId: string,
    usuarioId: string,
    conta: string | null,
    opcoes: { limite: number; cursor: string | null },
  ): Promise<PaginaEmails> {
    const cfg = await this.configDaConta(empresaId, usuarioId, conta);
    let teto: number | null = null;
    if (opcoes.cursor) {
      teto = Number(opcoes.cursor);
      if (!Number.isInteger(teto) || teto < 1) {
        throw new BadRequestException('Página inválida da caixa IMAP.');
      }
      if (teto === 1) return { emails: [], proximaPagina: null };
    }

    return this.comCliente(cfg, async (client) => {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      try {
        const encontrados = await client.search(
          teto ? { uid: `1:${teto - 1}` } : { all: true },
          { uid: true },
        );
        const uids = (Array.isArray(encontrados) ? encontrados : [])
          .filter((u) => !teto || u < teto)
          .sort((a, b) => a - b);
        if (uids.length === 0) return { emails: [], proximaPagina: null };

        const pagina = uids.slice(-opcoes.limite);
        const brutos = await client.fetchAll(
          pagina.join(','),
          { uid: true, flags: true, internalDate: true, source: true },
          { uid: true },
        );
        const emails: EmailItem[] = [];
        for (const m of brutos) {
          if (!m.source) continue;
          try {
            emails.push(await this.mapear(m.uid, m.source, m.flags, m.internalDate));
          } catch (err) {
            // Uma mensagem malformada não derruba a caixa inteira.
            this.logger.warn(`IMAP: falha ao ler a mensagem ${m.uid}: ${String(err)}`);
          }
        }
        emails.sort((a, b) => b.data.localeCompare(a.data));
        const menor = pagina[0];
        const haMais = uids.length > pagina.length;
        return { emails, proximaPagina: haMais ? String(menor) : null };
      } finally {
        lock.release();
      }
    });
  }

  /** Envia pelo SMTP da conta. Pronto para a ferramenta `enviar_email`. */
  async enviar(
    empresaId: string,
    usuarioId: string,
    conta: string | null,
    msg: MensagemSaida,
  ): Promise<{ messageId: string }> {
    const cfg = await this.configDaConta(empresaId, usuarioId, conta);
    if (!cfg.portaSmtp) {
      throw new BadRequestException(
        'Esta conta não tem porta SMTP configurada. Edite a conta em Conectores e informe a porta SMTP.',
      );
    }
    const para = Array.isArray(msg.para) ? msg.para.join(', ') : msg.para;
    if (!para.trim()) throw new BadRequestException('Informe o destinatário.');
    const transporte = this.transporte(cfg);
    try {
      const info = await transporte.sendMail({
        from: cfg.usuario,
        to: msg.para,
        cc: msg.cc,
        bcc: msg.cco,
        subject: msg.assunto,
        text: msg.texto,
        ...(msg.html ? { html: msg.html } : {}),
        ...(msg.emRespostaA ? { inReplyTo: msg.emRespostaA, references: msg.emRespostaA } : {}),
      });
      return { messageId: String(info.messageId ?? '') };
    } catch (err) {
      throw new BadRequestException(`SMTP: ${mensagemDeErro(err, { ...cfg, portaImap: cfg.portaSmtp })}`);
    } finally {
      transporte.close();
    }
  }

  /**
   * Ressincronizar: faz login de novo em cada conta (ou só na pedida) e
   * atualiza o rótulo. Uma conta com problema não impede as outras.
   */
  async sincronizar(
    empresaId: string,
    usuarioId: string,
    conta?: string | null,
  ): Promise<ResultadoSincronizacao[]> {
    const vinculos = await this.prisma.empresaConector.findMany({
      where: {
        empresaId,
        connectorId: CONECTOR_IMAP,
        titular: titularDe(CONECTOR_IMAP, usuarioId),
        ...(conta ? { contaRef: contaRefDe(CONECTOR_IMAP, conta) } : {}),
      },
      orderBy: { criadoEm: 'asc' },
    });
    const resultados: ResultadoSincronizacao[] = [];
    for (const v of vinculos) {
      try {
        const cfg = this.decifrar(v.credenciaisEncrypted);
        await this.comCliente(cfg, async () => undefined);
        await this.prisma.empresaConector.update({
          where: { id: v.id },
          data: { teamName: cfg.usuario },
        });
        resultados.push({ conta: cfg.usuario, ok: true });
      } catch (err) {
        resultados.push({
          conta: v.teamName ?? (v.contaRef || null),
          ok: false,
          erro: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return resultados;
  }

  // ---------- infra ----------

  /** Credenciais da conta pedida (ou da primeira) DESTE usuário. */
  private async configDaConta(
    empresaId: string,
    usuarioId: string,
    conta: string | null,
  ): Promise<ConfigImap> {
    const vinculo = conta
      ? await this.prisma.empresaConector.findUnique({
          where: chaveConexao(empresaId, CONECTOR_IMAP, usuarioId, conta),
        })
      : await this.prisma.empresaConector.findFirst({
          where: {
            empresaId,
            connectorId: CONECTOR_IMAP,
            titular: titularDe(CONECTOR_IMAP, usuarioId),
            credenciaisEncrypted: { not: null },
          },
          orderBy: { criadoEm: 'asc' },
        });
    if (!vinculo?.credenciaisEncrypted) {
      // "ainda não foi autorizado" é o que o front reconhece (ehNaoConectado).
      throw new BadRequestException(
        'O IMAP ainda não foi autorizado na sua conta. Abra Conectores → IMAP / Proton Mail e adicione a conta.',
      );
    }
    return this.decifrar(vinculo.credenciaisEncrypted);
  }

  private decifrar(cifrado: string | null): ConfigImap {
    if (!cifrado) throw new BadRequestException('Conta IMAP sem credenciais. Adicione a conta de novo.');
    let campos: Record<string, string>;
    try {
      campos = JSON.parse(this.crypto.decrypt(cifrado)) as Record<string, string>;
    } catch {
      throw new BadRequestException('Não foi possível ler as credenciais da conta IMAP. Adicione a conta de novo.');
    }
    return configDeCampos(campos);
  }

  /** Abre a conexão, roda `fn` e sempre fecha. Erros de conexão viram 400 legível. */
  private async comCliente<T>(cfg: ConfigImap, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = this.cliente(cfg);
    // Erros assíncronos do socket viram evento; sem ouvinte derrubariam o processo.
    client.on('error', (err: unknown) => this.logger.warn(`IMAP ${cfg.host}: ${String(err)}`));
    try {
      await client.connect();
    } catch (err) {
      throw new BadRequestException(`IMAP: ${mensagemDeErro(err, cfg)}`);
    }
    try {
      return await fn(client);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  private cliente(cfg: ConfigImap): ImapFlow {
    const opcoes: ImapFlowOptions = {
      host: cfg.host,
      port: cfg.portaImap,
      secure: cfg.seguranca === 'tls',
      // STARTTLS obrigatório: a senha nunca trafega em claro, nem se alguém
      // no caminho esconder a capacidade STARTTLS.
      ...(cfg.seguranca === 'starttls' ? { doSTARTTLS: true } : {}),
      auth: { user: cfg.usuario, pass: cfg.senha },
      tls: opcoesTls(cfg),
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
    };
    return new ImapFlow(opcoes);
  }

  private transporte(cfg: ConfigImap) {
    return createTransport({
      host: cfg.host,
      port: cfg.portaSmtp ?? 587,
      secure: cfg.seguranca === 'tls',
      requireTLS: cfg.seguranca === 'starttls',
      auth: { user: cfg.usuario, pass: cfg.senha },
      tls: opcoesTls(cfg),
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
    });
  }

  private async mapear(
    uid: number,
    source: Buffer,
    flags: Set<string> | undefined,
    internalDate: Date | string | undefined,
  ): Promise<EmailItem> {
    const m = await simpleParser(source);
    const deTexto = m.from?.text ?? '';
    const primeiro = m.from?.value?.[0];
    const { nome, email } = primeiro?.address
      ? { nome: primeiro.name || primeiro.address, email: primeiro.address }
      : parseRemetente(deTexto);
    const corpo = (m.text?.trim() || (typeof m.html === 'string' ? htmlParaTexto(m.html) : '')).trim();
    const data = m.date ?? (internalDate ? new Date(internalDate) : new Date());
    const anexos = (m.attachments ?? [])
      .filter((a) => a.contentDisposition !== 'inline' || a.filename)
      .map((a) => ({ nome: a.filename ?? 'anexo', tamanho: a.size ?? 0 }));
    return {
      id: String(uid),
      remetenteNome: nome || email || '(sem remetente)',
      remetenteEmail: email,
      para: enderecos(m.to),
      assunto: m.subject || '(sem assunto)',
      data: data.toISOString(),
      corpo,
      ...(anexos.length ? { anexos } : {}),
      marcadores: [],
      naoLido: flags ? !flags.has('\\Seen') : false,
    };
  }
}
