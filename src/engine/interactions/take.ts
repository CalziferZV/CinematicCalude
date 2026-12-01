import type { Agent, AgentId } from '../types';
import { InteractionKind } from '../types';
import { dexp, sigmoid } from '../core/dmath';
import type { World } from '../world/state';
import { addMatter, bundleValue } from '../agents/body';
import { effectiveFear, findEntry, frighten, reinforce, touch, trustOf, wound } from '../agents/memory';
import { contestOdds } from '../agents/perception';
import { witnessesOf } from './witness';

const nearby: number[] = [];
const defenders: Agent[] = [];
const assistants: Agent[] = [];
const bystanders: Agent[] = [];
const witnesses: Agent[] = [];

/**
 * TAKE: contienda física (función de Tullock) con reflejo de ayuda.
 *
 *   A = S_i u_i + sum(apoyos) ;  D = S_j u_j + sum(defensores)
 *   P(gana i) = A^g / (A^g + D^g)
 *
 * Quien confía en la víctima tiende a defenderla; quien confía en el agresor
 * (y no en la víctima) tiende a apoyarle. Nadie "decide" defender: es un
 * reflejo cuya intensidad (helpReflex) es heredable y está sujeta a selección.
 * Robar destruye parte de lo robado (pérdida irrecuperable eta_w).
 */
