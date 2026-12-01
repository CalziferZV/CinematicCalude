import { describe, expect, it } from 'vitest';
import { createWorld, stateHash, step, view } from '../src/engine';
import { TelemetryCollector, deepFreeze } from '../src/telemetry';
import { Chronicle, buildContext } from '../src/observer';
import type { DeepReadonly, TelemetrySnapshot } from '../src/telemetry';
import { small } from './helpers';

/**
 * La garantía central del diseño: observar no cambia el universo.
 * Dos mundos con la misma semilla: uno corre solo; el otro corre con toda la
 * cadena de observación (telemetría -> copia estructurada -> congelación ->
 * crónica -> contexto del Cronista). Deben acabar en el mismo estado, bit a bit.
 */
describe('no interferencia del observador', () => {
  it('el estado final es idéntico con y sin observación', () => {
    const ticks = 900;
    const alone = createWorld(small(21));
    for (let t = 0; t < ticks; t++) step(alone);

    const observed = createWorld(small(21));
    const collector = new TelemetryCollector({ runId: 'obs' });
    const chronicle = new Chronicle();
    let contexts = 0;
    for (let t = 0; t < ticks; t++) {
      step(observed);
      collector.observeTick(view(observed));
      if (observed.tick % 30 === 0) {
        const snap = collector.collect(view(observed));
        // Lo que hace el worker y el bridge: copia estructurada + congelación
        const frozen = deepFreeze(structuredClone(snap)) as DeepReadonly<TelemetrySnapshot>;
        chronicle.ingest(frozen);
        const ctx = buildContext(frozen, chronicle);
        if (ctx.length > 0) contexts++;
      }
    }
    expect(contexts).toBe(ticks / 30);
    expect(stateHash(observed)).toBe(stateHash(alone));
  });

  it('un snapshot congelado no se puede modificar', () => {
    const w = createWorld(small(3));
    for (let t = 0; t < 60; t++) step(w);
    const snap = deepFreeze(structuredClone(new TelemetryCollector().collect(view(w))));
    expect(() => {
      (snap as unknown as { tick: number }).tick = 1;
    }).toThrow();
    expect(() => {
      (snap.population as unknown as { alive: number }).alive = 0;
    }).toThrow();
  });

  it('el snapshot no contiene referencias al estado del motor', () => {
    const w = createWorld(small(4));
    for (let t = 0; t < 90; t++) step(w);
    const snap = new TelemetryCollector().collect(view(w));
    const engineObjects = new Set<unknown>([w, w.grid, w.agents, w.counters, ...w.agents]);
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (v === null || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      expect(engineObjects.has(v)).toBe(false);
      for (const k of Object.keys(v as object)) walk((v as Record<string, unknown>)[k]);
    };
    walk(snap);
  });
});
