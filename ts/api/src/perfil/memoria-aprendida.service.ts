import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AiService } from '@/ai/ai.service';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { PrismaService } from '@/prisma/prisma.service';
import { extrairJson } from '@/orquestrador/json-modelo';
import { PerfilService } from './perfil.service';
import type { AprendidoItem } from './perfil.tipos';
import {
  FATO_MAX_CHARS,
  MAX_PENDENTES,
  SYSTEM_EXTRATOR,
  chaveFato,
  filtrarFatos,
  guardaSozinho,
  montarPedidoExtracao,
  valeAprender,
  type TipoFato,
} from './memoria-aprendida';

export interface SugestaoFato {
  id: string;
  tipo: TipoFato;
  texto: string;
  conversaId: string | null;
  /** Texto do item do perfil que este substitui, se aceito. */
  substitui: string | null;
  criadoEm: Date;
}

/** Janela do "acabou de aprender", para o aviso do chat. */
const RECENTE_MS = 5 * 60_000;

type Linha = {
  id: string;
  tipo: string;
  texto: string;
  conversaId: string | null;
  substitui: string | null;
  criadoEm: Date;
};

function paraSugestao(r: Linha): SugestaoFato {
  return {
    id: r.id,
    tipo: r.tipo === 'preferencia' ? 'preferencia' : 'fato',
    texto: r.texto,
    conversaId: r.conversaId,
    substitui: r.substitui,
    criadoEm: r.criadoEm,
  };
}

/**
 * Memória que aprende: depois de cada turno, guarda sozinho no Perfil Pessoal
 * o que o usuário disse com clareza (o chat avisa e oferece "Desfazer") e só
 * pede confirmação na dúvida — item deduzido ou que contradiz um guardado.
 */
@Injectable()
export class MemoriaAprendidaService {
  private readonly logger = new Logger(MemoriaAprendidaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly perfil: PerfilService,
  ) {}

  /**
   * Em segundo plano, depois de gravar o turno: nunca atrasa nem derruba a
   * resposta ao usuário.
   */
  aprenderDoTurno(
    user: AuthenticatedUser,
    conversaId: string | null | undefined,
    pergunta: string,
    resposta: string,
  ): void {
    if (!valeAprender(pergunta)) return;
    void this.extrair(user, conversaId ?? null, pergunta, resposta).catch((err) => {
      this.logger.warn(`Falha ao aprender com a conversa: ${String(err)}`);
    });
  }

  /**
   * Público para teste; em produção, use `aprenderDoTurno`.
   * Devolve quantos foram guardados sozinhos e quantos esperam confirmação.
   */
  async extrair(
    user: AuthenticatedUser,
    conversaId: string | null,
    pergunta: string,
    resposta: string,
  ): Promise<{ guardados: number; pendentes: number }> {
    const nada = { guardados: 0, pendentes: 0 };
    const pendentes = await this.prisma.fatoSugerido.count({
      where: { usuarioId: user.id, empresaId: user.empresaId, status: 'pendente' },
    });
    if (pendentes >= MAX_PENDENTES) return nada;

    const { conhecidos, noPerfil } = await this.conhecidos(user);
    const r = await this.ai.completar(
      user.empresaId,
      user.id,
      SYSTEM_EXTRATOR,
      montarPedidoExtracao(pergunta, resposta, conhecidos),
      300,
      'memoria-aprender',
      { semDiretrizes: true },
    );
    const fatos = filtrarFatos(extrairJson(r.text), conhecidos, noPerfil);
    if (!fatos.length) return nada;

    const base = { empresaId: user.empresaId, usuarioId: user.id, conversaId };
    const automaticos: { id: string; tipo: TipoFato; texto: string }[] = [];
    let aConfirmar = 0;
    for (const f of fatos) {
      const sozinho = guardaSozinho(f);
      const row = await this.prisma.fatoSugerido.create({
        data: {
          ...base,
          tipo: f.tipo,
          texto: f.texto,
          substitui: f.substitui ?? null,
          status: sozinho ? 'aceito' : 'pendente',
          automatico: sozinho,
        },
      });
      if (sozinho) automaticos.push({ id: row.id, tipo: f.tipo, texto: f.texto });
      else aConfirmar += 1;
    }
    if (!automaticos.length) return { guardados: 0, pendentes: aConfirmar };

    try {
      const { dados } = await this.perfil.obter(user.empresaId, user.id);
      const novos: AprendidoItem[] = automaticos.map((a) => ({ id: `fato-${a.id}`, tipo: a.tipo, texto: a.texto }));
      // Mais novo primeiro: o teto da categoria corta os mais antigos.
      await this.perfil.salvarCategoria(user.empresaId, user.id, 'aprendido', {
        itens: [...novos, ...(dados.aprendido?.itens ?? [])],
      });
      return { guardados: automaticos.length, pendentes: aConfirmar };
    } catch (err) {
      // Não conseguiu gravar no perfil: em vez de perder, vira pergunta.
      this.logger.warn(`Falha ao guardar o aprendido no perfil, vira sugestão: ${String(err)}`);
      await this.prisma.fatoSugerido.updateMany({
        where: { id: { in: automaticos.map((a) => a.id) } },
        data: { status: 'pendente', automatico: false },
      });
      return { guardados: 0, pendentes: aConfirmar + automaticos.length };
    }
  }

