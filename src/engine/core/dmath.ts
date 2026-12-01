/**
 * Matemática trascendente determinista.
 *
 * El estándar de JavaScript no obliga a que Math.exp, Math.log, Math.sin o
 * Math.pow den el mismo bit en todos los motores (V8, SpiderMonkey,
 * JavaScriptCore). Para que una semilla produzca el mismo universo en
 * Chrome, Firefox, Safari y Node, el motor usa estas versiones, construidas
 * solo con +, -, *, / y Math.sqrt (que el IEEE 754 exige correctamente
 * redondeadas) y manipulación directa de bits.
 */

const LN2_HI = 0.6931471803691238;
const LN2_LO = 1.9082149292705877e-10;
const INV_LN2 = 1.4426950408889634;
const SQRT2 = 1.4142135623730951;

const PIO2_1 = 1.5707963267341256; // primeros 33 bits de pi/2
const PIO2_1T = 6.077100506506192e-11; // pi/2 - PIO2_1
const INV_PIO2 = 0.6366197723675814;

const buf = new ArrayBuffer(8);
const f64 = new Float64Array(buf);
const u32 = new Uint32Array(buf);
// Detecta el orden de bytes una sola vez (en la práctica siempre little-endian).
f64[0] = 1;
const HI = u32[1] === 0x3ff00000 ? 1 : 0;
const LO = 1 - HI;

/** 2^k exacto para k entero en [-1022, 1023]. */
function pow2i(k: number): number {
  u32[LO] = 0;
  u32[HI] = ((k + 1023) << 20) >>> 0;
  return f64[0];
}

/** m * 2^k sin pasar por Math.pow. */
export function ldexp(m: number, k: number): number {
  while (k > 1023) {
    m *= pow2i(1023);
    k -= 1023;
  }
  while (k < -1022) {
    m *= pow2i(-1022);
    k += 1022;
  }
  return m * pow2i(k);
}

// Coeficientes 1/n! y tabla de potencias de dos (construidos con operaciones exactas)
const INV_FACT = new Float64Array(15);
INV_FACT[0] = 1;
for (let n = 1; n < 15; n++) INV_FACT[n] = INV_FACT[n - 1] / n;
const C1 = INV_FACT[1], C2 = INV_FACT[2], C3 = INV_FACT[3], C4 = INV_FACT[4], C5 = INV_FACT[5];
const C6 = INV_FACT[6], C7 = INV_FACT[7], C8 = INV_FACT[8], C9 = INV_FACT[9], C10 = INV_FACT[10];
const C11 = INV_FACT[11], C12 = INV_FACT[12], C13 = INV_FACT[13], C14 = INV_FACT[14];
const POW2 = new Float64Array(2046);
for (let k = -1022; k <= 1023; k++) POW2[k + 1022] = pow2i(k);

/** e^x determinista. Error relativo < 1e-15 en el rango útil. */
export function dexp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709.78) return Infinity;
  if (x < -745) return 0;
  const k = Math.round(x * INV_LN2);
  const r = x - k * LN2_HI - k * LN2_LO; // |r| <= 0.3466
  // Taylor hasta r^14 por Horner (término residual < 2e-17)
  const p =
    1 +
    r * (C1 + r * (C2 + r * (C3 + r * (C4 + r * (C5 + r * (C6 + r * (C7 + r * (C8 + r * (C9 + r * (C10 + r * (C11 + r * (C12 + r * (C13 + r * C14)))))))))))));
  if (k >= -1022 && k <= 1023) return p * POW2[k + 1022];
  return ldexp(p, k);
}

/** ln(x) determinista para x > 0. */
export function dlog(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let e = 0;
  // Normaliza subnormales
  if (x < 2.2250738585072014e-308) {
    x *= 18014398509481984; // 2^54
    e -= 54;
  }
  f64[0] = x;
  const hi = u32[HI];
  e += ((hi >>> 20) & 0x7ff) - 1023;
  u32[HI] = (hi & 0x000fffff) | 0x3ff00000;
  let m = f64[0]; // m en [1, 2)
  if (m > SQRT2) {
    m *= 0.5;
    e += 1;
  }
  // ln(m) = 2 atanh(f), f = (m-1)/(m+1), |f| <= 0.1716
  const f = (m - 1) / (m + 1);
  const s = f * f;
  let term = f;
  let sum = f;
  for (let n = 3; n <= 25; n += 2) {
    term *= s;
    sum += term / n;
  }
  return e * LN2_HI + (e * LN2_LO + 2 * sum);
}

function sinPoly(r: number): number {
  const r2 = r * r;
  let term = r;
  let sum = r;
  for (let n = 1; n <= 9; n++) {
    term *= -r2 / ((2 * n) * (2 * n + 1));
    sum += term;
  }
  return sum;
}

function cosPoly(r: number): number {
  const r2 = r * r;
  let term = 1;
  let sum = 1;
  for (let n = 1; n <= 9; n++) {
    term *= -r2 / ((2 * n - 1) * (2 * n));
    sum += term;
  }
  return sum;
}

/** Reduce x a r en [-pi/4, pi/4] y devuelve el cuadrante en `quadrant`. */
function reduce(x: number): { r: number; q: number } {
  const k = Math.round(x * INV_PIO2);
  const r = x - k * PIO2_1 - k * PIO2_1T;
  const q = ((k % 4) + 4) % 4;
  return { r, q };
}

/** sin(x) determinista (precisión ~1e-15 para |x| < 1e6). */
export function dsin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const { r, q } = reduce(x);
  switch (q) {
    case 0:
      return sinPoly(r);
    case 1:
      return cosPoly(r);
    case 2:
      return -sinPoly(r);
    default:
      return -cosPoly(r);
  }
}

/** cos(x) determinista. */
export function dcos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const { r, q } = reduce(x);
  switch (q) {
    case 0:
      return cosPoly(r);
    case 1:
      return -sinPoly(r);
    case 2:
      return -cosPoly(r);
    default:
      return sinPoly(r);
  }
}

/** a^b determinista para a >= 0. */
export function dpow(a: number, b: number): number {
  if (a === 0) return b === 0 ? 1 : 0;
  if (a < 0) return NaN;
  if (b === 0) return 1;
  if (b === 1) return a;
  if (b === 2) return a * a;
  if (b === 0.5) return Math.sqrt(a);
  if (b === 1.5) return a * Math.sqrt(a);
  return dexp(b * dlog(a));
}

/** Sigmoide logística determinista. */
export function sigmoid(x: number): number {
  if (x >= 0) {
    const z = dexp(-x);
    return 1 / (1 + z);
  }
  const z = dexp(x);
  return z / (1 + z);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export const TAU = 6.283185307179586;
