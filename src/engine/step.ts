import type { Agent } from './types';
import { Slot } from './types';
import type { World } from './world/state';
import { ageOf, computeStrength, digest, metabolize, spoil, wealthOf } from './agents/body';
import { buildCandidates, createScratch, refreshHarvestCache, type DecisionScratch } from './agents/perception';
import { choose, learn } from './agents/cognition';
import { decayMemory, pruneMemory } from './agents/memory';
import { imitate } from './agents/culture';
import { processBirths, processDeaths } from './agents/reproduction';
import { resolveTransfer } from './interactions/transfer';
import { resolveTake } from './interactions/take';
import { attach, driftSignal, emit, explore, moveAway, moveToward } from './interactions/move';
import { resolveGathers } from './interactions/gather';

interface Intent {
  agent: Agent;
  physical: Slot;
  physTarget: Agent | null;
  tx: number;
  ty: number;
  social: Slot;
  socialTarget: Agent | null;
}

const scratchByWorld = new WeakMap<World, DecisionScratch>();

/**
 * Avanza el mundo un tick. Fases (orden fijo):
 *  1. preparar: fuerza, seguidores, índices, spatial hash, caché de cosecha
 *  2. percibir, aprender del tick anterior y decidir (lee el estado en t)
 *  3. interacciones sociales: TRANSFER, TAKE, ATTACH, EMIT (orden barajado)
 *  4. movimiento físico (TAKE consume el tick)
 *  5. recolección y flujos de vínculo
 *  6. cuerpo: digestión, metabolismo, pudrición, curación, vínculos, deriva de señal
 *  7. vida: muertes y nacimientos
 *  8. ecología
 *  9. memoria, recompensa e imitación
 */
