// Cliente e provedor Meu Pluggy com fetch simulado (sem rede).
import { ConfigService } from '@nestjs/config';
import { ErroProvedor } from '../provedor-financeiro';
import { PluggyClient, VALIDADE_API_KEY_MS } from './pluggy.client';
import { mapearConta, mapearItem, mapearTransacao, PluggyProvedor } from './pluggy.provedor';
import { esquemaItem } from './pluggy.esquemas';

type Resp = { status: number; body?: unknown; headers?: Record<string, string> };

function fetchFalso(rotas: (url: URL, init: RequestInit) => Resp) {
  const chamadas: { url: URL; init: RequestInit }[] = [];
  const f = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    chamadas.push({ url, init });
    const r = rotas(url, init);
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: (k: string) => r.headers?.[k.toLowerCase()] ?? null },
      json: async () => r.body,
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { f, chamadas };
}

const cfg = { clientId: 'id', clientSecret: 'segredo', baseUrl: 'https://api.pluggy.ai' };
const semEspera = async () => undefined;
const item = { id: 'item-1234', status: 'UPDATED', executionStatus: 'SUCCESS', connector: { id: 200, name: 'MeuPluggy' } };

describe('PluggyClient', () => {
  it('autentica uma vez e reaproveita a apiKey até perto de 2 h', async () => {
    let agora = 0;
    const { f, chamadas } = fetchFalso((u) => (u.pathname === '/auth' ? { status: 200, body: { apiKey: 'k1' } } : { status: 200, body: item }));
    const c = new PluggyClient(cfg, { fetch: f, agora: () => agora, esperar: semEspera });
    await c.get('/items/item-1234', {}, esquemaItem);
    await c.get('/items/item-1234', {}, esquemaItem);
    expect(chamadas.filter((x) => x.url.pathname === '/auth')).toHaveLength(1);
    expect((chamadas[1].init.headers as Record<string, string>)['X-API-KEY']).toBe('k1');
    agora = VALIDADE_API_KEY_MS + 1;
    await c.get('/items/item-1234', {}, esquemaItem);
    expect(chamadas.filter((x) => x.url.pathname === '/auth')).toHaveLength(2);
  });

  it('secret expirado vira erro claro (sem expor o segredo)', async () => {
    const { f } = fetchFalso(() => ({ status: 401, body: { code: 401, codeDescription: 'CLIENT_SECRET_EXPIRED', message: 'expired' } }));
    const c = new PluggyClient(cfg, { fetch: f, esperar: semEspera });
    const e = await c.autenticar().catch((x) => x);
    expect(e).toBeInstanceOf(ErroProvedor);
    expect(e.codigo).toBe('secret_expirado');
    expect(e.message).not.toContain('segredo');
  });

  it('credenciais inválidas', async () => {
    const { f } = fetchFalso(() => ({ status: 401, body: { message: 'CLIENT_KEYS_UNAUTHORIZED' } }));
    const e = await new PluggyClient(cfg, { fetch: f, esperar: semEspera }).autenticar().catch((x) => x);
    expect(e.codigo).toBe('credenciais_invalidas');
  });

  it('429 espera o Retry-After e tenta de novo', async () => {
    let n = 0;
    const esperas: number[] = [];
    const { f } = fetchFalso((u) => {
      if (u.pathname === '/auth') return { status: 200, body: { apiKey: 'k' } };
      return ++n === 1 ? { status: 429, headers: { 'retry-after': '3' } } : { status: 200, body: item };
    });
    const c = new PluggyClient(cfg, { fetch: f, esperar: async (ms) => void esperas.push(ms) });
    await expect(c.get('/items/x', {}, esquemaItem)).resolves.toMatchObject({ id: 'item-1234' });
    expect(esperas).toEqual([3000]);
  });

  it('falha de rede/5xx: tenta 3 vezes e devolve erro temporário', async () => {
    let n = 0;
    const { f } = fetchFalso((u) => {
      if (u.pathname === '/auth') return { status: 200, body: { apiKey: 'k' } };
      n++;
      return { status: 503 };
    });
    const e = await new PluggyClient(cfg, { fetch: f, esperar: semEspera }).get('/items/x', {}, esquemaItem).catch((x) => x);
    expect(n).toBe(3);
    expect(e).toMatchObject({ codigo: 'indisponivel', temporario: true });
  });

  it('resposta fora do formato é recusada', async () => {
    const { f } = fetchFalso((u) => (u.pathname === '/auth' ? { status: 200, body: { apiKey: 'k' } } : { status: 200, body: { foo: 1 } }));
    const e = await new PluggyClient(cfg, { fetch: f, esperar: semEspera }).get('/items/x', {}, esquemaItem).catch((x) => x);
    expect(e.codigo).toBe('resposta_invalida');
  });

  it('não segue cursor para outro host (não vaza a apiKey)', async () => {
    const { f } = fetchFalso(() => ({ status: 200, body: { apiKey: 'k' } }));
    const e = await new PluggyClient(cfg, { fetch: f, esperar: semEspera }).get('https://malicioso.example/x', {}, esquemaItem).catch((x) => x);
    expect(e.codigo).toBe('resposta_invalida');
  });
});

