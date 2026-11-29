// Utilidades puras do motor financeiro: dinheiro em centavos, datas no fuso
// do titular e normalização de descrições bancárias.

export const FUSO_PADRAO = 'America/Sao_Paulo';
export const DIA_MS = 86_400_000;

/** Reais (string/number/Decimal) → centavos inteiros, sem erro de float. */
export function paraCentavos(v: { toString(): string } | number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const s = typeof v === 'number' ? v.toFixed(2) : String(v);
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s.trim());
  if (!m) {
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  const sinal = m[1] ? -1 : 1;
  const inteiro = Number(m[2] || '0');
  const frac = (m[3] || '').padEnd(3, '0');
  // Arredondamento meio-para-cima na terceira casa.
  const cent = Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
  return sinal * (inteiro * 100 + cent);
}

/** Centavos → string decimal "123.45" (para gravar em Decimal). */
export function centavosParaDecimal(c: number): string {
  const neg = c < 0;
  const abs = Math.abs(Math.round(c));
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Centavos → reais (number com 2 casas) para a resposta da API. */
export function centavosParaReais(c: number): number {
  return Math.round(c) / 100;
}

/** "YYYY-MM-DD" do instante no fuso do titular. */
export function diaLocal(d: Date, fuso = FUSO_PADRAO): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** "YYYY-MM" do instante no fuso do titular. */
export function mesLocal(d: Date, fuso = FUSO_PADRAO): string {
  return diaLocal(d, fuso).slice(0, 7);
}

/** Mês anterior de "YYYY-MM". */
export function mesAnterior(mes: string, n = 1): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) - n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

const GENERICAS = new Set([
  'compra', 'compras', 'pix', 'enviado', 'enviada', 'recebido', 'recebida', 'pag', 'pagto', 'pgto',
  'pagamento', 'cartao', 'debito', 'credito', 'deb', 'cred', 'ted', 'doc', 'transf', 'transferencia',
  'em', 'de', 'da', 'do', 'no', 'na', 'para', 'p', 'com', 'int', 'internacional', 'nacional', 'parc',
  'parcela', 'elo', 'visa', 'master', 'mastercard', 'online', 'br', 'bra', 'sao', 'paulo', 'sp', 'rj',
]);

/** Minúsculas, sem acento, sem dígitos nem pontuação, espaços únicos. */
export function normalizarDescricao(s: string): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chave de agrupamento (recorrência e regras aprendidas): a descrição
 * normalizada sem palavras genéricas de extrato, até 3 termos. Ex.:
 * "PIX ENVIADO 12/03 NETFLIX.COM" → "netflix".
 */
export function chaveDescricao(normalizada: string): string {
  const termos = normalizada.split(' ').filter((t) => t.length > 1 && !GENERICAS.has(t));
  return termos.slice(0, 3).join(' ');
}

export function mediana(xs: number[]): number {
  if (!xs.length) return 0;
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

export function desvioPadrao(xs: number[]): number {
  if (xs.length < 2) return 0;
  const media = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - media) ** 2, 0) / xs.length);
}
