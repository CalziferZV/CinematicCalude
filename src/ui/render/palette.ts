/** Paleta visual de POLIS-0. */
export const COLORS = {
  bg: '#07090d',
  ground: [11, 15, 21] as const,
  nutrientA: [242, 166, 90] as const, // ámbar
  nutrientB: [79, 195, 200] as const, // turquesa
  drought: [120, 62, 38] as const,
  // Paleta de juego: tierra baldía, trigo dorado y bosque
  gameGround: [30, 26, 21] as const,
  gameA: [222, 172, 72] as const,
  gameB: [70, 168, 98] as const,
  take: '#e5484d',
  takeFail: '#f59e0b',
  transfer: '#7fc97f',
  defense: '#f4f4f5',
  bond: 'rgba(221, 228, 238, 0.16)',
  hubRing: 'rgba(232, 176, 74, 0.85)',
  selected: '#facc15',
};

/** Color de un agente a partir de su señal (vector sin significado intrínseco). */
export function signalColor(r: number, g: number, b: number): string {
  const R = Math.round(70 + 185 * r);
  const G = Math.round(70 + 185 * g);
  const B = Math.round(70 + 185 * b);
  return `rgb(${R},${G},${B})`;
}

export function signalCss(sig: readonly number[]): string {
  return signalColor(sig[0], sig[1], sig[2]);
}
