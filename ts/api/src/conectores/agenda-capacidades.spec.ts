import { capacidadesAgenda, ESCOPO_AGENDA, ID_GOOGLE_VALIDO, segmentoId } from './agenda-capacidades';
import { mapGoogle } from './agenda-api.service';

describe('capacidadesAgenda', () => {
  it('conexão antiga (leitura + eventos): sem agendas nem lista', () => {
    expect(capacidadesAgenda(`openid email ${ESCOPO_AGENDA.ler} ${ESCOPO_AGENDA.eventos}`)).toEqual({
      ler: true,
      eventos: true,
      criarAgendas: false,
      lista: false,
    });
  });

  it('escopos separados por vírgula e acesso total', () => {
    expect(capacidadesAgenda(Object.values(ESCOPO_AGENDA).join(','))).toEqual({
      ler: true,
      eventos: true,
      criarAgendas: true,
      lista: true,
    });
    expect(capacidadesAgenda('https://www.googleapis.com/auth/calendar').criarAgendas).toBe(true);
    expect(capacidadesAgenda(null)).toEqual({ ler: false, eventos: false, criarAgendas: false, lista: false });
  });
});

describe('mapGoogle', () => {
  const base = { id: 'e', start: { dateTime: '2026-11-25T12:00:00Z' }, end: { dateTime: '2026-11-25T13:00:00Z' } };

  it('organizador com escrita na agenda pode editar', () => {
    const e = mapGoogle({ ...base, organizer: { email: 'eu@x', self: true } }, { id: 'primary', acesso: 'owner' });
    expect(e.podeEditar).toBe(true);
    expect(e.minhaResposta).toBeUndefined();
  });

  it('convidado: não edita (salvo guestsCanModify) e expõe a própria resposta', () => {
    const ev = {
      ...base,
      organizer: { email: 'org@x' },
      attendees: [{ email: 'eu@x', self: true, responseStatus: 'needsAction' }],
    };
    const e = mapGoogle(ev, { id: 'primary', acesso: 'owner' });
    expect(e.podeEditar).toBe(false);
    expect(e.minhaResposta).toBe('needsAction');
    expect(mapGoogle({ ...ev, guestsCanModify: true }, { id: 'primary', acesso: 'owner' }).podeEditar).toBe(true);
  });

  it('agenda só leitura nunca edita', () => {
    expect(mapGoogle(base, { id: 'feriados', acesso: 'reader' }).podeEditar).toBe(false);
  });
});

describe('ids do Google em URL (GH-17)', () => {
  it('recusa "." e ".." e codifica o resto', () => {
    for (const ruim of ['', '.', '..', '...', ' .. ']) expect(() => segmentoId(ruim)).toThrow(/inválido/);
    expect(segmentoId('pt.brazilian#holiday@group.v.calendar.google.com')).toBe(
      'pt.brazilian%23holiday%40group.v.calendar.google.com',
    );
  });

  it('a validação de entrada aceita ids reais e barra pontos e barras', () => {
    expect(ID_GOOGLE_VALIDO.test('pt.brazilian#holiday@group.v.calendar.google.com')).toBe(true);
    expect(ID_GOOGLE_VALIDO.test('abc_20261124T120000Z')).toBe(true);
    for (const ruim of ['..', '.', 'a/b', 'a b', '']) expect(ID_GOOGLE_VALIDO.test(ruim)).toBe(false);
  });
});
