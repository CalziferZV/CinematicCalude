import { describe, expect, it } from 'vitest';
import { analyzeBonds, detectCommunities, gini, signalStats, topShare, TelemetryCollector } from '../src/telemetry';
import { createWorld, step, view } from '../src/engine';
import { small } from './helpers';

describe('desigualdad', () => {
  it('Gini y cuota superior en casos conocidos', () => {
    expect(gini([1, 1, 1, 1])).toBeCloseTo(0, 12);
    expect(gini([0, 0, 0, 10])).toBeCloseTo(0.75, 12);
    expect(gini([1, 2, 3, 4])).toBeCloseTo(0.25, 12);
    expect(topShare([1, 1, 1, 1, 1, 1, 1, 1, 1, 91], 0.1)).toBeCloseTo(0.91, 12);
  });
});

describe('grafo de vínculos', () => {
  it('estrella: un nodo con todos los seguidores, centralización 1, sin ciclos', () => {
    const ids = [0, 1, 2, 3, 4];
    const t = new Map([[1, 0], [2, 0], [3, 0], [4, 0]]);
    const a = analyzeBonds(ids, t);
    expect(a.followers.get(0)!.length).toBe(4);
    expect(a.degreeCentralization).toBeCloseTo(1, 12);
    expect(a.flowHierarchy).toBe(1);
    expect(a.maxDepth).toBe(1);
    expect(a.subtree.get(0)).toBe(4);
  });

  it('una cadena no es jerarquía; un árbol de dos niveles sí', () => {
    const chain = analyzeBonds([0, 1, 2, 3], new Map([[1, 0], [2, 1], [3, 2]]));
    expect(chain.maxDepth).toBe(0);
    // 0 <- {1, 2}; 1 <- {3, 4}; 2 <- {5, 6}
    const tree = analyzeBonds([0, 1, 2, 3, 4, 5, 6], new Map([[1, 0], [2, 0], [3, 1], [4, 1], [5, 2], [6, 2]]));
    expect(tree.maxDepth).toBe(2);
    expect(tree.subtree.get(0)).toBe(6);
  });

  it('detecta ciclos (vínculos mutuos) y baja la jerarquía de flujo', () => {
    const a = analyzeBonds([0, 1, 2], new Map([[0, 1], [1, 0], [2, 0]]));
    expect(a.inCycle.has(0) && a.inCycle.has(1)).toBe(true);
    expect(a.mutualPairs).toBe(1);
    expect(a.flowHierarchy).toBeCloseTo(1 / 3, 12);
  });
});

describe('comunidades', () => {
  it('separa dos cliques unidas por un puente débil', () => {
    const edges = [];
    for (const [a, b] of [[0, 1], [0, 2], [1, 2], [3, 4], [3, 5], [4, 5]]) edges.push({ a, b, w: 1 });
    edges.push({ a: 2, b: 3, w: 0.1 });
    const c = detectCommunities(6, edges);
    expect(c.labels[0]).toBe(c.labels[1]);
    expect(c.labels[1]).toBe(c.labels[2]);
    expect(c.labels[3]).toBe(c.labels[4]);
    expect(c.labels[0]).not.toBe(c.labels[3]);
    expect(c.modularity).toBeGreaterThan(0.3);
  });
});

describe('señales', () => {
  it('entropía 0 si todos iguales, alta si dispersas', () => {
    expect(signalStats(Array.from({ length: 50 }, () => [0.5, 0.5, 0.5] as [number, number, number])).entropy).toBeCloseTo(0, 12);
    const spread: [number, number, number][] = [];
    for (let i = 0; i < 64; i++) spread.push([((i >> 4) & 3) / 4 + 0.1, ((i >> 2) & 3) / 4 + 0.1, (i & 3) / 4 + 0.1]);
    expect(signalStats(spread).entropy).toBeCloseTo(1, 6);
  });
});

describe('colector de telemetría', () => {
  it('produce snapshots coherentes y series crecientes', () => {
    const w = createWorld(small(8));
    const c = new TelemetryCollector({ runId: 't' });
    let last = c.collect(view(w));
    for (let t = 0; t < 600; t++) {
      step(w);
      c.observeTick(view(w));
      if (w.tick % 30 === 0) last = c.collect(view(w));
    }
    expect(last.population.alive).toBe(w.agents.length);
    expect(last.tick).toBe(600);
    expect(last.series.length).toBeGreaterThan(5);
    expect(last.economy.giniWealth).toBeGreaterThanOrEqual(0);
    expect(last.economy.giniWealth).toBeLessThanOrEqual(1);
    const heads = ['GATHER', 'REST', 'MOVE_RICHEST', 'MOVE_EXPLORE', 'MOVE_TOWARD', 'MOVE_AWAY'].reduce((s, k) => s + last.cognition.actionShare[k], 0);
    expect(heads).toBeCloseTo(1, 6);
    expect(last.structure.bondedFraction).toBeGreaterThanOrEqual(0);
    expect(last.structure.bondedFraction).toBeLessThanOrEqual(1);
    expect(last.structure.bondPersistence).toBeGreaterThanOrEqual(0);
    expect(last.structure.bondPersistence).toBeLessThanOrEqual(1);
  });
});
