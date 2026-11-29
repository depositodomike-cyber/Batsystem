// Prisma em memória, só com o que os specs do Financeiro usam (where com
// igualdade, in/notIn/not/gte/lte/contains/OR, upsert por chave composta,
// include de `conta`). Não é um ORM: é um dublê para testar regras.
/* eslint-disable @typescript-eslint/no-explicit-any */
let id = 0;
const novoId = () => `id${++id}`;

function comparavel(v: any): any {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function casa(valor: any, cond: any): boolean {
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) {
    return comparavel(valor) === comparavel(cond) || (cond === null && (valor === null || valor === undefined));
  }
  for (const [op, alvo] of Object.entries(cond)) {
    const v = comparavel(valor);
    if (op === 'in' && !(alvo as any[]).map(comparavel).includes(v)) return false;
    if (op === 'notIn' && (alvo as any[]).map(comparavel).includes(v)) return false;
    if (op === 'not' && (typeof alvo === 'object' && alvo !== null ? casa(valor, alvo) : v === comparavel(alvo))) return false;
    if (op === 'gte' && !(v >= comparavel(alvo))) return false;
    if (op === 'lte' && !(v <= comparavel(alvo))) return false;
    if (op === 'equals' && String(valor).toLowerCase() !== String(alvo).toLowerCase()) return false;
    if (op === 'contains' && !String(valor ?? '').toLowerCase().includes(String(alvo).toLowerCase())) return false;
  }
  return true;
}

export function onde(row: any, where: any = {}): boolean {
  for (const [k, cond] of Object.entries(where ?? {})) {
    if (k === 'OR') {
      if (!(cond as any[]).some((w) => onde(row, w))) return false;
      continue;
    }
    if (k === 'AND') {
      if (!(cond as any[]).every((w) => onde(row, w))) return false;
      continue;
    }
    if (!casa(row[k], cond)) return false;
  }
  return true;
}

/** `{ a_b: { a: 1, b: 2 } }` ou `{ id: 'x' }` → filtro simples. */
function chaveUnica(where: any): any {
  const [k, v] = Object.entries(where)[0];
  return typeof v === 'object' && v !== null && !(v instanceof Date) && k.includes('_') ? v : { [k]: v };
}

export class TabelaFalsa {
  linhas: any[] = [];
  constructor(
    private readonly nome: string,
    private readonly banco: BancoFalso,
  ) {}

  private incluir(r: any, include?: any) {
    if (!include) return { ...r };
    const out = { ...r };
    if (include.conta) {
      const conta = this.banco.contaFinanceira.linhas.find((c) => c.id === r.contaId);
      const conexao = conta && this.banco.conexaoFinanceira.linhas.find((c) => c.id === conta.conexaoId);
      out.conta = conta ? { ...conta, conexao: conexao ? { ...conexao } : null } : null;
    }
    if (include.categoria) out.categoria = this.banco.categoriaFinanceira.linhas.find((c) => c.id === r.categoriaId) ?? null;
    if (include._count) out._count = { contas: this.banco.contaFinanceira.linhas.filter((c) => c.conexaoId === r.id).length };
    return out;
  }

  async findMany(a: any = {}) {
    let rs = this.linhas.filter((r) => onde(r, a.where));
    if (a.select?.conta || a.include?.conta) rs = rs.map((r) => this.incluir(r, { conta: true }));
    else rs = rs.map((r) => this.incluir(r, a.include));
    if (a.skip) rs = rs.slice(a.skip);
    if (a.take) rs = rs.slice(0, a.take);
    return rs;
  }
  async findFirst(a: any = {}) {
    return (await this.findMany(a))[0] ?? null;
  }
  async findUnique(a: any) {
    return this.linhas.find((r) => onde(r, chaveUnica(a.where))) ?? null;
  }
  async count(a: any = {}) {
    return this.linhas.filter((r) => onde(r, a.where)).length;
  }
  async create(a: any) {
    const r = { id: novoId(), criadoEm: new Date(), atualizadoEm: new Date(), ...a.data };
    this.linhas.push(r);
    return { ...r };
  }
  async update(a: any) {
    const r = this.linhas.find((x) => onde(x, chaveUnica(a.where)));
    if (!r) throw new Error(`${this.nome}: registro não encontrado`);
    Object.assign(r, a.data, { atualizadoEm: new Date() });
    return { ...r };
  }
  async updateMany(a: any) {
    const rs = this.linhas.filter((x) => onde(x, a.where));
    rs.forEach((r) => Object.assign(r, a.data));
    return { count: rs.length };
  }
  async upsert(a: any) {
    const r = this.linhas.find((x) => onde(x, chaveUnica(a.where)));
    if (r) return this.update({ where: { id: r.id }, data: a.update });
    return this.create({ data: a.create });
  }
  async delete(a: any) {
    const i = this.linhas.findIndex((x) => onde(x, chaveUnica(a.where)));
    const [r] = this.linhas.splice(i, 1);
    return r;
  }
  async deleteMany(a: any = {}) {
    const antes = this.linhas.length;
    this.linhas = this.linhas.filter((x) => !onde(x, a.where));
    return { count: antes - this.linhas.length };
  }
}

export class BancoFalso {
  conexaoFinanceira = new TabelaFalsa('conexao', this);
  contaFinanceira = new TabelaFalsa('conta', this);
  transacaoFinanceira = new TabelaFalsa('transacao', this);
  categoriaFinanceira = new TabelaFalsa('categoria', this);
  regraCategoriaFinanceira = new TabelaFalsa('regra', this);
  recorrenciaFinanceira = new TabelaFalsa('recorrencia', this);
  faturaCartao = new TabelaFalsa('fatura', this);
  investimentoFinanceiro = new TabelaFalsa('investimento', this);
  registroFinanceiro = new TabelaFalsa('registro', this);
  preferenciasFinanceiras = new TabelaFalsa('preferencias', this);
  async $transaction(ops: Promise<unknown>[]) {
    return Promise.all(ops);
  }
}