export function resolveTake(world: World, attacker: Agent, victim: Agent): boolean {
  if (!attacker.alive || !victim.alive) return false;
  const cfg = world.config;
  const con = cfg.contest;
  const mem = cfg.memory;
  const rng = world.rngContest;
  const tick = world.tick;
  const dx = victim.x - attacker.x;
  const dy = victim.y - attacker.y;
  const reach = cfg.perception.interactionRadius * 1.25;
  if (dx * dx + dy * dy > reach * reach) return false;

  attacker.energy -= con.strikeCost;
  attacker.stats.attacks++;

  // --- Reflejo de ayuda ---
  defenders.length = 0;
  assistants.length = 0;
  bystanders.length = 0;
  world.hash.query(victim.x, victim.y, con.defenseRadius, -1, nearby);
  for (let n = 0; n < nearby.length; n++) {
    const k = world.agents[nearby[n]];
    if (!k || !k.alive || k === attacker || k === victim) continue;
    if (k.energy < con.minHelperEnergy) {
      bystanders.push(k);
      continue;
    }
    const tkv = trustOf(k, victim.id);
    const tka = trustOf(k, attacker.id);
    const ek = findEntry(k, attacker.id);
    const fearA = ek ? effectiveFear(ek.fear, attacker.strength, k.strength, cfg) : 0;
    const d = k.genome.helpReflex;
    if (tkv > con.defenseTrustThreshold && defenders.length < con.maxHelpers) {
      if (rng.float() < d * sigmoid(con.defenseSharpness * (tkv - tka - fearA))) {
        defenders.push(k);
        continue;
      }
    } else if (tka > con.defenseTrustThreshold && assistants.length < con.maxHelpers) {
      if (rng.float() < d * con.assistScale * sigmoid(con.defenseSharpness * (tka - tkv - 0.3))) {
        assistants.push(k);
        continue;
      }
    }
    bystanders.push(k);
  }

  // --- Contienda ---
  const luck = () => rng.range(1 - con.luckSpread, 1 + con.luckSpread);
  let A = attacker.strength * luck();
  for (let k = 0; k < assistants.length; k++) A += assistants[k].strength * luck() * con.helperPowerFactor;
  let D = victim.strength * luck() * (victim.resting ? con.restDefenseFactor : 1);
  for (let k = 0; k < defenders.length; k++) D += defenders[k].strength * luck() * con.helperPowerFactor;
  const P = contestOdds(A, D, con.contestExponent);
  const win = rng.float() < P;
  const share = A / (A + D);

  let amount = 0;
  let harm: number;
  if (win) {
    const before = bundleValue(victim.matter[0], victim.matter[1], cfg);
    const la = victim.matter[0] * con.lootFraction;
    const lb = victim.matter[1] * con.lootFraction;
    victim.matter[0] -= la;
    victim.matter[1] -= lb;
    amount = la + lb;
    const keep = 1 - con.deadweightLoss;
    const kept = addMatter(attacker, la * keep, lb * keep, world.grid, cfg);
    world.ledger.deadweight += amount * con.deadweightLoss;
    world.counters.deadweightLost += amount * con.deadweightLoss;
    const lossValue = before - bundleValue(victim.matter[0], victim.matter[1], cfg);
    harm = 0.25 + 0.75 * (1 - dexp(-lossValue / 8));
    hurt(victim, con.injuryScale * share, con.injuryEnergyCost);
    for (let k = 0; k < defenders.length; k++) hurt(defenders[k], (con.injuryScale * 0.5 * share) / defenders.length, con.injuryEnergyCost);
    attacker.stats.attacksWon++;
    attacker.stats.takenGain += kept;
    victim.stats.takenLoss += amount;
    world.counters.takesWon++;
    world.counters.takeVolume += amount;
  } else {
    harm = 0.25;
    hurt(attacker, con.injuryScale * (1 - share), con.injuryEnergyCost);
    for (let k = 0; k < assistants.length; k++) hurt(assistants[k], (con.injuryScale * 0.5 * (1 - share)) / assistants.length, con.injuryEnergyCost);
  }
  for (let k = 0; k < defenders.length; k++) {
    defenders[k].energy -= con.defenseCost;
    defenders[k].stats.helped++;
  }
  for (let k = 0; k < assistants.length; k++) {
    assistants[k].energy -= con.defenseCost;
    assistants[k].stats.helped++;
  }

  // --- Memoria ---
  const sRatio = (x: Agent, y: Agent) => x.strength / Math.max(0.01, y.strength);
  const ev = touch(victim, attacker.id, tick, attacker.strength);
  wound(ev, harm, mem.trustRate);
  frighten(ev, harm, mem.fearRate, sRatio(attacker, victim));
  for (let k = 0; k < assistants.length; k++) {
    const as = assistants[k];
    const e = touch(victim, as.id, tick, as.strength);
    wound(e, harm * 0.7, mem.trustRate);
    frighten(e, harm * 0.5, mem.fearRate, sRatio(as, victim));
    reinforce(touch(attacker, as.id, tick, as.strength), 1, mem.trustRate);
  }
  for (let k = 0; k < defenders.length; k++) {
    const df = defenders[k];
    reinforce(touch(victim, df.id, tick, df.strength), 1, mem.trustRate);
    const e = touch(df, attacker.id, tick, attacker.strength);
    wound(e, 0.6, mem.trustRate);
    if (win) frighten(e, 0.5 * harm, mem.fearRate, sRatio(attacker, df));
  }
  if (!win) {
    const ea = touch(attacker, victim.id, tick, victim.strength);
    frighten(ea, 0.6, mem.fearRate, D / Math.max(0.01, A));
    wound(ea, 0.2, mem.trustRate);
    for (let k = 0; k < defenders.length; k++) {
      const df = defenders[k];
      const e = touch(attacker, df.id, tick, df.strength);
      frighten(e, 0.5, mem.fearRate, sRatio(df, attacker));
      wound(e, 0.4, mem.trustRate);
    }
  }
  // Error de predicción: quien la víctima esperaba que la ayudase y no lo hizo
  for (let k = 0; k < bystanders.length; k++) {
    const b = bystanders[k];
    const e = findEntry(victim, b.id);
    if (e && e.trust > 0.25) {
      e.trust -= mem.disappointment * mem.trustRate * e.trust * harm;
    }
  }
  // Testigos: reputación del agresor
  witnessesOf(world, victim.x, victim.y, [attacker, victim], witnesses);
  for (let k = 0; k < witnesses.length; k++) {
    const w = witnesses[k];
    if (defenders.indexOf(w) >= 0 || assistants.indexOf(w) >= 0) continue;
    const tv = trustOf(w, victim.id);
    const e = touch(w, attacker.id, tick, attacker.strength);
    wound(e, mem.witnessWeight * harm * (0.5 + 0.5 * Math.max(0, tv)), mem.trustRate);
    frighten(e, mem.witnessWeight * harm * (win ? 1 : 0.3), mem.fearRate, sRatio(attacker, w));
  }

  // --- Vínculos rotos por la agresión ---
  if (victim.bond.target === attacker.id && victim.bond.ticksLeft > 0) {
    victim.bond.target = -1;
    victim.bond.ticksLeft = 0;
    world.log.push(logEntry(InteractionKind.DETACH_BETRAYAL, victim, attacker, 0, 0, 0, []));
  }
  if (attacker.bond.target === victim.id && attacker.bond.ticksLeft > 0) {
    attacker.bond.target = -1;
    attacker.bond.ticksLeft = 0;
    world.log.push(logEntry(InteractionKind.DETACH_BETRAYAL, attacker, victim, 0, 0, 0, []));
  }

  // --- Muertes por lesiones (se procesan en la fase de vida) ---
  const markDead = (x: Agent) => {
    if (x.injury >= 1) {
      x.injury = 1;
      x.alive = false;
    }
  };
  markDead(victim);
  markDead(attacker);
  for (let k = 0; k < defenders.length; k++) markDead(defenders[k]);
  for (let k = 0; k < assistants.length; k++) markDead(assistants[k]);

  world.counters.takes++;
  if (defenders.length + assistants.length > 0) {
    world.counters.helpEvents++;
    world.counters.helpers += defenders.length + assistants.length;
  }
  const ids: AgentId[] = [];
  for (let k = 0; k < defenders.length; k++) ids.push(defenders[k].id);
  world.log.push(
    logEntry(win ? InteractionKind.TAKE_WIN : InteractionKind.TAKE_FAIL, attacker, victim, amount, assistants.length, defenders.length, ids),
  );
  return win;
}

/** Lesión: reduce la fuerza (sana lentamente) y cuesta energía de inmediato. */
function hurt(x: Agent, amount: number, energyCost: number): void {
  x.injury += amount;
  x.energy -= amount * energyCost;
}

function logEntry(kind: InteractionKind, a: Agent, b: Agent, amount: number, helpersA: number, helpersB: number, helperIds: AgentId[]) {
  return { kind, a: a.id, b: b.id, x: a.x, y: a.y, bx: b.x, by: b.y, amount, helpersA, helpersB, helperIds };
}
