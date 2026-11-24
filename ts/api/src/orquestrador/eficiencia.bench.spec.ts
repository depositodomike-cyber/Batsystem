// Benchmark de eficiência do loop do orquestrador (antes × depois).
//
// Roda o EXECUTOR real, o AiService real e o registro de ferramentas real (as
// definições que vão ao modelo são as de verdade), trocando só as pontas:
// - o SDK da Anthropic por um modelo roteirizado que captura cada request;
// - a execução das ferramentas por resultados de tamanho controlado.
//
// Sobre os requests capturados, simula o prompt caching da Anthropic pelas
// regras documentadas (prefixo exato até um breakpoint `cache_control`;
// leitura de um prefixo já gravado; gravação até o último breakpoint; mínimo
// cacheável). Não é o servidor da Anthropic: é uma medida reproduzível de
// quantos tokens vão em cada chamada e quanto deles é elegível a cache.
//
// Limite honesto: o modelo é roteirizado, então "qualidade da resposta" aqui é
// só "a execução chega à mesma resposta final com os mesmos dados". Qualidade
// real precisa de avaliação com modelo de verdade.
//
// BENCH_SAIDA=caminho.json grava os números (usado no docs/oracle-eficiencia.md).
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { AiService } from '@/ai/ai.service';
import type { AuthenticatedUser } from '@/auth/jwt.strategy';
import { ExecutorService, LIMITES_PADRAO, type ResultadoExecutor } from './executor.service';
import { PoliticaExecucaoService } from './politica.service';
import { RegistroFerramentasService } from './ferramentas/registro.service';
import { FerramentasLeitura } from './ferramentas/leitura';
import { FerramentasEscrita } from './ferramentas/escrita';
import { FerramentasGeracao } from './ferramentas/geracao';
import { FerramentasConectores } from './ferramentas/conectores';
import { FerramentasWeb } from './ferramentas/web';
import { FerramentasAcoes } from './ferramentas/acoes';
import { mensagensIniciais } from './orquestrador.service';
import { CacheResultadosService } from './ferramentas/cache-resultados.service';

/** BENCH_SEM_CACHE_RESULTADOS=1 desliga o reaproveitamento de leituras (para comparar). */
const SEM_CACHE_RESULTADOS = process.env.BENCH_SEM_CACHE_RESULTADOS === '1';

type Params = Record<string, unknown>;
const capturados: Params[] = [];
let roteiro: (n: number) => Params = () => ({});

jest.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    messages = {
      create: async (p: Params) => {
        capturados.push(JSON.parse(JSON.stringify(p)));
        return roteiro(capturados.length - 1);
      },
    };
  }
  return { __esModule: true, default: Anthropic };
});

// ---------- Simulação do cache da Anthropic ----------

/** Preço do Claude Sonnet 5 (US$/MTok), o candidato do benchmark. */
const PRECO = { entrada: 2, leitura: 0.2, gravacao: 2.5, saida: 10 };
const MINIMO_CACHEAVEL = 1024;
const tok = (s: string) => Math.ceil(s.length / 4);

/** Segmentos na ordem de renderização (tools → system → messages), sem o marcador. */
function segmentos(p: Params): { texto: string; breakpoint: boolean }[] {
  const out: { texto: string; breakpoint: boolean }[] = [];
  const add = (v: unknown) => {
    const { cache_control, ...resto } = (v ?? {}) as Record<string, unknown>;
    out.push({ texto: JSON.stringify(resto), breakpoint: !!cache_control });
  };
  for (const t of (p.tools as unknown[]) ?? []) add(t);
  for (const s of (p.system as unknown[]) ?? []) add(s);
  for (const m of (p.messages as { role: string; content: unknown }[]) ?? []) {
    if (typeof m.content === 'string') out.push({ texto: `${m.role}:${m.content}`, breakpoint: false });
    else for (const b of m.content as unknown[]) add({ role: m.role, ...(b as object) });
  }
  return out;
}

interface Medida {
  entrada: number;
  lido: number;
  gravado: number;
  saida: number;
}

