import { describe, expect, it } from 'vitest';
import { createWorld, stateHash, stepN, DEFAULT_CONFIG, configHash, mergeConfig } from '../src/engine';
import { small } from './helpers';

describe('determinismo por semilla', () => {
  it('misma semilla y configuración → mismo estado, bit a bit', () => {
    const a = createWorld(small(5));
    const b = createWorld(small(5));
    expect(stateHash(a)).toBe(stateHash(b));
    for (let k = 0; k < 6; k++) {
      stepN(a, 100);
      stepN(b, 100);
      expect(stateHash(a)).toBe(stateHash(b));
    }
    expect(a.agents.length).toBe(b.agents.length);
    expect(a.counters.takes).toBe(b.counters.takes);
  });

  it('semillas distintas → universos distintos', () => {
    const a = createWorld(small(5));
    const b = createWorld(small(6));
    stepN(a, 50);
    stepN(b, 50);
    expect(stateHash(a)).not.toBe(stateHash(b));
  });

  it('la configuración por defecto también es determinista', () => {
    const a = createWorld({ seed: 9 });
    const b = createWorld({ seed: 9 });
    stepN(a, 120);
    stepN(b, 120);
    expect(stateHash(a)).toBe(stateHash(b));
  });

  it('el hash de configuración es estable e independiente del orden de las claves', () => {
    const c1 = mergeConfig(DEFAULT_CONFIG, { seed: 3 });
    const reorder = (v: unknown): unknown => {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as Record<string, unknown>).reverse()) out[k] = reorder((v as Record<string, unknown>)[k]);
      return out;
    };
    const c2 = reorder(c1) as typeof c1;
    expect(Object.keys(c2)[0]).not.toBe(Object.keys(c1)[0]);
    expect(configHash(c1)).toBe(configHash(c2));
    expect(configHash(mergeConfig(DEFAULT_CONFIG, { seed: 4 }))).not.toBe(configHash(c1));
  });
});
