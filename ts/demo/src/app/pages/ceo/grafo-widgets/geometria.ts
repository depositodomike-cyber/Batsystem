import type { Retangulo, Tamanho } from "./tipos";

/** Folga entre o widget e a borda da área do grafo. */
export const MARGEM = 8;

/**
 * Faixa reservada no canto superior direito (Sincronizar, filtros, status).
 * Um widget novo não nasce em cima dela; arrastar para lá continua livre.
 */
export const RESERVA_TOPO_DIREITA: Tamanho = { w: 440, h: 96 };

export function limitar(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, v));
}

/** Mantém o retângulo inteiro dentro da área (encolhendo se não couber). */
export function limitarNaArea(r: Retangulo, area: Tamanho): Retangulo {
  const w = Math.min(r.w, Math.max(120, area.w - MARGEM * 2));
  const h = Math.min(r.h, Math.max(36, area.h - MARGEM * 2));
  return {
    w,
    h,
    x: limitar(r.x, MARGEM, area.w - w - MARGEM),
    y: limitar(r.y, MARGEM, area.h - h - MARGEM),
  };
}

export function areaSobreposta(a: Retangulo, b: Retangulo): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function sobreposicaoTotal(r: Retangulo, outros: Retangulo[]): number {
  return outros.reduce((s, o) => s + areaSobreposta(r, o), 0);
}

function reservaDaArea(area: Tamanho): Retangulo {
  return {
    x: area.w - RESERVA_TOPO_DIREITA.w,
    y: 0,
    w: RESERVA_TOPO_DIREITA.w,
    h: RESERVA_TOPO_DIREITA.h,
  };
}

/**
 * Primeira posição livre para um widget novo: varre a área em passos,
 * de cima para baixo e da esquerda para a direita, fugindo dos widgets
 * existentes e da faixa dos controles do grafo.
 */
export function posicaoLivre(
  tamanho: Tamanho,
  area: Tamanho,
  ocupados: Retangulo[],
): { x: number; y: number } {
  const passo = 24;
  // Folga em volta dos existentes: widgets novos não nascem colados.
  const obstaculos = [
    ...ocupados.map((o) => ({
      x: o.x - MARGEM,
      y: o.y - MARGEM,
      w: o.w + MARGEM * 2,
      h: o.h + MARGEM * 2,
    })),
    reservaDaArea(area),
  ];
  // Sem vaga totalmente livre, fica onde cobre menos — nunca empilha às cegas.
  let melhor: { x: number; y: number } | null = null;
  let menor = Infinity;
  for (let y = MARGEM; y + tamanho.h <= area.h - MARGEM; y += passo) {
    for (let x = MARGEM; x + tamanho.w <= area.w - MARGEM; x += passo) {
      const s = sobreposicaoTotal({ x, y, ...tamanho }, obstaculos);
      if (s === 0) return { x, y };
      if (s < menor) {
        menor = s;
        melhor = { x, y };
      }
    }
  }
  if (melhor) return melhor;
  const r = limitarNaArea({ x: MARGEM, y: MARGEM, ...tamanho }, area);
  return { x: r.x, y: r.y };
}

/**
 * Ao soltar um widget quase em cima de outro (> 60% do menor), desliza para
 * o lado mais próximo que fique livre — evita esconder um widget atrás do
 * outro sem querer. Sobreposição parcial é respeitada (layout livre).
 */
export function evitarEncobrir(
  r: Retangulo,
  outros: Retangulo[],
  area: Tamanho,
): Retangulo {
  let pior: Retangulo | null = null;
  let fracao = 0;
  for (const o of outros) {
    const s = areaSobreposta(r, o);
    const f = s / Math.max(1, Math.min(r.w * r.h, o.w * o.h));
    if (f > fracao) {
      fracao = f;
      pior = o;
    }
  }
  if (!pior || fracao <= 0.6) return r;
  const gap = MARGEM;
  const candidatos: Retangulo[] = [
    { ...r, x: pior.x + pior.w + gap },
    { ...r, x: pior.x - r.w - gap },
    { ...r, y: pior.y + pior.h + gap },
    { ...r, y: pior.y - r.h - gap },
  ].map((c) => limitarNaArea(c, area));
  let melhor = r;
  let menor = sobreposicaoTotal(r, outros);
  for (const c of candidatos) {
    const s = sobreposicaoTotal(c, outros);
    const dist = Math.hypot(c.x - r.x, c.y - r.y);
    const distMelhor = Math.hypot(melhor.x - r.x, melhor.y - r.y);
    if (s < menor || (s === menor && melhor !== r && dist < distMelhor)) {
      melhor = c;
      menor = s;
    }
  }
  return melhor;
}
