import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AdicionarConexaoDto {
  @IsString()
  @Matches(/^[\w-]{8,64}$/, { message: 'Item ID inválido.' })
  itemId!: string;
}

export class FiltroTransacoesDto {
  @IsOptional() @IsDateString() de?: string;
  @IsOptional() @IsDateString() ate?: string;
  @IsOptional() @IsString() @MaxLength(40) contaId?: string;
  @IsOptional() @IsString() @MaxLength(40) categoriaId?: string;
  @IsOptional() @IsIn(['receita', 'despesa', 'transferencia_interna', 'pagamento_fatura']) tipo?: string;
  @IsOptional() @IsIn(['pendente', 'removida', 'todas']) status?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) valorMin?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) valorMax?: number;
  @IsOptional() @IsString() @MaxLength(100) busca?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) porPagina?: number;
}

export class AlterarCategoriaDto {
  /** null = deixar sem categoria. */
  @IsOptional() @IsString() @MaxLength(40) categoriaId?: string | null;
  @IsOptional() @IsBoolean() aplicarSemelhantes?: boolean;
}

export class CriarCategoriaDto {
  @IsString() @MinLength(2) @MaxLength(60) nome!: string;
  @IsIn(['despesa', 'receita', 'transferencia', 'investimento']) tipo!: string;
  @IsOptional() @IsString() @MaxLength(40) paiId?: string;
}

export class CriarMetaDto {
  @IsIn(['meta', 'orcamento']) tipo!: string;
  @IsString() @MinLength(2) @MaxLength(160) titulo!: string;
  @Type(() => Number) @IsNumber() @Min(0.01) @Max(1_000_000_000) valorAlvo!: number;
  @IsOptional() @IsDateString() prazo?: string | null;
  @IsOptional() @IsString() @MaxLength(40) categoriaId?: string | null;
}

export class AtualizarMetaDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) titulo?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(1_000_000_000) valorAlvo?: number;
  @IsOptional() @IsDateString() prazo?: string | null;
}

export class PreferenciasDto {
  @IsOptional() @IsIn(['observacao', 'organizacao']) nivelAutonomia?: string;
  @IsOptional() @IsBoolean() insightsAutomaticos?: boolean;
  @IsOptional() @IsBoolean() incluirNoResumoMatinal?: boolean;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100_000_000) limiteAlertaSaldo?: number;
}

export class ApagarDadosDto {
  @IsIn(['APAGAR'], { message: 'Confirme digitando APAGAR.' })
  confirmacao!: string;
}