function simular(requests: Params[], saidas: number[]): Medida[] {
  const gravados = new Set<string>();
  return requests.map((p, i) => {
    const segs = segmentos(p);
    let acumulado = '';
    const prefixos: { hash: string; tokens: number; breakpoint: boolean }[] = [];
    for (const s of segs) {
      acumulado += s.texto;
      prefixos.push({
        hash: createHash('sha1').update(acumulado).digest('hex'),
        tokens: tok(acumulado),
        breakpoint: s.breakpoint,
      });
    }
    const entrada = tok(acumulado);
    const ultimoBp = [...prefixos].reverse().find((x) => x.breakpoint);
    let lido = 0;
    for (const x of prefixos) {
      if (ultimoBp && x.tokens <= ultimoBp.tokens && gravados.has(x.hash)) lido = x.tokens;
    }
    let gravado = 0;
    if (ultimoBp && ultimoBp.tokens >= MINIMO_CACHEAVEL && ultimoBp.tokens > lido) {
      gravado = ultimoBp.tokens - lido;
    }
    for (const x of prefixos) if (x.breakpoint && x.tokens >= MINIMO_CACHEAVEL) gravados.add(x.hash);
    return { entrada, lido, gravado, saida: saidas[i] ?? 0 };
  });
}

// ---------- Montagem do executor real ----------

const user = { id: 'u1', empresaId: 'e1', role: 'admin' } as AuthenticatedUser;
const DIRETRIZES =
  'DIRETRIZES DO TENANT\n' +
  Array.from({ length: 30 }, (_, i) => `- Regra ${i + 1}: responda com precisão, cite as fontes e não invente dados.`).join('\n');

