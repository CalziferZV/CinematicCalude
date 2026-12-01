import { Rng } from './rng';

/**
 * Ruido de gradiente 2D (tipo Perlin) con tabla de permutación sembrada.
 * Solo aritmética básica: determinista en cualquier motor.
 */
export class Noise2D {
  private readonly perm = new Uint8Array(512);
  private readonly gx = new Float64Array(256);
  private readonly gy = new Float64Array(256);

  constructor(rng: Rng) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = rng.int(i + 1);
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    // 16 direcciones fijas (sin trigonometría): vectores de un octógono doble
    const dirs: Array<[number, number]> = [
      [1, 0], [0.9238795325112867, 0.3826834323650898], [0.7071067811865476, 0.7071067811865476],
      [0.3826834323650898, 0.9238795325112867], [0, 1], [-0.3826834323650898, 0.9238795325112867],
      [-0.7071067811865476, 0.7071067811865476], [-0.9238795325112867, 0.3826834323650898],
      [-1, 0], [-0.9238795325112867, -0.3826834323650898], [-0.7071067811865476, -0.7071067811865476],
      [-0.3826834323650898, -0.9238795325112867], [0, -1], [0.3826834323650898, -0.9238795325112867],
      [0.7071067811865476, -0.7071067811865476], [0.9238795325112867, -0.3826834323650898],
    ];
    for (let i = 0; i < 256; i++) {
      const d = dirs[i & 15];
      this.gx[i] = d[0];
      this.gy[i] = d[1];
    }
  }

  private static fade(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  /** Ruido en aproximadamente [-1, 1]. */
  sample(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const p = this.perm;
    const aa = p[p[X] + Y];
    const ab = p[p[X] + Y + 1];
    const ba = p[p[X + 1] + Y];
    const bb = p[p[X + 1] + Y + 1];
    const d00 = this.gx[aa] * xf + this.gy[aa] * yf;
    const d10 = this.gx[ba] * (xf - 1) + this.gy[ba] * yf;
    const d01 = this.gx[ab] * xf + this.gy[ab] * (yf - 1);
    const d11 = this.gx[bb] * (xf - 1) + this.gy[bb] * (yf - 1);
    const u = Noise2D.fade(xf);
    const v = Noise2D.fade(yf);
    const x1 = d00 + u * (d10 - d00);
    const x2 = d01 + u * (d11 - d01);
    return (x1 + v * (x2 - x1)) * 1.4142135623730951;
  }

  /** Movimiento browniano fraccional normalizado a [0, 1]. */
  fbm(x: number, y: number, octaves: number): number {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.sample(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    const v = sum / norm; // ~[-1, 1]
    const n = 0.5 + 0.5 * v;
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }
}
