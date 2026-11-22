// Integração AiService + AlfredService com os provedores SIMULADOS (nenhuma
// chamada de rede). O foco é a garantia central: no Alfred Free, NENHUMA
// chamada paga acontece — nem no caminho feliz, nem no fallback, nem quando
// algo dá errado.
import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { AiService } from '../ai.service';
import { getProvider } from '../providers';
import { AlfredBloqueadoException, AlfredService } from './alfred.service';
import { comLiberacao } from './liberacao';
import { DESCONHECIDO, type MetaModelo, type ModoIa } from './tipos';

jest.mock('../providers', () => {
  const real = jest.requireActual('../providers');
  const novo = () => ({
    complete: jest.fn(),
    completeWeb: jest.fn(),
    completeWithTools: jest.fn(),
    streamChat: jest.fn(),
  });
  const provedores = { anthropic: novo(), openai: novo(), openrouter: novo() };
  return { ...real, getProvider: jest.fn((p: keyof typeof provedores) => provedores[p]) };
});

type ProvedorFalso = {
  complete: jest.Mock;
  completeWeb: jest.Mock;
  completeWithTools: jest.Mock;
  streamChat: jest.Mock;
};
const anthropic = getProvider('anthropic') as unknown as ProvedorFalso;
const openai = getProvider('openai') as unknown as ProvedorFalso;
const openrouter = getProvider('openrouter') as unknown as ProvedorFalso;
const PAGOS = [anthropic, openai];

function chamadasPagas(): number {
  return PAGOS.reduce(
    (n, p) =>
      n +
      p.complete.mock.calls.length +
      p.completeWeb.mock.calls.length +
      p.completeWithTools.mock.calls.length +
      p.streamChat.mock.calls.length,
    0,
  );
}

const gratis = (model: string): MetaModelo => ({
  provider: 'openrouter',
  model,
  nome: model,
  nivel: DESCONHECIDO,
  contextoTokens: 64_000,
  ferramentas: true,
  web: false,
  preco: { entradaPorMTok: 0, saidaPorMTok: 0, moeda: 'USD', fonte: 'x', consultadoEm: '2026-11-22' },
  gratuito: 'verificado',
});

const erroHttp = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const ok = (text = 'resposta') => ({ text, truncated: false, usage: { entrada: 10, saida: 5 } });

function montar(
  modo: ModoIa,
  opts: {
    connectionId?: string;
    diretrizes?: string;
    gratuitos?: MetaModelo[];
    semChaveOpenRouter?: boolean;
    freeSensiveis?: 'perguntar' | 'bloquear' | 'livre';
  } = {},
) {
  const prisma = {
    preferenciaModeloIa: {
      findUnique: jest.fn().mockResolvedValue({
        modo,
        connectionId: opts.connectionId ?? null,
        freeSensiveis: opts.freeSensiveis ?? 'perguntar',
      }),
    },
    aiCredential: {
      findFirst: jest
        .fn()
        .mockResolvedValue(opts.semChaveOpenRouter ? null : { id: 'cor', apiKeyEncrypted: 'enc' }),
    },
  };
  const connections = {
    listDecrypted: jest.fn().mockResolvedValue([
      { id: 'k1', provider: 'anthropic', model: 'claude-opus-5', apiKey: 'a' },
      { id: 'k2', provider: 'openai', model: 'gpt-4o-mini', apiKey: 'b' },
      { id: 'k3', provider: 'anthropic', model: 'claude-sonnet-5', apiKey: 'a' },
    ]),
    marcarInvalida: jest.fn(),
  };
  const config = { get: jest.fn() };
  const alfred = new AlfredService(
    prisma as never,
    { decrypt: () => 'chave-openrouter' } as never,
    connections as never,
    config as never,
  );
  alfred.descoberta = {
    gratuitos: jest.fn().mockResolvedValue(opts.gratuitos ?? [gratis('a:free'), gratis('b:free')]),
  } as never;
  const decisoes = { registrar: jest.fn() };
  const uso = { registrar: jest.fn() };
  const service = new AiService(
    config as never,
    prisma as never,
    connections as never,
    uso as never,
    {} as never,
    { blocoSystem: jest.fn().mockResolvedValue(opts.diretrizes ?? '') } as never,
    { blocoPreferencias: jest.fn().mockResolvedValue('') } as never,
    alfred,
    decisoes as never,
  );
  return { service, decisoes, uso, connections };
}

beforeEach(() => {
  for (const p of [anthropic, openai, openrouter]) {
    for (const f of Object.values(p)) f.mockReset();
  }
});