function montar() {
  const leitura = new FerramentasLeitura({} as never, {} as never, {} as never);
  const registro = new RegistroFerramentasService(
    leitura,
    new FerramentasEscrita({} as never),
    new FerramentasGeracao({} as never),
    new FerramentasConectores({} as never, {} as never, {} as never),
    new FerramentasWeb(),
    undefined,
    new FerramentasAcoes({} as never, {} as never, {} as never, {} as never),
  );
  const execucoes: string[] = [];
  let tamanhoResultado = 4000;
  jest.spyOn(registro, 'executar').mockImplementation(async (nome, entrada) => {
    execucoes.push(`${nome}:${JSON.stringify(entrada)}`);
    const base = `Resultado de ${nome} para ${JSON.stringify(entrada)}. `;
    return { ok: true, conteudo: base + 'dado '.repeat(Math.ceil(tamanhoResultado / 5)), fontes: [`Fonte ${nome}`] };
  });
  const ai = new AiService(
    { get: jest.fn() } as never,
    {} as never,
    {
      listDecrypted: jest
        .fn()
        .mockResolvedValue([{ id: 'k1', provider: 'anthropic', model: 'claude-sonnet-5', apiKey: 'k' }]),
      marcarInvalida: jest.fn(),
    } as never,
    { registrar: jest.fn() } as never,
    {} as never,
    { blocoSystem: jest.fn().mockResolvedValue(DIRETRIZES) } as never,
    { blocoPreferencias: jest.fn().mockResolvedValue('') } as never,
  );
  let n = 0;
  const prisma = {
    etapaExecucao: {
      create: jest.fn(async ({ data }: { data: Params }) => ({ id: `et${++n}`, ...data })),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    aprovacaoAcao: { create: jest.fn() },
  };
  const politica = new PoliticaExecucaoService({
    contextoDeAutorizacao: jest.fn().mockResolvedValue({
      convidado: false,
      permissoes: ['ia.usar', 'documentos.enviar', 'conectores.usar', 'conectores.agir'],
    }),
  } as never);
  const executor = new ExecutorService(
    ai,
    prisma as never,
    registro,
    { registrar: jest.fn(), registrarObrigatorio: jest.fn() } as never,
    politica,
    { revisarAcao: jest.fn() } as never,
    undefined,
    SEM_CACHE_RESULTADOS ? undefined : new CacheResultadosService(),
  );
  return { executor, execucoes, setTamanho: (t: number) => (tamanhoResultado = t) };
}

// ---------- Cenários ----------

interface Turno {
  chamadas?: { nome: string; entrada: Params }[];
  texto?: string;
}

interface Cenario {
  nome: string;
  pedido: string;
  historico?: { pergunta: string; resposta: string }[];
  tamanhoResultado: number;
  turnos: Turno[];
  limites?: Partial<typeof LIMITES_PADRAO>;
  /** Plano citado (padrão: as ferramentas que os turnos usam). */
  plano?: string[];
  /** Turnos quando a descoberta progressiva está ligada (ex.: precisa carregar uma categoria). */
  turnosProgressivo?: Turno[];
}

const RESPOSTA = 'Resposta final consolidada com as fontes.';
const historicoLongo = Array.from({ length: 6 }, (_, i) => ({
  pergunta: `Pergunta anterior ${i + 1} sobre o projeto`,
  resposta: `Resposta anterior ${i + 1}. `.repeat(120),
}));

const CENARIOS: Cenario[] = [
  {
    nome: 'investigacao_paralela',
    pedido: 'O que sei sobre o projeto Aurora e o que saiu na imprensa?',
    tamanhoResultado: 6000,
    turnos: [
      {
        chamadas: [
          { nome: 'buscar_memoria', entrada: { consulta: 'projeto Aurora' } },
          { nome: 'buscar_memoria', entrada: { consulta: 'Aurora cronograma' } },
          { nome: 'buscar_web', entrada: { consulta: 'Aurora notícias' } },
        ],
      },
      { texto: RESPOSTA },
    ],
  },
  {
    nome: 'execucao_longa',
    pedido: 'Faça um levantamento completo da motocicleta: manutenções, documentos e gastos.',
    historico: historicoLongo,
    tamanhoResultado: 8000,
    limites: { maxTurnos: 10, maxChamadas: 20, orcamentoTokens: 1_000_000 },
    turnos: [
      ...['manutenções', 'revisão', 'documentos', 'seguro', 'gastos', 'pneus', 'multas'].map((c) => ({
        chamadas: [{ nome: 'buscar_memoria', entrada: { consulta: `moto ${c}` } }],
      })),
      { texto: RESPOSTA },
    ],
  },
  {
    nome: 'repeticao',
    pedido: 'Quais são as minhas metas do trimestre?',
    tamanhoResultado: 3000,
    turnos: [
      { chamadas: [{ nome: 'buscar_memoria', entrada: { consulta: 'metas trimestre' } }] },
      { chamadas: [{ nome: 'buscar_memoria', entrada: { consulta: 'metas trimestre' } }] },
      { texto: RESPOSTA },
    ],
  },
  {
    nome: 'conversa_continuada',
    pedido: 'E qual foi a decisão final?',
    historico: historicoLongo,
    tamanhoResultado: 2000,
    turnos: [
      { chamadas: [{ nome: 'buscar_memoria', entrada: { consulta: 'decisão final projeto' } }] },
      { texto: RESPOSTA },
    ],
  },
  {
    // Investigação profunda: 12 leituras grandes (20k caracteres, o teto real de
    // uma ferramenta) — o caso em que o histórico passa do limiar de compactação.
    nome: 'investigacao_profunda',
    pedido: 'Monte um dossiê completo do projeto Aurora com tudo o que existe.',
    historico: historicoLongo,
    tamanhoResultado: 20_000,
    limites: { maxTurnos: 14, maxChamadas: 20, orcamentoTokens: 5_000_000 },
    turnos: [
      ...Array.from({ length: 12 }, (_, i) => ({
        chamadas: [{ nome: 'buscar_memoria', entrada: { consulta: `Aurora parte ${i + 1}` } }],
      })),
      { texto: RESPOSTA },
    ],
  },
];

CENARIOS.push({
  // O plano errou: não citou a web. Com a descoberta progressiva, o modelo
  // precisa de um turno a mais para carregar a categoria.
  nome: 'plano_incompleto',
  pedido: 'O que mudou na regulação de drones este mês?',
  tamanhoResultado: 4000,
  plano: ['buscar_memoria'],
  turnos: [{ chamadas: [{ nome: 'buscar_web', entrada: { consulta: 'regulação drones' } }] }, { texto: RESPOSTA }],
  turnosProgressivo: [
    { chamadas: [{ nome: 'carregar_ferramentas', entrada: { categoria: 'web' } }] },
    { chamadas: [{ nome: 'buscar_web', entrada: { consulta: 'regulação drones' } }] },
    { texto: RESPOSTA },
  ],
});

/** BENCH_SEM_COMPACTACAO=1 desliga a compactação (para comparar). */
const SEM_COMPACTACAO = process.env.BENCH_SEM_COMPACTACAO === '1';
/** BENCH_PROGRESSIVAS=1 liga a descoberta progressiva de ferramentas (plano = ferramentas que o cenário usa). */
const PROGRESSIVAS = process.env.BENCH_PROGRESSIVAS === '1';

function respostaDoModelo(t: Turno, n: number): Params {
  if (t.chamadas?.length) {
    return {
      content: t.chamadas.map((c, i) => ({ type: 'tool_use', id: `tu_${n}_${i}`, name: c.nome, input: c.entrada })),
      stop_reason: 'tool_use',
      usage: { input_tokens: 1, output_tokens: 60 * t.chamadas.length },
    };
  }
  return {
    content: [{ type: 'text', text: t.texto ?? '' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: tok(t.texto ?? '') },
  };
}

export interface ResultadoCenario {
  cenario: string;
  chamadasModelo: number;
  execucoesFerramenta: number;
  tokensEntrada: number;
  tokensCacheLeitura: number;
  tokensCacheGravacao: number;
  tokensSaida: number;
  custoUsd: number;
  respostaCorreta: boolean;
}

async function rodarCenario(c: Cenario): Promise<ResultadoCenario> {
  capturados.length = 0;
  const saidas: number[] = [];
  let turnoModelo = 0;
  roteiro = (n) => {
    const turnos = PROGRESSIVAS && c.turnosProgressivo ? c.turnosProgressivo : c.turnos;
    const t = turnos[Math.min(turnoModelo++, turnos.length - 1)];
    const r = respostaDoModelo(t, n);
    const saida = (r.usage as { output_tokens: number }).output_tokens;
    saidas.push(saida);
    // O usage devolvido ao Oracle é o da simulação (com cache), como a API faria.
    const m = simular(capturados, saidas).at(-1)!;
    r.usage = {
      input_tokens: m.entrada - m.lido - m.gravado,
      output_tokens: saida,
      cache_read_input_tokens: m.lido,
      cache_creation_input_tokens: m.gravado,
    };
    return r;
  };
  const { executor, execucoes, setTamanho } = montar();
  setTamanho(c.tamanhoResultado);
  const r: ResultadoExecutor = await executor.executar({
    execucaoId: `bench-${c.nome}`,
    pedido: c.pedido,
    ctx: { user, organizacaoId: null, repositorioId: null },
    plano: `Objetivo: ${c.pedido}\nEtapas: buscar o necessário e responder.`,
    mensagens: mensagensIniciais(c.historico ?? [], c.pedido),
    aoEtapa: () => undefined,
    limites: {
      ...LIMITES_PADRAO,
      ...c.limites,
      ...(SEM_COMPACTACAO ? { limiarCompactacao: Number.POSITIVE_INFINITY } : {}),
      ferramentasProgressivas: PROGRESSIVAS,
    },
    // O que o planejador teria citado: as ferramentas que o cenário usa.
    ferramentasDoPlano: c.plano ?? [...new Set(c.turnos.flatMap((t) => (t.chamadas ?? []).map((x) => x.nome)))],
  });
  const medidas = simular(capturados, saidas);
  const soma = (k: keyof Medida) => medidas.reduce((s, m) => s + m[k], 0);
  const lido = soma('lido');
  const gravado = soma('gravado');
  const entrada = soma('entrada');
  const custo =
    ((entrada - lido - gravado) * PRECO.entrada +
      lido * PRECO.leitura +
      gravado * PRECO.gravacao +
      soma('saida') * PRECO.saida) /
    1e6;
  return {
    cenario: c.nome,
    chamadasModelo: capturados.length,
    execucoesFerramenta: execucoes.length,
    tokensEntrada: entrada,
    tokensCacheLeitura: lido,
    tokensCacheGravacao: gravado,
    tokensSaida: soma('saida'),
    custoUsd: Number(custo.toFixed(6)),
    respostaCorreta: r.tipo === 'resposta' && r.resposta === RESPOSTA,
  };
}

describe('benchmark de eficiência do orquestrador', () => {
  const resultados: ResultadoCenario[] = [];

  it.each(CENARIOS.map((c) => [c.nome, c] as const))('%s chega à resposta final', async (_n, c) => {
    const r = await rodarCenario(c);
    resultados.push(r);
    expect(r.respostaCorreta).toBe(true);
  });

  afterAll(() => {
    // eslint-disable-next-line no-console
    console.table(resultados);
    if (process.env.BENCH_SAIDA) writeFileSync(process.env.BENCH_SAIDA, JSON.stringify(resultados, null, 2));
  });
});
