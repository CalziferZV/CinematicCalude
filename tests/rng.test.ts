import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/core/rng';
import { dexp, dlog, dsin, dcos, dpow, sigmoid } from '../src/engine/core/dmath';

describe('PCG32', () => {
  it('reproduce el vector de referencia de pcg32 (semilla 42, secuencia 54)', () => {
    const r = new Rng(42, 54);
    const out = Array.from({ length: 6 }, () => r.nextU32().toString(16).padStart(8, '0'));
    expect(out).toEqual(['a15c02b7', '7b47f409', 'ba1d3330', '83d2f293', 'bfa4784b', 'cbed606e']);
  });

  it('float() está en [0, 1) y streams distintos divergen', () => {
    const a = new Rng(7, 1);
    const b = new Rng(7, 2);
    let same = 0;
    for (let i = 0; i < 1000; i++) {
      const x = a.float();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      if (x === b.float()) same++;
    }
    expect(same).toBe(0);
  });

  it('la normal tiene media ~0 y varianza ~1', () => {
    const r = new Rng(3, 9);
    let s = 0;
    let s2 = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const z = r.normal(dlog);
      s += z;
      s2 += z * z;
    }
    expect(Math.abs(s / n)).toBeLessThan(0.03);
    expect(Math.abs(s2 / n - 1)).toBeLessThan(0.05);
  });
});

describe('matemática determinista', () => {
  it('coincide con Math.* hasta ~1e-14', () => {
    const r = new Rng(11, 5);
    for (let i = 0; i < 5000; i++) {
      const x = r.range(-40, 40);
      expect(Math.abs(dexp(x) - Math.exp(x)) / Math.exp(x)).toBeLessThan(1e-14);
      const y = r.range(1e-8, 1e8);
      expect(Math.abs(dlog(y) - Math.log(y))).toBeLessThan(1e-13 * Math.max(1, Math.abs(Math.log(y))));
      const z = r.range(-1e4, 1e4);
      expect(Math.abs(dsin(z) - Math.sin(z))).toBeLessThan(1e-12);
      expect(Math.abs(dcos(z) - Math.cos(z))).toBeLessThan(1e-12);
      const a = r.range(0.01, 20);
      const b = r.range(-3, 3);
      expect(Math.abs(dpow(a, b) - Math.pow(a, b)) / Math.pow(a, b)).toBeLessThan(1e-13);
    }
    expect(sigmoid(0)).toBe(0.5);
    expect(dpow(4, 1.5)).toBe(8);
  });
});