describe('mapeamentos Pluggy → Oracle', () => {
  it('status do item', () => {
    const agora = new Date('2026-06-01T00:00:00Z');
    expect(mapearItem({ ...item }, agora)).toMatchObject({ status: 'ativa', dadosDisponiveis: true, nomeInstituicao: 'MeuPluggy' });
    expect(mapearItem({ ...item, executionStatus: 'USER_AUTHORIZATION_REVOKED' }, agora)).toMatchObject({ status: 'revogada', dadosDisponiveis: false });
    expect(mapearItem({ ...item, consentExpiresAt: '2026-05-01T00:00:00Z' }, agora)).toMatchObject({ status: 'expirada', dadosDisponiveis: false });
    expect(mapearItem({ ...item, executionStatus: 'USER_AUTHORIZATION_EXPIRED' }, agora).status).toBe('expirada');
    expect(mapearItem({ ...item, status: 'LOGIN_ERROR' }, agora)).toMatchObject({ status: 'expirada', dadosDisponiveis: true });
    expect(mapearItem({ ...item, status: 'OUTDATED' }, agora).status).toBe('desatualizada');
    expect(mapearItem({ ...item, status: 'WAITING_USER_INPUT' }, agora).status).toBe('erro');
  });

  it('conta: tipo, saldo em centavos e só os 4 últimos dígitos', () => {
    const c = mapearConta({ id: 'a', type: 'CREDIT', subtype: 'CREDIT_CARD', number: '5162 **** **** 1234', name: 'Cartão', balance: 1500.5, creditData: { creditLimit: 5000, balanceDueDate: '2026-06-20' } });
    expect(c).toMatchObject({ tipo: 'cartao_credito', saldoCentavos: 150050, numeroMascarado: '1234', dadosCredito: { limiteCentavos: 500000, vencimento: '2026-06-20' } });
    expect(mapearConta({ id: 'b', type: 'BANK', subtype: 'SAVINGS_ACCOUNT', name: 'Poup', balance: 10 }).tipo).toBe('poupanca');
  });

  it('transação: sinal na perspectiva do titular, pendente e parcelas', () => {
    const base = { id: 't', description: 'Mercado', amount: -50.25, date: '2026-06-01T03:00:00.000Z', type: 'DEBIT' as const };
    expect(mapearTransacao(base, 'corrente')).toMatchObject({ valorCentavos: -5025, status: 'confirmada' });
    expect(mapearTransacao({ ...base, amount: 50.25, type: 'DEBIT' }, 'corrente').valorCentavos).toBe(-5025);
    expect(mapearTransacao({ ...base, amount: 100, type: 'CREDIT', status: 'PENDING' }, 'corrente')).toMatchObject({ valorCentavos: 10000, status: 'pendente' });
    // Cartão: positivo é compra (sai), negativo é pagamento.
    expect(mapearTransacao({ ...base, amount: 80 }, 'cartao_credito').valorCentavos).toBe(-8000);
    expect(mapearTransacao({ ...base, amount: -300, type: 'CREDIT' }, 'cartao_credito').valorCentavos).toBe(30000);
    expect(
      mapearTransacao({ ...base, amount: 100, creditCardMetadata: { installmentNumber: 2, totalInstallments: 5, payeeMCC: 5411 } }, 'cartao_credito'),
    ).toMatchObject({ parcela: 2, totalParcelas: 5, mcc: '5411' });
  });
});

