import type {
  Agent,
  AgentId,
  Genome,
  Interaction,
  MatterLedger,
  Shock,
  Vec3,
  WorldConfig,
  WorldCounters,
} from '../types';
import { SLOT_COUNT } from '../types';
import { Rng } from '../core/rng';
import { clamp01, dlog } from '../core/dmath';
import { ResourceGrid } from './resources';
import { SpatialHash } from '../space/spatialHash';
import { FEATURE_COUNT, STATE_FEATURES } from '../agents/features';

export interface World {
  readonly config: WorldConfig;
  tick: number;
  readonly rngLife: Rng; // decisiones, nacimientos, mutaciones
  readonly rngContest: Rng; // contiendas y orden de resolución
  readonly rngEco: Rng; // ecología
  readonly grid: ResourceGrid;
  agents: Agent[]; // vivos, en orden de creación
  readonly byId: Map<AgentId, Agent>;
  nextId: number;
  readonly hash: SpatialHash;
  readonly shocks: Shock[];
  log: Interaction[]; // interacciones del último tick
  readonly counters: WorldCounters;
  readonly ledger: MatterLedger;
}

export const normal = (rng: Rng): number => rng.normal(dlog);

export function makeStats() {
  return {
    given: 0,
    received: 0,
    bondPaid: 0,
    bondReceived: 0,
    takenGain: 0,
    takenLoss: 0,
    gatheredA: 0,
    gatheredB: 0,
    attacks: 0,
    attacksWon: 0,
    helped: 0,
    slotCounts: new Float64Array(SLOT_COUNT),
  };
}

/** Genoma del estado cero: pesos casi nulos, rasgos alrededor de 1. */
export function zeroGenome(config: WorldConfig, rng: Rng): Genome {
  const prior = new Float64Array(SLOT_COUNT * FEATURE_COUNT);
  const s = config.cognition.initialWeightSigma;
  for (let k = 0; k < prior.length; k++) prior[k] = normal(rng) * s;
  return {
    policyPrior: prior,
    strengthGene: 1 + normal(rng) * 0.05,
    helpReflex: clamp01(0.5 + normal(rng) * 0.1),
    perceptionGene: 1 + normal(rng) * 0.05,
    otherRegard: Math.abs(normal(rng)) * 0.01,
  };
}

export function createAgent(
  world: World,
  x: number,
  y: number,
  genome: Genome,
  signal: Vec3,
  generation: number,
  parentId: AgentId,
): Agent {
  const cfg = world.config;
  const agent: Agent = {
    id: world.nextId++,
    index: world.agents.length,
    alive: true,
    generation,
    parentId,
    birthTick: world.tick,
    x,
    y,
    heading: world.rngLife.range(0, Math.PI * 2),
    moved: 0,
    energy: cfg.population.initialEnergy,
    matter: [0, 0],
    injury: 0,
    strength: 0,
    followers: 0,
    genome,
    policy: new Float64Array(genome.policyPrior),
    critic: new Float64Array(STATE_FEATURES),
    trace: new Float64Array(SLOT_COUNT * FEATURE_COUNT),
    prevState: new Float64Array(STATE_FEATURES),
    prevValue: 0,
    wealthMark: 0,
    pendingReward: 0,
    hasPrev: false,
    lastReward: 0,
    rewardEMA: 0,
    slotProbs: new Float64Array(SLOT_COUNT),
    signal,
    bond: { target: -1, ticksLeft: 0 },
    memory: { capacity: cfg.memory.capacity, entries: [] },
    reproCooldown: 0,
    lastSlot: 0,
    lastSocial: 6,
    lastTarget: -1,
    intentTarget: -1,
    intentX: x,
    intentY: y,
    invested: 0,
    selfReward: 0,
    resting: false,
    stats: makeStats(),
  };
  world.agents.push(agent);
  world.byId.set(agent.id, agent);
  return agent;
}

/**
 * Crea un mundo en estado cero absoluto:
 * agentes idénticos salvo ruido mínimo, posiciones uniformes al azar,
 * sin confianza, sin miedo, sin vínculos, señales aleatorias.
 * La única desigualdad inicial es la geografía.
 */
export function createWorld(config: WorldConfig): World {
  const seed = config.seed >>> 0;
  const rngEco = new Rng(seed, 101);
  const world: World = {
    config,
    tick: 0,
    rngLife: new Rng(seed, 202),
    rngContest: new Rng(seed, 303),
    rngEco,
    grid: new ResourceGrid(config, rngEco),
    agents: [],
    byId: new Map(),
    nextId: 0,
    hash: new SpatialHash(config.world.width, config.world.height, config.perception.radius, config.population.max + 16),
    shocks: [],
    log: [],
    counters: {
      births: 0,
      deathsStarvation: 0,
      deathsContest: 0,
      deathsAge: 0,
      transfers: 0,
      transferVolume: 0,
      takes: 0,
      takesWon: 0,
      takeVolume: 0,
      deadweightLost: 0,
      helpEvents: 0,
      helpers: 0,
      bondFlowVolume: 0,
      imitations: 0,
      slotCounts: new Float64Array(SLOT_COUNT),
    },
    ledger: { regenerated: 0, digested: 0, spoiledCarried: 0, groundDecayed: 0, deadweight: 0 },
  };
  const rng = world.rngLife;
  const { width, height } = config.world;
  for (let k = 0; k < config.population.initial; k++) {
    const x = rng.range(0, width);
    const y = rng.range(0, height);
    const signal: Vec3 = [rng.float(), rng.float(), rng.float()];
    const a = createAgent(world, x, y, zeroGenome(config, rng), signal, 0, -1);
    a.energy = config.population.initialEnergy * rng.range(0.8, 1.2);
    a.matter[0] = config.population.initialMatter * rng.range(0.5, 1.5);
    a.matter[1] = config.population.initialMatter * rng.range(0.5, 1.5);
    // edades escalonadas para no sincronizar el envejecimiento
    a.birthTick = -Math.floor(rng.range(0, config.body.maturityAge * 2));
  }
  return world;
}
