import type { World } from './world/state';

/**
 * Hash FNV-1a de 32 bits sobre los bits exactos del estado del mundo.
 * Dos mundos con la misma semilla y configuración deben dar el mismo hash
 * en cada tick (tests/determinism.test.ts y tests/non-interference.test.ts).
 */
export function stateHash(world: World): string {
  const f = new Float64Array(1);
  const u = new Uint32Array(f.buffer);
  let h = 0x811c9dc5;
  const mixWord = (w: number) => {
    h ^= w & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (w >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (w >>> 16) & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (w >>> 24) & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  const mix = (x: number) => {
    f[0] = x;
    mixWord(u[0]);
    mixWord(u[1]);
  };
  mix(world.tick);
  mix(world.nextId);
  mix(world.agents.length);
  for (const a of world.agents) {
    mix(a.id);
    mix(a.x);
    mix(a.y);
    mix(a.energy);
    mix(a.matter[0]);
    mix(a.matter[1]);
    mix(a.injury);
    mix(a.signal[0]);
    mix(a.signal[1]);
    mix(a.signal[2]);
    mix(a.bond.target);
    mix(a.bond.ticksLeft);
    for (let k = 0; k < a.policy.length; k++) mix(a.policy[k]);
    for (let k = 0; k < a.critic.length; k++) mix(a.critic[k]);
    for (const e of a.memory.entries) {
      mix(e.other);
      mix(e.trust);
      mix(e.fear);
    }
  }
  const g = world.grid;
  for (let i = 0; i < g.n; i++) {
    mix(g.stockA[i]);
    mix(g.stockB[i]);
    mix(g.capA[i]);
    mix(g.capB[i]);
  }
  for (const r of [world.rngLife, world.rngContest, world.rngEco]) {
    const s = r.getState();
    mixWord(s.hi);
    mixWord(s.lo);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
