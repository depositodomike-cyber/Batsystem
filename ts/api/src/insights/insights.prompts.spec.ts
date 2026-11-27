import {
  buildInsightsSystem,
  DURACAO_EVENTO_MAX,
  MAX_TAREFA_TITULO,
  parseInsights,
} from './insights.prompts';

function raw(insights: unknown[]): string {
  return JSON.stringify({ insights });
}

const base = { titulo: 'Prazo apertado', descricao: 'O contrato vence logo.' };

describe('insights.prompts — tarefaSugerida', () => {
  it('pede o campo opcional no prompt de sistema', () => {
    const s = buildInsightsSystem();
    expect(s).toContain('"tarefaSugerida"');
    expect(s).toContain('OMITA quando o insight for só para refletir');
  });

  it('aceita { titulo } e limpa aspas e pontuação final', () => {
    const [i] = parseInsights(
      raw([{ ...base, tarefaSugerida: { titulo: '  "Renegociar   prazo com a Acme."  ' } }]),
    );
    expect(i.tarefaSugerida).toEqual({ titulo: 'Renegociar prazo com a Acme' });
  });

  it('aceita string solta como título', () => {
    const [i] = parseInsights(raw([{ ...base, tarefaSugerida: 'Ligar para o João' }]));
    expect(i.tarefaSugerida).toEqual({ titulo: 'Ligar para o João' });
  });

  it('trunca em MAX_TAREFA_TITULO', () => {
    const [i] = parseInsights(
      raw([{ ...base, tarefaSugerida: { titulo: 'Revisar '.repeat(40) } }]),
    );
    expect(i.tarefaSugerida!.titulo.length).toBeLessThanOrEqual(MAX_TAREFA_TITULO);
    expect(i.tarefaSugerida!.titulo.endsWith('…')).toBe(true);
  });

  it('omite quando ausente, vazio ou de tipo inválido', () => {
    const itens = parseInsights(
      raw([
        { ...base },
        { ...base, tarefaSugerida: { titulo: '   ' } },
        { ...base, tarefaSugerida: { titulo: 42 } },
        { ...base, tarefaSugerida: null },
        { ...base, tarefaSugerida: ['x'] },
      ]),
    );
    expect(itens).toHaveLength(5);
    for (const i of itens) expect(i).not.toHaveProperty('tarefaSugerida');
  });
});

describe('insights.prompts — agendaSugerida', () => {
  it('pede o campo opcional e a exclusividade com a tarefa', () => {
    const s = buildInsightsSystem();
    expect(s).toContain('"agendaSugerida"');
    expect(s).toContain('NO MÁXIMO UMA ação');
  });

  it('aceita o evento completo', () => {
    const [i] = parseInsights(
      raw([
        {
          ...base,
          agendaSugerida: {
            titulo: 'Alinhar renovação com a Acme',
            inicio: '2026-12-04T10:30',
            duracaoMin: 45,
            participantes: ['Ana Silva', ' ana silva ', 'Bruno'],
          },
        },
      ]),
    );
    expect(i.agendaSugerida).toEqual({
      titulo: 'Alinhar renovação com a Acme',
      inicio: '2026-12-04T10:30',
      duracaoMin: 45,
      participantes: ['Ana Silva', 'Bruno'],
    });
  });

  it('descarta início, duração e participantes inválidos, mantendo o título', () => {
    const itens = parseInsights(
      raw([
        { ...base, agendaSugerida: { titulo: 'A', inicio: '2026-02-30', duracaoMin: 2 } },
        { ...base, agendaSugerida: { titulo: 'B', inicio: 'sexta-feira', duracaoMin: 'x' } },
        { ...base, agendaSugerida: { titulo: 'C', inicio: '2026-12-04T25:00', participantes: 'Ana' } },
      ]),
    );
    expect(itens.map((i) => i.agendaSugerida)).toEqual([
      { titulo: 'A' },
      { titulo: 'B' },
      { titulo: 'C' },
    ]);
  });

  it('aceita só a data e limita a duração', () => {
    const [i] = parseInsights(
      raw([{ ...base, agendaSugerida: { titulo: 'Prazo', inicio: '2026-12-15', duracaoMin: 9999 } }]),
    );
    expect(i.agendaSugerida).toEqual({
      titulo: 'Prazo',
      inicio: '2026-12-15',
      duracaoMin: DURACAO_EVENTO_MAX,
    });
  });

  it('omite sem título ou com formato inválido', () => {
    const itens = parseInsights(
      raw([
        { ...base, agendaSugerida: { inicio: '2026-12-04' } },
        { ...base, agendaSugerida: 'Reunião' },
        { ...base, agendaSugerida: [{ titulo: 'x' }] },
      ]),
    );
    for (const i of itens) expect(i).not.toHaveProperty('agendaSugerida');
  });

  it('com evento e tarefa juntos, fica só o evento', () => {
    const [i] = parseInsights(
      raw([
        {
          ...base,
          tarefaSugerida: { titulo: 'Enviar proposta' },
          agendaSugerida: { titulo: 'Reunião com a Acme' },
        },
      ]),
    );
    expect(i.agendaSugerida).toEqual({ titulo: 'Reunião com a Acme' });
    expect(i).not.toHaveProperty('tarefaSugerida');
  });

  it('evento inválido não derruba a tarefa', () => {
    const [i] = parseInsights(
      raw([{ ...base, tarefaSugerida: 'Enviar proposta', agendaSugerida: { titulo: ' ' } }]),
    );
    expect(i.tarefaSugerida).toEqual({ titulo: 'Enviar proposta' });
    expect(i).not.toHaveProperty('agendaSugerida');
  });
});
