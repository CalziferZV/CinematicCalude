import type { Agent } from '../types';
import { sigmoid } from '../core/dmath';
import type { World } from '../world/state';
import { wealthOf } from './body';

const buffer: number[] = [];

/**
 * Imitación sesgada por éxito (aprendizaje social): de vez en cuando el agente
 * observa a un vecino al azar y, con probabilidad creciente según lo mejor que
 * parezca irle (bienestar visible), mezcla su política con la del vecino.
 * Así pueden surgir normas: políticas compartidas que nadie dictó.
 */
export function imitate(world: World, agent: Agent, pool: readonly Agent[]): void {
  const cfg = world.config;
  const cul = cfg.culture;
  if ((world.tick + agent.id) % cul.imitationPeriod !== 0) return;
  const rng = world.rngLife;
  if (rng.float() >= cul.imitationProb) return;
  world.hash.query(agent.x, agent.y, cfg.perception.radius, agent.index, buffer);
  if (buffer.length === 0) return;
  // `pool` es el array que indexó el spatial hash al inicio del tick
  const model = pool[buffer[rng.int(buffer.length)]];
  if (!model || !model.alive || model === agent) return;
  const diff = (wealthOf(model, cfg) - wealthOf(agent, cfg)) / cfg.body.maxEnergy;
  if (rng.float() >= sigmoid(cul.successSharpness * diff)) return;
  const k = cul.imitationBlend;
  const w = agent.policy;
  const m = model.policy;
  for (let i = 0; i < w.length; i++) w[i] += k * (m[i] - w[i]);
  const cv = agent.critic;
  const cm = model.critic;
  for (let i = 0; i < cv.length; i++) cv[i] += k * (cm[i] - cv[i]);
  agent.trace.fill(0);
  world.counters.imitations++;
}
