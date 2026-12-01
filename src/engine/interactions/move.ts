import type { Agent, WorldConfig } from '../types';
import { InteractionKind } from '../types';
import { dcos, dsin } from '../core/dmath';
import type { Rng } from '../core/rng';
import type { World } from '../world/state';
import { normal } from '../world/state';
import { findEntry, wound } from '../agents/memory';

function clampToWorld(agent: Agent, cfg: WorldConfig): void {
  const w = cfg.world.width;
  const h = cfg.world.height;
  if (agent.x < 0) {
    agent.x = 0;
    agent.heading = Math.PI - agent.heading;
  } else if (agent.x > w) {
    agent.x = w;
    agent.heading = Math.PI - agent.heading;
  }
  if (agent.y < 0) {
    agent.y = 0;
    agent.heading = -agent.heading;
  } else if (agent.y > h) {
    agent.y = h;
    agent.heading = -agent.heading;
  }
}

/** Se desplaza hacia (tx, ty) hasta quedar a `stopAt` de distancia. */
export function moveToward(agent: Agent, tx: number, ty: number, stopAt: number, cfg: WorldConfig): void {
  const dx = tx - agent.x;
  const dy = ty - agent.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= stopAt || d === 0) return;
  const step = Math.min(cfg.body.maxSpeed, d - stopAt);
  agent.x += (dx / d) * step;
  agent.y += (dy / d) * step;
  agent.moved += step;
  clampToWorld(agent, cfg);
}

/** Se aleja de (ox, oy). */
export function moveAway(agent: Agent, ox: number, oy: number, rng: Rng, cfg: WorldConfig): void {
  let dx = agent.x - ox;
  let dy = agent.y - oy;
  let d = Math.sqrt(dx * dx + dy * dy);
  if (d === 0) {
    const a = rng.range(0, Math.PI * 2);
    dx = dcos(a);
    dy = dsin(a);
    d = 1;
  }
  const step = cfg.body.maxSpeed;
  agent.x += (dx / d) * step;
  agent.y += (dy / d) * step;
  agent.moved += step;
  clampToWorld(agent, cfg);
}

/** Paseo con rumbo persistente. */
export function explore(agent: Agent, rng: Rng, cfg: WorldConfig): void {
  agent.heading += normal(rng) * 0.35;
  const step = cfg.body.maxSpeed;
  agent.x += dcos(agent.heading) * step;
  agent.y += dsin(agent.heading) * step;
  agent.moved += step;
  clampToWorld(agent, cfg);
}

/**
 * ATTACH: el agente se compromete durante `duration` ticks a cederle a otro
 * una fracción de lo que recolecte mientras esté cerca de él. Seguirle o no
 * (MOVE_TOWARD) es otra decisión. El otro no queda obligado a nada: el motor
 * no programa ninguna contrapartida.
 */
export function attach(world: World, follower: Agent, target: Agent): void {
  const cfg = world.config;
  if (!target.alive || target === follower) return;
  const isNew = follower.bond.target !== target.id || follower.bond.ticksLeft <= 0;
  // Abandonar un vínculo activo por otro hiere la confianza del abandonado
  if (isNew && follower.bond.ticksLeft > 0) {
    const old = world.byId.get(follower.bond.target);
    if (old && old.alive) {
      const e = findEntry(old, follower.id);
      if (e) wound(e, 0.3, cfg.memory.trustRate);
    }
  }
  follower.bond.target = target.id;
  follower.bond.ticksLeft = cfg.bond.duration;
  if (isNew) {
    world.log.push({
      kind: InteractionKind.ATTACH,
      a: follower.id,
      b: target.id,
      x: follower.x,
      y: follower.y,
      bx: target.x,
      by: target.y,
      amount: 0,
      helpersA: 0,
      helpersB: 0,
      helperIds: [],
    });
  }
}

/** EMIT: acerca la propia señal a la de otro. La señal no significa nada por sí misma. */
export function emit(world: World, agent: Agent, model: Agent): void {
  const cfg = world.config;
  const k = cfg.signal.alignRate;
  for (let c = 0; c < 3; c++) {
    agent.signal[c] += k * (model.signal[c] - agent.signal[c]);
  }
  agent.energy -= cfg.signal.emitCost;
}

/** Deriva aleatoria de la señal (mutación cultural lenta). */
export function driftSignal(agent: Agent, rng: Rng, sigma: number): void {
  for (let c = 0; c < 3; c++) {
    let v = agent.signal[c] + normal(rng) * sigma;
    if (v < 0) v = -v;
    if (v > 1) v = 2 - v;
    agent.signal[c] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
}
