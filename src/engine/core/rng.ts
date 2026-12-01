/**
 * PCG32 (O'Neill, 2014) implementado con aritmética de 32 bits.
 *
 * El estado de 64 bits se guarda en dos mitades (hi, lo). Todas las
 * operaciones usan enteros de 32 bits, `Math.imul` y desplazamientos,
 * así que la secuencia es idéntica en cualquier motor de JavaScript.
 * Prohibido usar Math.random() dentro de engine/: todo azar sale de aquí.
 */

const MUL_HI = 0x5851f42d;
const MUL_LO = 0x4c957f2d;
const TWO_POW_32 = 4294967296;

/** Multiplica dos enteros sin signo de 32 bits y devuelve los 64 bits [hi, lo]. */
function mul32x32(a: number, b: number, out: Uint32Array): void {
  const a0 = a & 0xffff;
  const a1 = a >>> 16;
  const b0 = b & 0xffff;
  const b1 = b >>> 16;
  const p00 = a0 * b0;
  const p01 = a0 * b1;
  const p10 = a1 * b0;
  const p11 = a1 * b1;
  const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  out[1] = (((mid & 0xffff) << 16) | (p00 & 0xffff)) >>> 0;
  out[0] = (p11 + (p01 >>> 16) + (p10 >>> 16) + (mid >>> 16)) >>> 0;
}

export interface RngState {
  hi: number;
  lo: number;
  incHi: number;
  incLo: number;
}

export class Rng {
  private hi = 0;
  private lo = 0;
  private incHi = 0;
  private incLo = 1;
  private readonly tmp = new Uint32Array(2);
  private spareNormal = 0;
  private hasSpare = false;

  /**
   * @param seed   semilla (entero de 32 bits; se usa también la parte alta si es mayor)
   * @param stream identificador de secuencia: streams distintos son independientes
   */
  constructor(seed: number, stream = 0) {
    this.seed(seed, stream);
  }

  seed(seed: number, stream: number): void {
    // initseq -> inc = (initseq << 1) | 1  (initseq de 64 bits: [streamHi, stream])
    const s = stream >>> 0;
    const sHi = Math.floor(stream / TWO_POW_32) >>> 0;
    this.incHi = ((sHi << 1) | (s >>> 31)) >>> 0;
    this.incLo = ((s << 1) | 1) >>> 0;
    this.hi = 0;
    this.lo = 0;
    this.nextU32();
    // state += initstate
    const seedLo = seed >>> 0;
    const seedHi = Math.floor(seed / TWO_POW_32) >>> 0;
    const lo = (this.lo + seedLo) >>> 0;
    const carry = lo < this.lo ? 1 : 0;
    this.hi = (this.hi + seedHi + carry) >>> 0;
    this.lo = lo;
    this.nextU32();
    this.hasSpare = false;
  }

  /** Siguiente entero sin signo de 32 bits. */
  nextU32(): number {
    const oldHi = this.hi;
    const oldLo = this.lo;

    // state = oldstate * MULT + inc  (mod 2^64)
    mul32x32(oldLo, MUL_LO, this.tmp);
    let hi = (this.tmp[0] + Math.imul(oldHi, MUL_LO) + Math.imul(oldLo, MUL_HI)) >>> 0;
    const lo0 = this.tmp[1];
    const lo = (lo0 + this.incLo) >>> 0;
    const carry = lo < lo0 ? 1 : 0;
    hi = (hi + this.incHi + carry) >>> 0;
    this.hi = hi;
    this.lo = lo;

    // salida: xorshifted = ((old >> 18) ^ old) >> 27 ; rot = old >> 59
    const xHi = oldHi >>> 18;
    const xLo = ((oldLo >>> 18) | (oldHi << 14)) >>> 0;
    const yHi = (xHi ^ oldHi) >>> 0;
    const yLo = (xLo ^ oldLo) >>> 0;
    const xorshifted = ((yLo >>> 27) | (yHi << 5)) >>> 0;
    const rot = oldHi >>> 27;
    return ((xorshifted >>> rot) | (xorshifted << ((32 - rot) & 31))) >>> 0;
  }

  /** Real uniforme en [0, 1) con 53 bits de resolución. */
  float(): number {
    const a = this.nextU32() >>> 5; // 27 bits
    const b = this.nextU32() >>> 6; // 26 bits
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** Real uniforme en [lo, hi). */
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.float();
  }

  /** Entero uniforme en [0, n). */
  int(n: number): number {
    return Math.floor(this.float() * n);
  }

  /** true con probabilidad p. */
  chance(p: number): boolean {
    return this.float() < p;
  }

  /**
   * Normal estándar por el método polar de Marsaglia: solo usa suma,
   * producto, raíz cuadrada (IEEE exacta) y un logaritmo determinista.
   */
  normal(logFn: (x: number) => number): number {
    if (this.hasSpare) {
      this.hasSpare = false;
      return this.spareNormal;
    }
    let u = 0;
    let v = 0;
    let s = 0;
    do {
      u = this.float() * 2 - 1;
      v = this.float() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const m = Math.sqrt((-2 * logFn(s)) / s);
    this.spareNormal = v * m;
    this.hasSpare = true;
    return u * m;
  }

  /** Baraja in situ (Fisher-Yates). */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  getState(): RngState {
    return { hi: this.hi, lo: this.lo, incHi: this.incHi, incLo: this.incLo };
  }
}
