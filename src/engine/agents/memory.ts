import type { Agent, AgentId, MemoryEntry, Tick, WorldConfig } from '../types';
import { dexp, sigmoid } from '../core/dmath';

/**
 * Memoria episódica de capacidad limitada.
 * - trust: integrador con fugas de los resultados de interactuar con el otro.
 *   Resultado positivo: T += r·x·(1 - T). Negativo: T -= r·x·(1 + T).
 *   Sin interacciones, decae hacia 0: la confianza necesita mantenimiento.
 * - fear: se aprende al sufrir o presenciar daño, ponderado por la fuerza relativa.
 */

export function findEntry(agent: Agent, other: AgentId): MemoryEntry | undefined {
  const entries = agent.memory.entries;
  for (let k = 0; k < entries.length; k++) if (entries[k].other === other) return entries[k];
  return undefined;
}

export function trustOf(agent: Agent, other: AgentId): number {
  const e = findEntry(agent, other);
  return e ? e.trust : 0;
}

export function fearOf(agent: Agent, other: AgentId): number {
  const e = findEntry(agent, other);
  return e ? e.fear : 0;
}

/**
 * Miedo efectivo: el miedo recordado se modula por la fuerza percibida ahora.
 * Si el temido se debilita, el miedo que inspira se evapora aunque se recuerde.
 */
export function effectiveFear(fear: number, otherStrength: number, ownStrength: number, cfg: WorldConfig): number {
  if (fear <= 0) return 0;
  const ratio = otherStrength / (ownStrength > 0.01 ? ownStrength : 0.01);
  const v = fear * 2 * sigmoid(cfg.memory.fearPerceptionGain * (ratio - 1));
  return v > 1 ? 1 : v;
}

function salience(e: MemoryEntry, tick: Tick): number {
  const recency = dexp(-(tick - e.lastSeen) / 400);
  return (e.trust < 0 ? -e.trust : e.trust) + e.fear + 0.3 * recency + 0.05 * Math.min(1, Math.abs(e.netFlow) / 20);
}

/** Devuelve la entrada del otro, creándola (y desalojando la menos saliente) si hace falta. */
export function touch(agent: Agent, other: AgentId, tick: Tick, otherStrength: number): MemoryEntry {
  const entries = agent.memory.entries;
  let e = findEntry(agent, other);
  if (e) {
    e.lastSeen = tick;
    e.lastStrength = otherStrength;
    return e;
  }
  e = { other, trust: 0, fear: 0, netFlow: 0, lastStrength: otherStrength, lastSeen: tick };
  if (entries.length < agent.memory.capacity) {
    entries.push(e);
    return e;
  }
  let worst = 0;
  let worstS = Infinity;
  for (let k = 0; k < entries.length; k++) {
    const s = salience(entries[k], tick);
    if (s < worstS) {
      worstS = s;
      worst = k;
    }
  }
  entries[worst] = e;
  return e;
}

/** Resultado positivo de magnitud x en [0,1]. */
export function reinforce(e: MemoryEntry, x: number, rate: number): void {
  if (x <= 0) return;
  e.trust += rate * x * (1 - e.trust);
  if (e.trust > 1) e.trust = 1;
}

/** Resultado negativo (daño) de magnitud x en [0,1]. */
export function wound(e: MemoryEntry, x: number, rate: number): void {
  if (x <= 0) return;
  e.trust -= rate * x * (1 + e.trust);
  if (e.trust < -1) e.trust = -1;
}

/** Aprendizaje de miedo, más intenso cuanto más fuerte es el otro respecto a uno. */
export function frighten(e: MemoryEntry, x: number, rate: number, strengthRatio: number): void {
  if (x <= 0) return;
  const w = strengthRatio > 2 ? 2 : strengthRatio < 0.25 ? 0.25 : strengthRatio;
  e.fear += rate * x * w * (1 - e.fear);
  if (e.fear > 1) e.fear = 1;
}

/** Decaimiento por tick de toda la memoria. */
export function decayMemory(agent: Agent, cfg: WorldConfig): void {
  const fT = 1 - cfg.memory.trustDecay;
  const fF = 1 - cfg.memory.fearDecay;
  const entries = agent.memory.entries;
  for (let k = 0; k < entries.length; k++) {
    const e = entries[k];
    e.trust *= fT;
    e.fear *= fF;
    e.netFlow *= 0.999;
  }
}

/** Elimina recuerdos de agentes muertos (los muertos no vuelven). */
export function pruneMemory(agent: Agent, isAlive: (id: AgentId) => boolean): void {
  const entries = agent.memory.entries;
  let w = 0;
  for (let k = 0; k < entries.length; k++) {
    if (isAlive(entries[k].other)) entries[w++] = entries[k];
  }
  entries.length = w;
}

/** Herencia parcial de memoria al nacer (beta_m): permite linajes con aliados heredados. */
export function inheritMemory(child: Agent, parent: Agent, beta: number, tick: Tick): void {
  if (beta <= 0) return;
  const src = parent.memory.entries;
  for (let k = 0; k < src.length && child.memory.entries.length < child.memory.capacity - 1; k++) {
    const p = src[k];
    if (p.other === child.id) continue;
    child.memory.entries.push({
      other: p.other,
      trust: p.trust * beta,
      fear: p.fear * beta,
      netFlow: 0,
      lastStrength: p.lastStrength,
      lastSeen: tick,
    });
  }
}
