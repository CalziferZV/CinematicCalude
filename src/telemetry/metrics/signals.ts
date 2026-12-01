import type { Triple } from '../types';

const BINS = 4;

/**
 * Entropía normalizada de las señales (histograma 4x4x4) y modos dominantes.
 * 1 = señales dispersas al azar; cerca de 0 = todos iguales.
 */
export function signalStats(signals: readonly Triple[]): { entropy: number; modes: { centroid: Triple; share: number }[] } {
  const n = signals.length;
  if (n === 0) return { entropy: 0, modes: [] };
  const total = BINS * BINS * BINS;
  const count = new Float64Array(total);
  const sum = new Float64Array(total * 3);
  for (const s of signals) {
    const b0 = Math.min(BINS - 1, Math.floor(s[0] * BINS));
    const b1 = Math.min(BINS - 1, Math.floor(s[1] * BINS));
    const b2 = Math.min(BINS - 1, Math.floor(s[2] * BINS));
    const b = (b0 * BINS + b1) * BINS + b2;
    count[b]++;
    sum[b * 3] += s[0];
    sum[b * 3 + 1] += s[1];
    sum[b * 3 + 2] += s[2];
  }
  let h = 0;
  const modes: { centroid: Triple; share: number }[] = [];
  for (let b = 0; b < total; b++) {
    if (count[b] === 0) continue;
    const p = count[b] / n;
    h -= p * Math.log(p);
    if (p >= 0.05) {
      modes.push({ centroid: [sum[b * 3] / count[b], sum[b * 3 + 1] / count[b], sum[b * 3 + 2] / count[b]], share: p });
    }
  }
  modes.sort((x, y) => y.share - x.share);
  return { entropy: h / Math.log(Math.min(total, Math.max(2, n))), modes: modes.slice(0, 6) };
}
