import { BadRequestException } from '@nestjs/common';

// O que a conexão do Google Agenda permite fazer, a partir dos escopos que a
// pessoa REALMENTE concedeu (gravados em EmpresaConector.scopes). A tela só
// mostra as ações liberadas aqui, e cada escrita confere de novo no servidor.
//
// Conexões feitas antes dos escopos novos continuam valendo com o que têm:
// basta reconectar para ganhar o resto.

export const ESCOPO_AGENDA = {
  /** Ver todas as agendas e eventos. */
  ler: 'https://www.googleapis.com/auth/calendar.readonly',
  /** Criar, editar, excluir e responder eventos. */
  eventos: 'https://www.googleapis.com/auth/calendar.events',
  /** Criar agendas novas e gerenciar SÓ as que o Oracle criou. */
  criarAgendas: 'https://www.googleapis.com/auth/calendar.app.created',
  /** Cor e visibilidade das agendas na lista da pessoa. */
  lista: 'https://www.googleapis.com/auth/calendar.calendarlist',
} as const;

export type CapacidadeAgenda = keyof typeof ESCOPO_AGENDA;
export type CapacidadesAgenda = Record<CapacidadeAgenda, boolean>;

/**
 * Escopos gravados (separados por espaço — formato do Google — ou vírgula)
 * → capacidades. `calendar` (acesso total) implica todas.
 */
export function capacidadesAgenda(scopes: string | null | undefined): CapacidadesAgenda {
  const concedidos = new Set((scopes ?? '').split(/[\s,]+/).filter(Boolean));
  const total = concedidos.has('https://www.googleapis.com/auth/calendar');
  const tem = (c: CapacidadeAgenda) => total || concedidos.has(ESCOPO_AGENDA[c]);
  // `calendar.events` também dá leitura de eventos.
  return {
    ler: tem('ler') || tem('eventos'),
    eventos: tem('eventos'),
    criarAgendas: tem('criarAgendas'),
    lista: tem('lista'),
  };
}

/**
 * Id do Google (agenda ou evento) como segmento de URL. `encodeURIComponent`
 * não codifica pontos e o fetch resolve "." e ".." — com eventoId ".." a
 * chamada cairia na AGENDA inteira (GH-17). Recusa ids só de pontos e vazios.
 */
export function segmentoId(id: string): string {
  const v = (id ?? '').trim();
  if (!v || /^\.+$/.test(v) || v.length > 1024) {
    throw new BadRequestException('Id de agenda ou evento inválido.');
  }
  return encodeURIComponent(v);
}

/** Mesma regra, para validar entradas (zod/DTO) sem lançar. */
export const ID_GOOGLE_VALIDO = /^(?!\.+$)[^/\\\s]{1,1024}$/;
