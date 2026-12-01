import type { Agent } from '../types';
import type { World } from '../world/state';

const buffer: number[] = [];

/**
 * Testigos de un suceso: agentes vivos que lo perciben (radio de percepción),
 * excluyendo a los implicados. Devuelve como máximo `limit`, en orden del hash.
 */
export function witnessesOf(world: World, x: number, y: number, exclude: Agent[], out: Agent[]): Agent[] {
  out.length = 0;
  const cfg = world.config;
  world.hash.query(x, y, cfg.perception.radius, -1, buffer);
  const limit = cfg.memory.witnessLimit;
  for (let n = 0; n < buffer.length && out.length < limit; n++) {
    const w = world.agents[buffer[n]];
    if (!w || !w.alive) continue;
    let skip = false;
    for (let k = 0; k < exclude.length; k++) {
      if (exclude[k] === w) {
        skip = true;
        break;
      }
    }
    if (!skip) out.push(w);
  }
  return out;
}