export function step(world: World): void {
  const cfg = world.config;
  let scratch = scratchByWorld.get(world);
  if (!scratch) {
    scratch = createScratch(cfg, world.grid.n);
    scratchByWorld.set(world, scratch);
  }
  world.log = [];
  const tick = world.tick;
  const agents = world.agents;
  const n = agents.length;

  // 1. Preparar
  for (let i = 0; i < n; i++) {
    const a = agents[i];
    a.index = i;
    a.moved = 0;
    a.resting = false;
    a.followers = 0;
    a.invested = 0;
    a.strength = computeStrength(a, tick, cfg);
  }
  for (let i = 0; i < n; i++) {
    const a = agents[i];
    if (a.bond.ticksLeft <= 0) continue;
    const t = world.byId.get(a.bond.target);
    if (t && t.alive) t.followers++;
  }
  world.hash.rebuild(
    n,
    (i) => agents[i].x,
    (i) => agents[i].y,
  );
  refreshHarvestCache(world, scratch);

  // 2. Decidir (cada agente delibera cada `decisionInterval` ticks; entre medias continúa)
  const intents: Intent[] = new Array(n);
  const rng = world.rngLife;
  const interval = cfg.cognition.decisionInterval;
  for (let i = 0; i < n; i++) {
    const a = agents[i];
    const deliberates = !a.hasPrev || (tick + a.id) % interval === 0;
    if (!deliberates) {
      const t = a.intentTarget >= 0 ? world.byId.get(a.intentTarget) : undefined;
      intents[i] = {
        agent: a,
        physical: a.lastSlot,
        physTarget: t && t.alive ? t : null,
        tx: a.intentX,
        ty: a.intentY,
        social: Slot.NONE,
        socialTarget: null,
      };
      continue;
    }
    buildCandidates(world, a, scratch);
    const value = learn(a, scratch.state, cfg);
    choose(a, scratch, cfg, rng);
    a.prevState.set(scratch.state);
    a.prevValue = value;
    a.pendingReward = 0;
    a.hasPrev = true;
    const c0 = scratch.chosenPhysical;
    const c1 = scratch.chosenSocial;
    const p = scratch.slot[c0] as Slot;
    const so = scratch.slot[c1] as Slot;
    const pt = scratch.target[c0];
    const stg = scratch.target[c1];
    intents[i] = {
      agent: a,
      physical: p,
      physTarget: pt >= 0 ? agents[pt] : null,
      tx: scratch.tx[c0],
      ty: scratch.ty[c0],
      social: so,
      socialTarget: stg >= 0 ? agents[stg] : null,
    };
    a.lastSlot = p;
    a.lastSocial = so;
    a.intentTarget = pt >= 0 ? agents[pt].id : -1;
    a.intentX = scratch.tx[c0];
    a.intentY = scratch.ty[c0];
    a.lastTarget = stg >= 0 ? agents[stg].id : pt >= 0 ? agents[pt].id : -1;
    a.stats.slotCounts[p]++;
    a.stats.slotCounts[so]++;
    world.counters.slotCounts[p]++;
    world.counters.slotCounts[so]++;
  }

  // 3. Interacciones sociales en orden barajado
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (intents[i].social !== Slot.NONE) order.push(i);
  world.rngContest.shuffle(order);
  for (let k = 0; k < order.length; k++) {
    const it = intents[order[k]];
    const a = it.agent;
    const t = it.socialTarget;
    if (!a.alive || !t || !t.alive) continue;
    switch (it.social) {
      case Slot.TRANSFER:
        resolveTransfer(world, a, t);
        break;
      case Slot.TAKE:
        resolveTake(world, a, t);
        break;
      case Slot.ATTACH:
        attach(world, a, t);
        break;
      case Slot.EMIT:
        emit(world, a, t);
        break;
      default:
        break;
    }
  }

  // 4. Movimiento físico (una pelea consume el tick)
  const gatherers: Agent[] = [];
  for (let i = 0; i < n; i++) {
    const it = intents[i];
    const a = it.agent;
    if (!a.alive || it.social === Slot.TAKE) continue;
    switch (it.physical) {
      case Slot.GATHER:
        gatherers.push(a);
        break;
      case Slot.REST:
        a.resting = true;
        break;
      case Slot.MOVE_RICHEST:
        moveToward(a, it.tx, it.ty, 0.5, cfg);
        break;
      case Slot.MOVE_EXPLORE:
        explore(a, rng, cfg);
        break;
      case Slot.MOVE_TOWARD:
        if (it.physTarget && it.physTarget.alive) {
          moveToward(a, it.physTarget.x, it.physTarget.y, cfg.perception.interactionRadius * 0.7, cfg);
        }
        break;
      case Slot.MOVE_AWAY:
        if (it.physTarget) moveAway(a, it.physTarget.x, it.physTarget.y, rng, cfg);
        break;
      default:
        break;
    }
  }

  // 5. Recolección y flujos de vínculo
  resolveGathers(world, gatherers);

  // 6. Cuerpo
  const body = cfg.body;
  const driftNow = tick % cfg.signal.driftEvery === 0;
  for (let i = 0; i < n; i++) {
    const a = agents[i];
    if (!a.alive) continue;
    digest(a, cfg, world.ledger);
    metabolize(a, cfg);
    spoil(a, cfg, world.ledger);
    if (a.injury > 0) a.injury = Math.max(0, a.injury - body.injuryHealRate);
    if (a.reproCooldown > 0) a.reproCooldown--;
    if (a.bond.ticksLeft > 0) {
      a.bond.ticksLeft--;
      if (a.bond.ticksLeft === 0) a.bond.target = -1;
    }
    if (driftNow) driftSignal(a, rng, cfg.signal.driftSigma);
  }

  // 7. Vida
  processDeaths(world);
  processBirths(world);

  // 8. Ecología
  world.grid.step(tick, world.shocks, world.rngEco, world.ledger);

  // 9. Memoria, recompensa e imitación
  const live = world.agents;
  const prune = tick % 100 === 0;
  const isAlive = (id: number) => world.byId.has(id);
  // Recompensa del tick: cambio de bienestar físico propio. La inversión en
  // descendencia no se vive como pérdida.
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    const w = wealthOf(a, cfg);
    a.selfReward = a.hasPrev ? w - a.wealthMark + a.invested : 0;
    a.wealthMark = w;
  }
  // Término social: cada agente pondera (con su gen rho, que parte de ~0)
  // el bienestar de aquellos en quienes confía.
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    decayMemory(a, cfg);
    if (prune) pruneMemory(a, isAlive);
    if (a.hasPrev) {
      let r = a.selfReward;
      const rho = a.genome.otherRegard;
      if (rho > 0.001) {
        let social = 0;
        const entries = a.memory.entries;
        for (let k = 0; k < entries.length; k++) {
          const e = entries[k];
          if (e.trust <= 0.05) continue;
          const o = world.byId.get(e.other);
          if (o && o.alive) social += e.trust * o.selfReward;
        }
        r += rho * social;
      }
      a.lastReward = r;
      a.pendingReward += r;
      a.rewardEMA += 0.01 * (a.selfReward - a.rewardEMA);
    }
    if (ageOf(a, tick) > 0) imitate(world, a, agents);
  }

  world.tick = tick + 1;
}

/** Ejecuta n ticks. */
export function stepN(world: World, count: number): void {
  for (let k = 0; k < count; k++) step(world);
}
