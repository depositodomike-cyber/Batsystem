import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

/** Faixa ou playlist do Spotify a tocar (`spotify:track:…` / `spotify:playlist:…`). */
export class TocarSpotifyDto {
  @IsString()
  @Matches(/^spotify:(track|playlist|album):[A-Za-z0-9]+$/, {
    message: 'Informe uma faixa, álbum ou playlist do Spotify (spotify:track:…).',
  })
  uri!: string;

  /** Volume (0–100) já no início da música. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  volume?: number;
}

export class VolumeSpotifyDto {
  @IsInt()
  @Min(0)
  @Max(100)
  pct!: number;
}
