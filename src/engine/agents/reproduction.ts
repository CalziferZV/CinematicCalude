import type { Agent, Genome, Vec3 } from '../types';
import { InteractionKind } from '../types';
import { clamp, clamp01 } from '../core/dmath';
import type { World } from '../world/state';
import { createAgent, normal } from '../world/state';
import { ageHazard, ageOf, wealthOf } from './body';
import { inheritMemory, touch } from './memory';

function mutateGenome(parent: Genome, world: World): Genome {
  const rng = world.rngLife;
  const sigma = world.config.reproduction.mutationSigma;
  const prior = new Float64Array(parent.policyPrior.length);
  for (let k = 0; k < prior.length; k++) prior[k] = parent.policyPrior[k] + normal(rng) * sigma * 0.5;
  return {
    policyPrior: prior,
    strengthGene: clamp(parent.strengthGene + normal(rng) * sigma * 0.6, 0.5, 1.8),
    helpReflex: clamp01(parent.helpReflex + normal(rng) * sigma),
    perceptionGene: clamp(parent.perceptionGene + normal(rng) * sigma * 0.6, 0.7, 1.4),
    otherRegard: clamp(parent.otherRegard + normal(rng) * world.config.reproduction.regardMutation, 0, 1.5),
  };
}

/** Muertes (inanición, lesiones, edad). La materia del muerto cae al suelo. */
export function processDeaths(world: World): void {
  const cfg = world.config;
  const rng = world.rngLife;
  const agents = world.agents;
  let anyDead = false;
  for (let n = 0; n < agents.length; n++) {
    const ag = agents[n];
    let kind: InteractionKind | -1 = -1;
    if (!ag.alive) kind = InteractionKind.DEATH_CONTEST;
    else if (ag.energy <= 0) kind = InteractionKind.DEATH_STARVATION;
    else {
      const h = ageHazard(ag, world.tick, cfg);
      if (h > 0 && rng.float() < h) kind = InteractionKind.DEATH_AGE;
    }
    if (kind === -1) continue;
    anyDead = true;
    ag.alive = false;
    const cell = world.grid.cellIndexAt(ag.x, ag.y);
    world.grid.deposit(cell, Math.max(0, ag.matter[0]), Math.max(0, ag.matter[1]));
    ag.matter[0] = 0;
    ag.matter[1] = 0;
    if (kind === InteractionKind.DEATH_CONTEST) world.counters.deathsContest++;
    else if (kind === InteractionKind.DEATH_STARVATION) world.counters.deathsStarvation++;
    else world.counters.deathsAge++;
    world.log.push({
      kind,
      a: ag.id,
      b: -1,
      x: ag.x,
      y: ag.y,
      bx: ag.x,
      by: ag.y,
      amount: 0,
      helpersA: 0,
      helpersB: 0,
      helperIds: [],
    });
  }
  if (!anyDead) return;
  const alive: Agent[] = [];
  for (let n = 0; n < agents.length; n++) {
    const ag = agents[n];
    if (ag.alive) alive.push(ag);
    else world.byId.delete(ag.id);
  }
  world.agents = alive;
}

/** Nacimientos asexuales con herencia genética, cultural (política) y social (memoria). */
export function processBirths(world: World): void {
  const cfg = world.config;
  const rep = cfg.reproduction;
  const body = cfg.body;
  const rng = world.rngLife;
  const parents = world.agents.slice();
  for (let n = 0; n < parents.length; n++) {
    if (world.agents.length >= cfg.population.max) break;
    const p = parents[n];
    if (!p.alive || p.reproCooldown > 0) continue;
    if (p.energy < rep.energyThreshold * body.maxEnergy) continue;
    if (p.matter[0] + p.matter[1] < rep.matterThreshold) continue;
    if (ageOf(p, world.tick) < body.maturityAge) continue;

    const genome = mutateGenome(p.genome, world);
    const signal: Vec3 = [
      clamp01(p.signal[0] + normal(rng) * cfg.signal.inheritSigma),
      clamp01(p.signal[1] + normal(rng) * cfg.signal.inheritSigma),
      clamp01(p.signal[2] + normal(rng) * cfg.signal.inheritSigma),
    ];
    const x = clamp(p.x + normal(rng) * 1.5, 0, cfg.world.width);
    const y = clamp(p.y + normal(rng) * 1.5, 0, cfg.world.height);
    const child = createAgent(world, x, y, genome, signal, p.generation + 1, p.id);

    // Política inicial: mezcla del prior genético y lo aprendido por el progenitor
    const mu = rep.policyInheritance;
    for (let k = 0; k < child.policy.length; k++) {
      child.policy[k] = (1 - mu) * genome.policyPrior[k] + mu * p.policy[k];
    }
    child.critic.set(p.critic);

    const wealthBefore = wealthOf(p, cfg);
    const e = p.energy;
    child.energy = e * rep.childEnergyFraction;
    p.energy = e * (1 - rep.childEnergyFraction - rep.birthOverhead);
    const ma = p.matter[0] * rep.matterShare;
    const mb = p.matter[1] * rep.matterShare;
    p.matter[0] -= ma;
    p.matter[1] -= mb;
    child.matter[0] = ma;
    child.matter[1] = mb;
    p.reproCooldown = rep.cooldown;
    p.invested += wealthBefore - wealthOf(p, cfg);

    // Memoria heredada y vínculo de parentesco
    inheritMemory(child, p, rep.memoryInheritance, world.tick);
    const kin = cfg.memory.kinTrust;
    if (kin > 0) {
      touch(child, p.id, world.tick, p.strength).trust = kin;
      touch(p, child.id, world.tick, 0.1).trust = kin;
    }

    world.counters.births++;
    world.log.push({
      kind: InteractionKind.BIRTH,
      a: child.id,
      b: p.id,
      x: child.x,
      y: child.y,
      bx: p.x,
      by: p.y,
      amount: 0,
      helpersA: 0,
      helpersB: 0,
      helperIds: [],
    });
  }
}
