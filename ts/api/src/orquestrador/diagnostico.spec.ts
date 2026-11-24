import { assinaturaChamada, diagnosticarExecucao, jsonEstavel } from './diagnostico';
import type { MensagemComFerramentas } from '@/ai/tool-use';

const chamada = (id: string, nome: string, entrada: Record<string, unknown>): MensagemComFerramentas => ({
  papel: 'assistant',
  blocos: [{ tipo: 'chamada', id, nome, entrada }],
});
const resultado = (id: string, conteudo: string): MensagemComFerramentas => ({
  papel: 'user',
  blocos: [{ tipo: 'resultado', idChamada: id, conteudo }],
});

describe('diagnóstico de desperdício', () => {
  it('a mesma entrada com chaves em outra ordem tem a mesma assinatura', () => {
    expect(jsonEstavel({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(assinaturaChamada('x', { a: 1, b: 2 })).toBe(assinaturaChamada('x', { b: 2, a: 1 }));
  });

  it('execução limpa não gera sinal', () => {
    expect(
      diagnosticarExecucao({
        mensagens: [chamada('1', 'buscar_memoria', { consulta: 'a' }), resultado('1', 'ok')],
        usage: { entrada: 1000, saida: 10 },
        turnos: 2,
      }),
    ).toEqual([]);
  });

  it('aponta repetição, truncamento, contexto grande, cache baixo e limite', () => {
    const grande = 'x'.repeat(260_000);
    const tipos = diagnosticarExecucao({
      mensagens: [
        chamada('1', 'buscar_memoria', { consulta: 'a' }),
        resultado('1', `${grande}\n\n[Resultado cortado por tamanho.]`),
        chamada('2', 'buscar_memoria', { consulta: 'a' }),
        resultado('2', 'de novo'),
      ],
      usage: { entrada: 100_000, saida: 10, cacheLeitura: 1000 },
      turnos: 3,
      limiteAtingido: 'tokens',
    }).map((s) => s.tipo);
    expect(tipos).toEqual([
      'contexto_grande',
      'chamadas_repetidas',
      'resultados_truncados',
      'cache_pouco_aproveitado',
      'limite_atingido',
    ]);
  });

  it('cache não informado pelo provedor não é apontado como baixo', () => {
    expect(diagnosticarExecucao({ mensagens: [], usage: { entrada: 100_000, saida: 1 }, turnos: 5 })).toEqual([]);
  });
});

describe('plano fora do system (prompt caching)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { comPlano } = require('./executor.service') as typeof import('./executor.service');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { systemExecutor } = require('./prompts') as typeof import('./prompts');

  it('o system do executor é o mesmo em qualquer execução', () => {
    expect(systemExecutor()).toBe(systemExecutor());
    expect(systemExecutor()).not.toContain('## PLANO');
  });

  it('o plano vira o primeiro bloco da primeira mensagem, sem mexer no estado', () => {
    const msgs: MensagemComFerramentas[] = [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'pedido' }] }];
    const r = comPlano('Objetivo: x', msgs);
    expect(r[0].blocos[0]).toEqual({ tipo: 'texto', texto: '<plano>\nObjetivo: x\n</plano>' });
    expect(r[0].blocos[1]).toEqual({ tipo: 'texto', texto: 'pedido' });
    expect(msgs[0].blocos).toHaveLength(1);
    expect(comPlano('', msgs)).toBe(msgs);
  });
});
