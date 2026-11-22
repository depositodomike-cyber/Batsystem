import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';

/** Telas que podem guardar layout. Cada tela nova entra aqui explicitamente. */
export const TELAS_COM_LAYOUT = ['grafo'] as const;
export type TelaComLayout = (typeof TELAS_COM_LAYOUT)[number];

/** Teto do JSON salvo: layout é pequeno; isto só barra abuso. */
export const LIMITE_BYTES_LAYOUT = 64 * 1024;

export function ehTelaComLayout(tela: string): tela is TelaComLayout {
  return (TELAS_COM_LAYOUT as readonly string[]).includes(tela);
}

/**
 * Layout visual de uma tela, por usuário. O conteúdo de `dados` é opaco para o
 * servidor — o front valida ao ler. Nada aqui toca dados de outros módulos.
 */
@Injectable()
export class LayoutTelaService {
  constructor(private readonly prisma: PrismaService) {}

  async obter(empresaId: string, usuarioId: string, tela: string) {
    this.validarTela(tela);
    const linha = await this.prisma.layoutTela.findFirst({
      where: { empresaId, usuarioId, tela },
      select: { dados: true, atualizadoEm: true },
    });
    return {
      dados: (linha?.dados ?? null) as Record<string, unknown> | null,
      atualizadoEm: linha?.atualizadoEm ?? null,
    };
  }

  async salvar(
    empresaId: string,
    usuarioId: string,
    tela: string,
    dados: Record<string, unknown>,
  ) {
    this.validarTela(tela);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
      throw new BadRequestException('Layout inválido.');
    }
    const bytes = Buffer.byteLength(JSON.stringify(dados), 'utf8');
    if (bytes > LIMITE_BYTES_LAYOUT) {
      throw new BadRequestException('Layout grande demais.');
    }
    const json = dados as Prisma.InputJsonValue;
    const linha = await this.prisma.layoutTela.upsert({
      where: { usuarioId_tela: { usuarioId, tela } },
      create: { empresaId, usuarioId, tela, dados: json },
      update: { empresaId, dados: json },
      select: { atualizadoEm: true },
    });
    return { ok: true, atualizadoEm: linha.atualizadoEm };
  }

  private validarTela(tela: string) {
    if (!ehTelaComLayout(tela)) {
      throw new BadRequestException('Tela sem layout configurável.');
    }
  }
}