  /** O que já se sabe: aprendido no perfil + sugestões recentes (qualquer status). */
  private async conhecidos(user: AuthenticatedUser): Promise<{ conhecidos: string[]; noPerfil: string[] }> {
    const [{ dados }, recentes] = await Promise.all([
      this.perfil.obter(user.empresaId, user.id),
      this.prisma.fatoSugerido.findMany({
        where: { usuarioId: user.id, empresaId: user.empresaId },
        orderBy: { criadoEm: 'desc' },
        take: 60,
        select: { texto: true },
      }),
    ]);
    const noPerfil = (dados.aprendido?.itens ?? []).map((x) => x.texto);
    return { conhecidos: [...new Set([...noPerfil, ...recentes.map((x) => x.texto)])], noPerfil };
  }

  async listarPendentes(user: AuthenticatedUser): Promise<SugestaoFato[]> {
    const rows = await this.prisma.fatoSugerido.findMany({
      where: { usuarioId: user.id, empresaId: user.empresaId, status: 'pendente' },
      orderBy: { criadoEm: 'desc' },
      take: MAX_PENDENTES,
    });
    return rows.map(paraSugestao);
  }

  /**
   * Para o aviso do chat: o que foi guardado sozinho nos últimos minutos
   * (com "Desfazer") e o que espera confirmação.
   */
  async recente(user: AuthenticatedUser): Promise<{ guardados: SugestaoFato[]; pendentes: SugestaoFato[] }> {
    const [guardados, pendentes] = await Promise.all([
      this.prisma.fatoSugerido.findMany({
        where: {
          usuarioId: user.id,
          empresaId: user.empresaId,
          status: 'aceito',
          automatico: true,
          criadoEm: { gte: new Date(Date.now() - RECENTE_MS) },
        },
        orderBy: { criadoEm: 'desc' },
        take: 10,
      }),
      this.listarPendentes(user),
    ]);
    return { guardados: guardados.map(paraSugestao), pendentes };
  }

  /**
   * Aceita (com texto e tipo opcionalmente editados) e grava no perfil. Se a
   * sugestão contradiz um item guardado, o novo SUBSTITUI o antigo.
   */
  async aceitar(
    user: AuthenticatedUser,
    id: string,
    edicao: { texto?: string; tipo?: TipoFato } = {},
  ) {
    const s = await this.buscar(user, id, 'pendente');
    const texto = (edicao.texto ?? s.texto).replace(/\s+/g, ' ').trim().slice(0, FATO_MAX_CHARS);
    const tipo: TipoFato = edicao.tipo ?? (s.tipo === 'preferencia' ? 'preferencia' : 'fato');
    if (!texto) return this.descartar(user, id);

    const { dados } = await this.perfil.obter(user.empresaId, user.id);
    const item: AprendidoItem = { id: `fato-${s.id}`, tipo, texto };
    const antigo = s.substitui ? chaveFato(s.substitui) : null;
    const resto = (dados.aprendido?.itens ?? []).filter(
      (x) => x.id !== item.id && (!antigo || chaveFato(x.texto) !== antigo),
    );
    // Mais novo primeiro: o teto da categoria corta os mais antigos.
    const salvo = await this.perfil.salvarCategoria(user.empresaId, user.id, 'aprendido', {
      itens: [item, ...resto],
    });
    await this.prisma.fatoSugerido.update({
      where: { id: s.id },
      data: { status: 'aceito', texto, tipo },
    });
    return salvo;
  }

  async descartar(user: AuthenticatedUser, id: string) {
    const s = await this.buscar(user, id, 'pendente');
    await this.prisma.fatoSugerido.update({ where: { id: s.id }, data: { status: 'descartado' } });
    return { ok: true };
  }

  /**
   * Desfaz um item já guardado (sozinho ou aceito): tira do perfil, devolve o
   * que ele tinha substituído e marca como descartado — não volta a sugerir.
   */
  async desfazer(user: AuthenticatedUser, id: string) {
    const s = await this.buscar(user, id, 'aceito');
    const { dados } = await this.perfil.obter(user.empresaId, user.id);
    const itens = (dados.aprendido?.itens ?? []).filter((x) => x.id !== `fato-${s.id}`);
    if (s.substitui && !itens.some((x) => chaveFato(x.texto) === chaveFato(s.substitui!))) {
      itens.unshift({ id: `fato-restaurado-${s.id}`, tipo: s.tipo, texto: s.substitui });
    }
    const salvo = await this.perfil.salvarCategoria(user.empresaId, user.id, 'aprendido', { itens });
    await this.prisma.fatoSugerido.update({ where: { id: s.id }, data: { status: 'descartado' } });
    return salvo;
  }

  private async buscar(user: AuthenticatedUser, id: string, status: 'pendente' | 'aceito') {
    const s = await this.prisma.fatoSugerido.findFirst({
      where: { id, usuarioId: user.id, empresaId: user.empresaId, status },
    });
    if (!s) throw new NotFoundException('Sugestão não encontrada.');
    return s;
  }
}
