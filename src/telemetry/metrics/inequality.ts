/** Coeficiente de Gini de valores no negativos (0 = igualdad perfecta). */
export function gini(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const v = values.map((x) => (x > 0 ? x : 0)).sort((a, b) => a - b);
  let cum = 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    cum += v[i];
    weighted += (i + 1) * v[i];
  }
  if (cum === 0) return 0;
  return (2 * weighted) / (n * cum) - (n + 1) / n;
}

/** Proporción del total que acapara la fracción superior `frac` (p. ej. 0.1). */
export function topShare(values: readonly number[], frac: number): number {
  const n = values.length;
  if (n === 0) return 0;
  const v = values.map((x) => (x > 0 ? x : 0)).sort((a, b) => b - a);
  const k = Math.max(1, Math.round(n * frac));
  let top = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    total += v[i];
    if (i < k) top += v[i];
  }
  return total > 0 ? top / total : 0;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const x of values) s += x;
  return s / values.length;
}
