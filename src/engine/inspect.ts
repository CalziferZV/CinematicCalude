import type { AgentId, Vec3 } from './types';
import { SLOT_COUNT, SLOT_NAMES } from './types';
import type { World } from './world/state';
import { ageOf, wealthOf } from './agents/body';

export interface AgentInspection {
  id: AgentId;
  generation: number;
  parentId: AgentId;
  age: number;
  x: number;
  y: number;
  energy: number;
  matter: [number, number];
  wealth: number;
  injury: number;
  strength: number;
  helpReflex: number;
  signal: Vec3;
  bondTarget: AgentId;
  bondTicksLeft: number;
  followers: AgentId[];
  lastAction: string;
  lastTarget: AgentId;
  propensities: { slot: string; p: number }[];
  memory: { other: AgentId; trust: number; fear: number; netFlow: number; alive: boolean }[];
  stats: {
    given: number;
    received: number;
    bondPaid: number;
    bondReceived: number;
    takenGain: number;
    takenLoss: number;
    attacks: number;
    attacksWon: number;
    helped: number;
  };
}

/** Copia plana (sin referencias al estado) de un agente, para el inspector de la UI. */
export function inspectAgent(world: World, id: AgentId): AgentInspection | null {
  const a = world.byId.get(id);
  if (!a || !a.alive) return null;
  const cfg = world.config;
  const followers: AgentId[] = [];
  for (const o of world.agents) {
    if (o.alive && o.bond.target === a.id && o.bond.ticksLeft > 0) followers.push(o.id);
  }
  const propensities: { slot: string; p: number }[] = [];
  for (let k = 0; k < SLOT_COUNT; k++) propensities.push({ slot: SLOT_NAMES[k], p: a.slotProbs[k] });
  return {
    id: a.id,
    generation: a.generation,
    parentId: a.parentId,
    age: ageOf(a, world.tick),
    x: a.x,
    y: a.y,
    energy: a.energy,
    matter: [a.matter[0], a.matter[1]],
    wealth: wealthOf(a, cfg),
    injury: a.injury,
    strength: a.strength,
    helpReflex: a.genome.helpReflex,
    signal: [a.signal[0], a.signal[1], a.signal[2]],
    bondTarget: a.bond.ticksLeft > 0 ? a.bond.target : -1,
    bondTicksLeft: a.bond.ticksLeft,
    followers,
    lastAction: SLOT_NAMES[a.lastSlot],
    lastTarget: a.lastTarget,
    propensities,
    memory: a.memory.entries
      .map((e) => ({ other: e.other, trust: e.trust, fear: e.fear, netFlow: e.netFlow, alive: world.byId.has(e.other) }))
      .sort((x, y) => Math.abs(y.trust) + y.fear - (Math.abs(x.trust) + x.fear)),
    stats: {
      given: a.stats.given,
      received: a.stats.received,
      bondPaid: a.stats.bondPaid,
      bondReceived: a.stats.bondReceived,
      takenGain: a.stats.takenGain,
      takenLoss: a.stats.takenLoss,
      attacks: a.stats.attacks,
      attacksWon: a.stats.attacksWon,
      helped: a.stats.helped,
    },
  };
}