describe('PluggyProvedor', () => {
  const config = (vals: Record<string, string>) => ({ get: (k: string) => vals[k] }) as unknown as ConfigService;

  it('sem credenciais: não configurado', async () => {
    const p = new PluggyProvedor(config({}));
    expect(p.configurado()).toBe(false);
    await expect(p.obterConexao('item-1234')).rejects.toMatchObject({ codigo: 'nao_configurado' });
  });

  it('pagina transações v2 pelo cursor e descarta registros inválidos', async () => {
    const { f, chamadas } = fetchFalso((u) => {
      if (u.pathname === '/auth') return { status: 200, body: { apiKey: 'k' } };
      if (!u.searchParams.get('after')) {
        return { status: 200, body: { results: [{ id: '1', description: 'a', amount: -1, date: '2026-06-01', type: 'DEBIT' }, { id: 'ruim' }], next: 'cur2' } };
      }
      return { status: 200, body: { results: [{ id: '2', description: 'b', amount: 2, date: '2026-06-02', type: 'CREDIT' }], next: null } };
    });
    const p = new PluggyProvedor(config({ PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 's' }));
    p.deps = { fetch: f, esperar: semEspera };
    const r = await p.listarTransacoes('conta-1', 'corrente', new Date('2026-01-01'), new Date('2026-06-30'));
    expect(r.transacoes.map((t) => t.idExterno)).toEqual(['1', '2']);
    expect(r.descartadas).toBe(1);
    const primeira = chamadas.find((c) => c.url.pathname === '/v2/transactions')!;
    expect(primeira.url.searchParams.get('accountId')).toBe('conta-1');
    expect(primeira.url.searchParams.get('dateFrom')).toBe('2026-01-01');
  });

  it('RG-02: /v2/transactions só recebe parâmetros que a Pluggy aceita (sem pageSize)', async () => {
    // A API real responde 400 "Query parameter 'pageSize' is not accepted by
    // this endpoint" (validado no Sandbox em 2026-11-28).
    const ACEITOS = new Set(['accountId', 'dateFrom', 'dateTo', 'after']);
    const { f, chamadas } = fetchFalso((u) => {
      if (u.pathname === '/auth') return { status: 200, body: { apiKey: 'k' } };
      const recusado = [...u.searchParams.keys()].find((k) => !ACEITOS.has(k));
      if (recusado) return { status: 400, body: { code: 400, message: `Query parameter '${recusado}' is not accepted by this endpoint` } };
      if (!u.searchParams.get('after')) return { status: 200, body: { results: [{ id: '1', description: 'a', amount: -1, date: '2026-06-01', type: 'DEBIT' }], next: 'cur2' } };
      return { status: 200, body: { results: [], next: null } };
    });
    const p = new PluggyProvedor(config({ PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 's' }));
    p.deps = { fetch: f, esperar: semEspera };
    const r = await p.listarTransacoes('conta-1', 'corrente', new Date('2026-01-01'), new Date('2026-06-30'));
    expect(r.transacoes.map((t) => t.idExterno)).toEqual(['1']);
    const tx = chamadas.filter((c) => c.url.pathname === '/v2/transactions');
    expect(tx).toHaveLength(2);
    for (const c of tx) expect([...c.url.searchParams.keys()].every((k) => ACEITOS.has(k))).toBe(true);
  });

  it('RG-03: next vem como sufixo "?accountId=…&after=…" e é colado no caminho', async () => {
    // Formato real do MeuPluggy (validado em 2026-11-29): mandar o `next` dentro
    // de after= dá 400 "Invalid cursor. The 'after' parameter must contain only the cursor value".
    const { f, chamadas } = fetchFalso((u) => {
      if (u.pathname === '/auth') return { status: 200, body: { apiKey: 'k' } };
      const after = u.searchParams.get('after');
      if (after === null) {
        return { status: 200, body: { results: [{ id: '1', description: 'a', amount: -1, date: '2026-06-01', type: 'DEBIT' }], next: '?accountId=conta-1&after=CUR2' } };
      }
      if (after !== 'CUR2') return { status: 400, body: { code: 400, message: "Invalid cursor. The 'after' parameter must contain only the cursor value." } };
      return { status: 200, body: { results: [{ id: '2', description: 'b', amount: 2, date: '2026-06-02', type: 'CREDIT' }], next: null } };
    });
    const p = new PluggyProvedor(config({ PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 's' }));
    p.deps = { fetch: f, esperar: semEspera };
    const r = await p.listarTransacoes('conta-1', 'corrente', new Date('2026-01-01'), new Date('2026-06-30'));
    expect(r.transacoes.map((t) => t.idExterno)).toEqual(['1', '2']);
    const segunda = chamadas.filter((c) => c.url.pathname === '/v2/transactions')[1];
    expect(segunda.url.host).toBe('api.pluggy.ai');
    expect(segunda.url.searchParams.get('after')).toBe('CUR2');
    expect(segunda.url.searchParams.get('accountId')).toBe('conta-1');
  });

  it('investimentos/faturas não liberados no plano viram lista vazia', async () => {
    const { f } = fetchFalso((u) => (u.pathname === '/auth' ? { status: 200, body: { apiKey: 'k' } } : { status: 403, body: {} }));
    const p = new PluggyProvedor(config({ PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 's' }));
    p.deps = { fetch: f, esperar: semEspera };
    await expect(p.listarInvestimentos('item')).resolves.toEqual([]);
    await expect(p.listarFaturas('conta')).resolves.toEqual([]);
  });
});
