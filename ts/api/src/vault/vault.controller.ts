import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { extname } from 'node:path';
import { extrairTexto } from '@/ai/analise/extrair-texto';
import { VaultService, type VaultNotaRef } from './vault.service';
import {
  VaultCategoriasService,
  type CategoriasDoVault,
  type ResultadoClassificacao,
} from './categorias.service';
import {
  FinalizeVaultDto,
  RemoverNotasVaultDto,
  SyncVaultBatchDto,
} from './dto/sync-vault.dto';
import { PASTA_PERFIL } from '@/perfil/perfil.service';
import { JwtAuthGuard } from '@/auth/jwt-auth.guard';
import { CurrentUser } from '@/common/current-user.decorator';
import { RepositorioAtual } from '@/common/repositorio-atual.decorator';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';

/**
 * Vault de notas .md do tenant (a "Memória" literal do usuário — os arquivos
 * da pasta que gera o grafo). O cliente lê os .md no navegador e sincroniza
 * aqui em lotes; o /ai/prompt recupera as notas relevantes por busca textual.
 *
 * Tudo é escopado ao REPOSITÓRIO ativo (header X-Repositorio-Id), não só ao
 * tenant: cada repositório aponta para uma pasta própria, e sem esse recorte
 * a sincronização de um apagaria o índice dos outros.
 */
/** Formatos binários que o servidor extrai para as pastas conectadas. */
const EXTENSOES_EXTRAIVEIS = new Set(['.pdf', '.docx']);
const TAMANHO_MAXIMO_EXTRACAO = 20 * 1024 * 1024;
/** Teto do texto devolvido: cabe no limite de 200k caracteres por nota do /sync/batch. */
export const TEXTO_MAXIMO_EXTRACAO = 190_000;

@Controller('ai/vault')
@UseGuards(JwtAuthGuard)
export class VaultController {
  constructor(
    private readonly vault: VaultService,
    private readonly categorias: VaultCategoriasService,
  ) {}

  /** GET /ai/vault → status da sincronização (total de notas). */
  @Get()
  async status(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
  ): Promise<{ total: number }> {
    return { total: await this.vault.count(user.empresaId, repositorioId) };
  }

  /**
   * GET /ai/vault/notas?q=&limit= → títulos das notas para o autocomplete de
   * "[[" (conectar conteúdo à Memória). Sem `q`, devolve as mais recentes.
   */
  @Get('notas')
  async notas(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ): Promise<{ notas: VaultNotaRef[] }> {
    const k = Math.min(Math.max(Number(limit) || 200, 1), 500);
    return {
      notas: await this.vault.buscarNotas(
        user.empresaId,
        repositorioId,
        q ?? '',
        k,
      ),
    };
  }

  /**
   * POST /ai/vault/extrair (multipart `arquivo`) → { texto }.
   *
   * Extrai o texto de um PDF ou DOCX de uma pasta conectada do computador,
   * para o Repositório mostrar e indexar o arquivo como nota (somente
   * leitura). Não grava nada: o navegador guarda o resultado em cache e o
   * envia junto com as outras notas pelo /sync/batch. Texto puro (.txt,
   * .csv…) o navegador lê sozinho e não passa por aqui.
   */
  @Post('extrair')
  // Varrer uma pasta grande pede muitos arquivos de uma vez; o navegador
  // guarda o resultado e tenta de novo os que passarem do limite.
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @UseInterceptors(
    FileInterceptor('arquivo', { limits: { fileSize: TAMANHO_MAXIMO_EXTRACAO } }),
  )
  async extrair(
    @UploadedFile() arquivo: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<{ texto: string; truncado: boolean }> {
    if (!arquivo || arquivo.size === 0) throw new BadRequestException('Envie um arquivo.');
    const ext = extname(arquivo.originalname || '').toLowerCase();
    if (!EXTENSOES_EXTRAIVEIS.has(ext)) {
      throw new BadRequestException('Só PDF e DOCX passam pela extração.');
    }
    let texto: string;
    try {
      texto = await extrairTexto(arquivo.buffer, arquivo.originalname);
    } catch {
      throw new BadRequestException('Não foi possível ler o texto deste arquivo.');
    }
    const truncado = texto.length > TEXTO_MAXIMO_EXTRACAO;
    return { texto: truncado ? texto.slice(0, TEXTO_MAXIMO_EXTRACAO) : texto, truncado };
  }

  /** POST /ai/vault/sync/batch → upsert de um lote (pula inalteradas). */
  @Post('sync/batch')
  async syncBatch(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
    @Body() body: SyncVaultBatchDto,
  ): Promise<{ gravadas: number; inalteradas: number }> {
    return this.vault.syncBatch(user.empresaId, repositorioId, body.notas);
  }

  /**
   * GET /ai/vault/categorias → vocabulário confirmado + mapa path→categorias.
   * É o que o grafo consome para montar os nós de categoria.
   */
  @Get('categorias')
  async categoriasDoVault(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
  ): Promise<CategoriasDoVault> {
    return this.categorias.listar(user.empresaId, repositorioId);
  }

  /**
   * POST /ai/vault/classificar → classifica a próxima FATIA de notas pendentes.
   *
   * Fatiado de propósito: a classificação faz parte do Sincronizar, mas uma
   * chamada de IA por nota num único request levaria minutos e encostaria no
   * teto da função. O cliente chama em laço até `pendentes` zerar (ou até vir
   * `erro`, que sinaliza IA indisponível e encerra o laço sem quebrar o sync).
   */
  @Post('classificar')
  async classificar(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
  ): Promise<ResultadoClassificacao> {
    return this.categorias.classificar(
      user.empresaId,
      repositorioId,
      user.id,
    );
  }

  /** POST /ai/vault/sync/finalize → poda notas removidas da pasta. */
  @Post('sync/finalize')
  async finalize(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
    @Body() body: FinalizeVaultDto,
  ): Promise<{ total: number; removidas: number }> {
    return this.vault.finalize(user.empresaId, repositorioId, body.paths);
  }

  /**
   * POST /ai/vault/remover → tira notas do índice da IA. Restrito aos
   * arquivos gerados pelo Perfil Pessoal (Personal/Profile/), usado quando o
   * usuário exclui o perfil: nenhuma outra nota pode ser apagada por aqui.
   */
  @Post('remover')
  async remover(
    @CurrentUser() user: AuthenticatedUser,
    @RepositorioAtual() repositorioId: string | null,
    @Body() body: RemoverNotasVaultDto,
  ): Promise<{ removidas: number }> {
    return this.vault.removerPorPaths(
      user.empresaId,
      repositorioId,
      body.paths,
      `${PASTA_PERFIL}/`,
    );
  }
}
