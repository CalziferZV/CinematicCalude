import { describe, expect, it } from 'vitest';
import { createWorld, stepN, type World } from '../src/engine';
import { small } from './helpers';

function totalMatter(w: World): number {
  let carried = 0;
  for (const a of w.agents) carried += a.matter[0] + a.matter[1];
  return w.grid.totalStock() + carried;
}

describe('conservación de la materia', () => {
  it('stock + carga = inicial + regenerado − digerido − podrido − destruido', () => {
    const w = createWorld(small(13));
    const start = totalMatter(w);
    stepN(w, 1200);
    const L = w.ledger;
    const expected = start + L.regenerated - L.digested - L.spoiledCarried - L.groundDecayed - L.deadweight;
    const actual = totalMatter(w);
    expect(Math.abs(actual - expected) / Math.max(1, expected)).toBeLessThan(1e-9);
    expect(L.digested).toBeGreaterThan(0);
    expect(L.regenerated).toBeGreaterThan(0);
  });
});
