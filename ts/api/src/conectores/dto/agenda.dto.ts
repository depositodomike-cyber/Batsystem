import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ID_GOOGLE_VALIDO } from '../agenda-capacidades';

/** Evento novo (tela da Agenda). Datas ISO 8601; dia inteiro: AAAA-MM-DD. */
export class CriarEventoAgendaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  titulo!: string;

  @IsISO8601()
  inicio!: string;

  @IsISO8601()
  fim!: string;

  @IsOptional()
  @IsBoolean()
  diaInteiro?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  descricao?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  local?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsEmail({}, { each: true })
  participantes?: string[];

  @IsOptional()
  @IsString()
  @Matches(ID_GOOGLE_VALIDO, { message: 'Id de agenda inválido.' })
  calendarioId?: string;

  @IsOptional()
  @IsBoolean()
  comMeet?: boolean;
}

/** Edição: só os campos enviados mudam. */
export class EditarEventoAgendaDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  titulo?: string;

  @IsOptional()
  @IsISO8601()
  inicio?: string;

  @IsOptional()
  @IsISO8601()
  fim?: string;

  @IsOptional()
  @IsBoolean()
  diaInteiro?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  descricao?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  local?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsEmail({}, { each: true })
  participantes?: string[];

  @IsOptional()
  @IsBoolean()
  comMeet?: boolean;

  /** Avisa os convidados da mudança. */
  @IsOptional()
  @IsBoolean()
  avisarConvidados?: boolean;

  /** Versão que a pessoa viu: se o evento mudou, nada é aplicado. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  etag?: string;
}

export class ResponderConviteDto {
  @IsIn(['accepted', 'declined', 'tentative'])
  resposta!: 'accepted' | 'declined' | 'tentative';
}

const COR = /^#[0-9a-fA-F]{6}$/;

export class CriarAgendaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  nome!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descricao?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  fuso?: string;

  @IsOptional()
  @Matches(COR, { message: 'Cor no formato #rrggbb.' })
  cor?: string;
}

export class EditarAgendaDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  nome?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descricao?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  fuso?: string;

  @IsOptional()
  @Matches(COR, { message: 'Cor no formato #rrggbb.' })
  cor?: string;
}

export class AjustarAgendaNaListaDto {
  @IsOptional()
  @Matches(COR, { message: 'Cor no formato #rrggbb.' })
  cor?: string;

  @IsOptional()
  @IsBoolean()
  oculta?: boolean;
}