describe('Alfred Free — isolamento de modelos pagos', () => {
  it('caminho feliz: responde com um gratuito verificado e nenhuma chamada paga', async () => {
    const { service, decisoes } = montar('alfred_free');
    openrouter.complete.mockResolvedValue(ok());
    const r = await service.completar('e1', 'u1', 'sys', 'quanto é 2+2?', 500, 'chat');
    expect(r.text).toBe('resposta');
    expect(r.modelo).toEqual({ provider: 'openrouter', model: 'a:free', modo: 'alfred_free', gratuito: true });
    expect(openrouter.complete).toHaveBeenCalledWith(expect.objectContaining({ model: 'a:free', apiKey: 'chave-openrouter' }));
    expect(chamadasPagas()).toBe(0);
    expect(decisoes.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ok', gratuito: true, custoEstimadoUsd: 0, modo: 'alfred_free' }),
    );
  });

  it('fallback: gratuito falha (429) → próximo GRATUITO; nunca um pago', async () => {
    const { service } = montar('alfred_free');
    openrouter.complete.mockRejectedValueOnce(erroHttp(429)).mockResolvedValueOnce(ok('do b'));
    const r = await service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat');
    expect(r.text).toBe('do b');
    expect(openrouter.complete.mock.calls.map((c) => c[0].model)).toEqual(['a:free', 'b:free']);
    expect(chamadasPagas()).toBe(0);
  });

  it('todos os gratuitos falham (429/500) → erro claro e ZERO chamadas pagas', async () => {
    const { service, decisoes } = montar('alfred_free');
    openrouter.complete.mockRejectedValueOnce(erroHttp(429)).mockRejectedValueOnce(erroHttp(500));
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toThrow(
      /Alfred Free não usa modelos pagos/,
    );
    expect(openrouter.complete).toHaveBeenCalledTimes(2);
    expect(chamadasPagas()).toBe(0);
    expect(decisoes.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'falhou', tentativas: expect.arrayContaining([expect.objectContaining({ status: 429 })]) }),
    );
  });

  it('chave rejeitada (401) no gratuito também não cai para pago', async () => {
    const { service } = montar('alfred_free');
    openrouter.complete.mockRejectedValue(erroHttp(401));
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(chamadasPagas()).toBe(0);
  });

  it('sem nenhum gratuito verificado → erro, nada é chamado', async () => {
    const { service } = montar('alfred_free', { gratuitos: [] });
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(openrouter.complete).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
  });

  it('se a descoberta devolvesse um modelo pago por engano, ele não seria chamado', async () => {
    const pagoDisfarcado: MetaModelo = { ...gratis('openai/gpt-4o'), gratuito: 'verificado' };
    const { service } = montar('alfred_free', { gratuitos: [pagoDisfarcado] });
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(openrouter.complete).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
  });

  it('dado sensível (diretrizes do tenant) → bloqueia antes de chamar qualquer modelo', async () => {
    const { service, decisoes } = montar('alfred_free', { diretrizes: 'DIRETRIZES DA EMPRESA' });
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
    expect(openrouter.complete).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
    expect(decisoes.registrar).toHaveBeenCalledWith(expect.objectContaining({ status: 'bloqueado' }));
  });

  it('memória do Repositório no prompt → bloqueia', async () => {
    const { service } = montar('alfred_free');
    await expect(
      service.completar('e1', 'u1', 'sys', '## MEMÓRIA (suas notas)\n### Plano\nsegredo', 500, 'prompt'),
    ).rejects.toThrow(/dados sensíveis/);
    expect(openrouter.complete).not.toHaveBeenCalled();
  });

  it('busca na web → bloqueia (a busca do OpenRouter é paga)', async () => {
    const { service } = montar('alfred_free');
    await expect(service.completarWeb('e1', 'u1', 'sys', 'notícias de hoje')).rejects.toThrow(/web/);
    expect(openrouter.completeWeb).not.toHaveBeenCalled();
    expect(openrouter.complete).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
  });

  it('turno do orquestrador com resultado de e-mail → bloqueia', async () => {
    const { service } = montar('alfred_free');
    await expect(
      service.completarComFerramentas('e1', 'u1', {
        system: 'sys',
        semDiretrizes: true,
        ferramentas: [],
        mensagens: [
          { papel: 'user', blocos: [{ tipo: 'texto', texto: 'resuma meus e-mails' }] },
          { papel: 'assistant', blocos: [{ tipo: 'chamada', id: 'c1', nome: 'ler_emails', entrada: {} }] },
          { papel: 'user', blocos: [{ tipo: 'resultado', idChamada: 'c1', conteudo: 'conteúdo do e-mail' }] },
        ],
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(openrouter.completeWithTools).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
  });

  it('sem chave do OpenRouter → bloqueia com instrução, sem chamada', async () => {
    const { service } = montar('alfred_free', { semChaveOpenRouter: true });
    await expect(service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat')).rejects.toThrow(/OpenRouter/);
    expect(chamadasPagas()).toBe(0);
  });

  it('streaming: fallback entre gratuitos, nenhum pago', async () => {
    const { service } = montar('alfred_free');
    // eslint-disable-next-line require-yield
    openrouter.streamChat.mockImplementationOnce(async function* () {
      throw erroHttp(503);
    });
    openrouter.streamChat.mockImplementationOnce(async function* () {
      yield 'olá';
    });
    // chatStream monta o system com o vault/squad: simula o que ele precisa.
    const s = service as unknown as { buildSystem: () => Promise<string> };
    s.buildSystem = async () => 'persona';
    const partes: string[] = [];
    for await (const p of service.chatStream({
      empresaId: 'e1',
      usuarioId: 'u1',
      repositorioId: null,
      squadId: 's1',
      messages: [{ role: 'user', text: 'oi' }],
    })) {
      partes.push(p);
    }
    expect(partes).toEqual(['olá']);
    expect(openrouter.streamChat.mock.calls.map((c) => c[0].model)).toEqual(['a:free', 'b:free']);
    expect(chamadasPagas()).toBe(0);
  });
});

describe('Alfred (pago) e modos manuais', () => {
  it('Alfred: tarefa simples vai para o pago mais barato adequado', async () => {
    const { service, decisoes } = montar('alfred');
    openai.complete.mockResolvedValue(ok());
    const r = await service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat');
    expect(r.modelo).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini', modo: 'alfred', gratuito: false });
    expect(openrouter.complete).not.toHaveBeenCalled();
    const registro = decisoes.registrar.mock.calls[0][0];
    expect(registro.custoEstimadoUsd).toBeGreaterThan(0);
    expect(registro.precoFonte).toMatch(/developers\.openai\.com/);
  });

  it('Alfred: tarefa nível 3 pula o barato inadequado e usa o Sonnet antes do Opus', async () => {
    const { service } = montar('alfred');
    anthropic.complete.mockResolvedValue(ok());
    const r = await service.completar('e1', 'u1', 'sys', 'material', 4000, 'briefing');
    expect(r.modelo?.model).toBe('claude-sonnet-5');
    expect(openai.complete).not.toHaveBeenCalled();
  });

  it('Alfred: fallback para o próximo adequado quando o primeiro falha', async () => {
    const { service } = montar('alfred');
    anthropic.complete.mockRejectedValueOnce(erroHttp(529)).mockResolvedValueOnce(ok());
    const r = await service.completar('e1', 'u1', 'sys', 'material', 4000, 'briefing');
    expect(anthropic.complete.mock.calls.map((c) => c[0].model)).toEqual(['claude-sonnet-5', 'claude-opus-5']);
    expect(r.modelo?.model).toBe('claude-opus-5');
  });

  it('fila: a ordem cadastrada, exatamente como antes', async () => {
    const { service } = montar('fila');
    anthropic.complete.mockResolvedValue(ok());
    const r = await service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat');
    expect(r.modelo).toMatchObject({ model: 'claude-opus-5', modo: 'fila' });
  });

  it('manual: o modelo escolhido primeiro, a fila como reserva', async () => {
    const { service } = montar('manual', { connectionId: 'k3' });
    anthropic.complete.mockRejectedValueOnce(erroHttp(500)).mockResolvedValueOnce(ok());
    await service.completar('e1', 'u1', 'sys', 'oi', 500, 'chat');
    expect(anthropic.complete.mock.calls.map((c) => c[0].model)).toEqual(['claude-sonnet-5', 'claude-opus-5']);
  });

  it('o fallback do turno com ferramentas reenvia só o pedido ao modelo (nada é executado aqui)', async () => {
    const { service } = montar('alfred');
    const turno = {
      texto: '',
      chamadas: [{ id: 'c1', nome: 'enviar_email', entrada: {} }],
      parada: 'ferramenta' as const,
      usage: { entrada: 1, saida: 1 },
      mensagem: { papel: 'assistant' as const, blocos: [] },
    };
    anthropic.completeWithTools.mockRejectedValueOnce(erroHttp(529)).mockResolvedValueOnce(turno);
    const r = await service.completarComFerramentas('e1', 'u1', {
      system: 's',
      semDiretrizes: true,
      mensagens: [{ papel: 'user', blocos: [{ tipo: 'texto', texto: 'mande o e-mail' }] }],
      ferramentas: [{ nome: 'enviar_email', descricao: 'd', parametros: { type: 'object' } }],
    });
    // O AiService só devolve o pedido de ferramenta; quem executa é o executor,
    // uma vez, depois do turno — o fallback não pode duplicar o efeito.
    expect(r.chamadas).toHaveLength(1);
    expect(anthropic.completeWithTools).toHaveBeenCalledTimes(2);
  });
});

describe('Alfred Free — política de dados sensíveis', () => {
  const comMemoria = '## MEMÓRIA (suas notas)\n### Plano\nsegredo';

  async function codigoDoBloqueio(p: Promise<unknown>): Promise<string | undefined> {
    try {
      await p;
    } catch (err) {
      return err instanceof AlfredBloqueadoException ? err.codigo : `outro: ${String(err)}`;
    }
    return undefined;
  }

  it('"perguntar" (padrão) sem liberação: pede confirmação, nada é chamado', async () => {
    const { service } = montar('alfred_free');
    const codigo = await codigoDoBloqueio(service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt'));
    expect(codigo).toBe('confirmar_sensivel');
    expect(openrouter.complete).not.toHaveBeenCalled();
    expect(chamadasPagas()).toBe(0);
  });

  it('"perguntar" com a liberação desta pergunta: envia ao gratuito e registra no log', async () => {
    const { service, decisoes } = montar('alfred_free');
    openrouter.complete.mockResolvedValue(ok());
    const r = await comLiberacao(true, () => service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt'));
    expect(r.modelo).toMatchObject({ provider: 'openrouter', gratuito: true });
    expect(chamadasPagas()).toBe(0);
    expect(decisoes.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'ok', motivo: expect.stringContaining('liberação do usuário') }),
    );
  });

  it('a liberação vale só dentro do pedido liberado', async () => {
    const { service } = montar('alfred_free');
    openrouter.complete.mockResolvedValue(ok());
    await comLiberacao(true, () => service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt'));
    const codigo = await codigoDoBloqueio(service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt'));
    expect(codigo).toBe('confirmar_sensivel');
  });

  it('"bloquear": recusa mesmo com liberação', async () => {
    const { service } = montar('alfred_free', { freeSensiveis: 'bloquear' });
    const codigo = await codigoDoBloqueio(
      comLiberacao(true, () => service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt')),
    );
    expect(codigo).toBe('sensivel');
    expect(openrouter.complete).not.toHaveBeenCalled();
  });

  it('"livre": envia sem perguntar (inclusive diretrizes), ainda só a gratuitos', async () => {
    const { service, decisoes } = montar('alfred_free', { freeSensiveis: 'livre', diretrizes: 'DIRETRIZES' });
    openrouter.complete.mockResolvedValue(ok());
    await service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt');
    expect(openrouter.complete).toHaveBeenCalledTimes(1);
    expect(chamadasPagas()).toBe(0);
    expect(decisoes.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ motivo: expect.stringContaining('política livre') }),
    );
  });

  it('"livre" com todos os gratuitos falhando: erro, e ainda nenhuma chamada paga', async () => {
    const { service } = montar('alfred_free', { freeSensiveis: 'livre' });
    openrouter.complete.mockRejectedValue(erroHttp(500));
    await expect(service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt')).rejects.toThrow(
      /não usa modelos pagos/,
    );
    expect(chamadasPagas()).toBe(0);
  });

  it('"livre" não libera a busca na web (ela é paga no OpenRouter)', async () => {
    const { service } = montar('alfred_free', { freeSensiveis: 'livre' });
    const codigo = await codigoDoBloqueio(service.completarWeb('e1', 'u1', 'sys', 'notícias'));
    expect(codigo).toBe('web');
    expect(chamadasPagas()).toBe(0);
  });

  it('o corpo do 422 leva codigo e motivos para a interface', async () => {
    const { service } = montar('alfred_free');
    try {
      await service.completar('e1', 'u1', 'sys', comMemoria, 500, 'prompt');
      throw new Error('deveria ter bloqueado');
    } catch (err) {
      expect((err as AlfredBloqueadoException).getResponse()).toMatchObject({
        statusCode: 422,
        codigo: 'confirmar_sensivel',
        motivos: expect.arrayContaining(['notas da Memória']),
      });
    }
  });
});
