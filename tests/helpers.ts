import type { DeepPartial, WorldConfig } from '../src/engine';

/** Mundo pequeño para tests rápidos (misma física, menos agentes y terreno). */
export const SMALL: DeepPartial<WorldConfig> = {
  world: { width: 240, height: 160, cellSize: 8 },
  population: { initial: 120, max: 600 },
};

export function small(seed: number, extra: DeepPartial<WorldConfig> = {}): DeepPartial<WorldConfig> {
  return { ...SMALL, ...extra, seed, world: { ...SMALL.world!, ...(extra.world ?? {}) }, population: { ...SMALL.population!, ...(extra.population ?? {}) } };
}
