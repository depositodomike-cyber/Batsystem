import { analisarTarefa, familiaDaFonte, type EntradaAnalise } from './analisador';

const base: EntradaAnalise = {
  fonte: 'chat',
  system: 'Você é um assistente.',
  textos: ['Qual a capital da França?'],
  maxTokens: 4000,
  diretrizesAplicadas: false,
  ferramentas: [],
  resultadosDeFerramentas: [],
  precisaWeb: false,
};

describe('analisarTarefa (determinístico, sem LLM)', () => {
  it('a mesma entrada sempre dá a mesma análise', () => {
    expect(analisarTarefa(base)).toEqual(analisarTarefa({ ...base }));
  });

  it('pergunta simples de conversa: nível 2, não sensível', () => {
    const a = analisarTarefa(base);
    expect(a.complexidade).toBe(2);
    expect(a.sensivel).toBe(false);
    expect(a.precisaFerramentas).toBe(false);
  });

  it('passos internos curtos são nível 1', () => {
    expect(analisarTarefa({ ...base, fonte: 'orquestrador-rota', maxTokens: 80 }).complexidade).toBe(1);
    expect(analisarTarefa({ ...base, fonte: 'completar', maxTokens: 8 }).complexidade).toBe(1);
  });

  it('conteúdo longo e revisor de segurança são nível 3', () => {
    expect(analisarTarefa({ ...base, fonte: 'briefing' }).complexidade).toBe(3);
    expect(analisarTarefa({ ...base, fonte: 'revisor-acao' }).complexidade).toBe(3);
    expect(analisarTarefa({ ...base, fonte: 'apresentacao-plano' }).complexidade).toBe(3);
  });

  it('conversa com ferramentas ou pedido exigente sobe para 3', () => {
    expect(analisarTarefa({ ...base, fonte: 'orquestrador', ferramentas: ['buscar_memoria'] }).complexidade).toBe(3);
    expect(
      analisarTarefa({ ...base, textos: ['Monte um plano de negócio detalhado'] }).complexidade,
    ).toBe(3);
  });

  it('contexto muito longo sobe um nível (até 4)', () => {
    const a = analisarTarefa({ ...base, fonte: 'briefing', textos: ['x'.repeat(300_000)] });
    expect(a.complexidade).toBe(4);
  });

  it('família da fonte: exato quando conhecido, prefixo antes do "-" senão', () => {
    expect(familiaDaFonte('orquestrador-rota')).toBe('orquestrador-rota');
    expect(familiaDaFonte('planilha-conteudo')).toBe('planilha');
  });

  describe('sensibilidade', () => {
    it.each([
      ['diretrizes', { diretrizesAplicadas: true }],
      ['memória', { textos: ['## MEMÓRIA (suas notas)\n### Nota\nconteúdo'] }],
      ['referências', { textos: ["## REFERÊNCIAS (Notas / To-do's do usuário)\nx"] }],
      ['anexo', { textos: ['## ANEXO (a.pdf)\nconteúdo'] }],
      ['origem privada', { fonte: 'briefing' }],
      ['resultado de e-mail', { resultadosDeFerramentas: ['ler_emails'] }],
      ['CPF', { textos: ['meu CPF é 123.456.789-09'] }],
      ['e-mail', { textos: ['escreva para fulano@exemplo.com'] }],
      ['telefone', { textos: ['ligue (11) 98765-4321'] }],
    ])('%s torna a chamada sensível', (_n, extra) => {
      const a = analisarTarefa({ ...base, ...(extra as Partial<EntradaAnalise>) });
      expect(a.sensivel).toBe(true);
      expect(a.motivosSensivel.length).toBeGreaterThan(0);
    });

    it('resultado de ferramenta pública (web) não é sensível', () => {
      expect(analisarTarefa({ ...base, resultadosDeFerramentas: ['buscar_web', 'abrir_pagina'] }).sensivel).toBe(false);
    });

    it('memória vazia (aviso sem notas) não é sensível', () => {
      expect(
        analisarTarefa({ ...base, textos: ['## MEMÓRIA\n(Nenhuma nota sincronizada ainda.)'] }).sensivel,
      ).toBe(false);
    });
  });
});

describe('tamanho real do contexto (integração com a eficiência)', () => {
  it('as definições de ferramentas entram na entrada estimada', () => {
    const sem = analisarTarefa(base).entradaEstimada;
    expect(analisarTarefa({ ...base, tokensFerramentas: 5000 }).entradaEstimada).toBe(sem + 5000);
  });

  it('contexto que só fica longo com as definições sobe a complexidade', () => {
    const longo = { ...base, fonte: 'orquestrador', ferramentas: ['buscar_memoria'], textos: ['x'.repeat(4 * 58_000)] };
    expect(analisarTarefa(longo).complexidade).toBe(3);
    expect(analisarTarefa({ ...longo, tokensFerramentas: 5000 }).complexidade).toBe(4);
  });
});
