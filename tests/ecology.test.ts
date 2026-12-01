import { describe, expect, it } from 'vitest';
import { createWorld, step } from '../src/engine';
import { small } from './helpers';

/**
 * «La chispa»: la física debe producir presión estacional real (sin colapsar
 * ni saturar). Se comprueba con la física por defecto en un mapa reducido.
 */
describe('presión ambiental (la chispa)', () => {
  it('hay hambre estacional, la población persiste y no se satura', async () => {
    const w = createWorld(small(2));
    const P = w.config.ecology.seasonPeriod;
    const lowGrowth = { deaths: 0 };
    const highGrowth = { deaths: 0 };
    let minPop = Infinity;
    let maxPop = 0;
    let prevStarve = 0;
    for (let t = 0; t < 6 * P; t++) {
      if (t % 200 === 0) await new Promise((r) => setTimeout(r, 0)); // deja respirar al bucle de eventos
      step(w);
      const starve = w.counters.deathsStarvation;
      const d = starve - prevStarve;
      prevStarve = starve;
      if (t > P) {
        // crecimiento medio del mundo en este tick
        let g = 0;
        for (let r = 0; r < w.grid.rows; r++) g += w.grid.rowSeason[r];
        g /= w.grid.rows;
        if (g < 1) lowGrowth.deaths += d;
        else highGrowth.deaths += d;
        minPop = Math.min(minPop, w.agents.length);
        maxPop = Math.max(maxPop, w.agents.length);
      }
    }
    expect(minPop).toBeGreaterThan(30);
    expect(maxPop).toBeLessThan(w.config.population.max);
    expect(lowGrowth.deaths + highGrowth.deaths).toBeGreaterThan(0);
    // la inanición se concentra en la mitad pobre del ciclo (con retardo)
    expect(lowGrowth.deaths).toBeGreaterThan(highGrowth.deaths * 0.8);
  }, 240_000);
});
