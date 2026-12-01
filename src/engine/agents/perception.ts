import type { Agent, WorldConfig } from '../types';
import { SLOT_COUNT, Slot } from '../types';
import { clamp, dpow } from '../core/dmath';
import type { World } from '../world/state';
import { bundleValue } from './body';
import { effectiveFear, findEntry } from './memory';
import {
  FEATURE_COUNT,
  F_BEST_GAIN,
  F_BIAS,
  F_BONDED,
  F_CARRIED,
  F_COMPLEMENT,
  F_CROWDING,
  F_ENERGY,
  F_ESTEEM_NEAR,
  F_FEAR,
  F_FOLLOWERS,
  F_FOLLOWS_ME,
  F_GROWTH,
  F_IMBALANCE,
  F_INJURY,
  F_I_FOLLOW,
  F_LOCAL_STOCK,
  F_OTHER_ENERGY,
  F_OTHER_FOLLOWERS,
  F_OTHER_WEALTH,
  F_PREDICTED,
  F_REL_STRENGTH,
  F_SIMILARITY,
  F_THREAT_NEAR,
  F_TRUST,
  F_TRUSTED_NEAR,
  F_WIN_ODDS,
  STATE_FEATURES,
} from './features';

const SQRT3 = 1.7320508075688772;
const PRED_SCALE = 4;
/** Rasgos propios de cada candidato: los 10 relativos al objetivo + la predicción. */
export const CAND_STRIDE = F_PREDICTED - STATE_FEATURES + 1;

export interface DecisionScratch {
  readonly maxCandidates: number;
  neighbors: number[];
  nearest: number[];
  nearestD2: number[];
  count: number;
  readonly slot: Int32Array;
  readonly target: Int32Array; // índice en world.agents, -1 si no aplica
  readonly tx: Float64Array;
  readonly ty: Float64Array;
  readonly feats: Float64Array; // CAND_STRIDE rasgos propios por candidato
  readonly util: Float64Array;
  readonly prob: Float64Array; // probabilidad dentro de su cabeza
  readonly slotN: Int32Array;
  readonly state: Float64Array;
  readonly targetFeats: Float64Array;
  chosenPhysical: number;
  chosenSocial: number;
  /** caché por tick de la cosecha esperada en cada celda */
  harvestA: Float64Array;
  harvestB: Float64Array;
}

export function createScratch(cfg: WorldConfig, cells: number): DecisionScratch {
  const K = cfg.perception.maxCandidates + 3;
  const maxC = 5 + 6 * K;
  return {
    maxCandidates: maxC,
    neighbors: [],
    nearest: [],
    nearestD2: [],
    count: 0,
    slot: new Int32Array(maxC),
    target: new Int32Array(maxC),
    tx: new Float64Array(maxC),
    ty: new Float64Array(maxC),
    feats: new Float64Array(maxC * CAND_STRIDE),
    util: new Float64Array(maxC),
    prob: new Float64Array(maxC),
    slotN: new Int32Array(SLOT_COUNT),
    state: new Float64Array(STATE_FEATURES),
    targetFeats: new Float64Array(FEATURE_COUNT),
    chosenPhysical: 0,
    chosenSocial: 0,
    harvestA: new Float64Array(cells),
    harvestB: new Float64Array(cells),
  };
}

/** Recalcula la cosecha esperada (sin competencia) de cada celda para este tick. */
export function refreshHarvestCache(world: World, s: DecisionScratch): void {
  const g = world.config.gather;
  const grid = world.grid;
  for (let i = 0; i < grid.n; i++) {
    const sA = grid.stockA[i];
    const sB = grid.stockB[i];
    let ha = (g.rate * sA) / (sA + g.halfSaturation);
    let hb = (g.rate * sB) / (sB + g.halfSaturation);
    if (ha > g.maxShareOfStock * sA) ha = g.maxShareOfStock * sA;
    if (hb > g.maxShareOfStock * sB) hb = g.maxShareOfStock * sB;
    s.harvestA[i] = ha;
    s.harvestB[i] = hb;
  }
}

/** Ganancia de bienestar de añadir (ha, hb) a lo que carga el agente. */
export function gainOf(agent: Agent, ha: number, hb: number, cfg: WorldConfig): number {
  const a = agent.matter[0];
  const b = agent.matter[1];
  const room = cfg.body.carryCapacity - a - b;
  const total = ha + hb;
  if (total <= 0 || room <= 0) return 0;
  const k = total > room ? room / total : 1;
  return bundleValue(a + ha * k, b + hb * k, cfg) - bundleValue(a, b, cfg);
}

function isBondedTo(follower: Agent, targetId: number): boolean {
  return follower.bond.target === targetId && follower.bond.ticksLeft > 0;
}

function pushCandidate(s: DecisionScratch, slot: Slot, target: number, tx: number, ty: number, predicted: number, withTarget: boolean): void {
  const c = s.count++;
  s.slot[c] = slot;
  s.target[c] = target;
  s.tx[c] = tx;
  s.ty[c] = ty;
  const base = c * CAND_STRIDE;
  const f = s.feats;
  const tf = s.targetFeats;
  const last = CAND_STRIDE - 1;
  if (withTarget) {
    for (let k = 0; k < last; k++) f[base + k] = tf[STATE_FEATURES + k];
  } else {
    for (let k = 0; k < last; k++) f[base + k] = 0;
  }
  f[base + last] = clamp(predicted / PRED_SCALE, -1, 1);
  s.slotN[slot]++;
}

/** Probabilidad de ganar una contienda con poderes A y D (Tullock). */
export function contestOdds(attack: number, defense: number, gamma: number): number {
  const a = dpow(Math.max(attack, 1e-6), gamma);
  const d = dpow(Math.max(defense, 1e-6), gamma);
  return a / (a + d);
}

/**
 * Construye los pares (acción, objetivo) disponibles en ambas cabezas y sus
 * rasgos de percepción. Lee el estado del tick en curso; no modifica nada.
 */
export function buildCandidates(world: World, agent: Agent, s: DecisionScratch): void {
  const cfg = world.config;
  const agents = world.agents;
  const grid = world.grid;
  const body = cfg.body;
  const per = cfg.perception;
  s.count = 0;
  s.slotN.fill(0);

  // --- Vecindad ---
  const radius = per.radius * agent.genome.perceptionGene;
  world.hash.query(agent.x, agent.y, radius, agent.index, s.neighbors);
  const neighbors = s.neighbors;
  const K = per.maxCandidates;
  const nearest = s.nearest;
  const nearestD2 = s.nearestD2;
  nearest.length = 0;
  nearestD2.length = 0;
  for (let n = 0; n < neighbors.length; n++) {
    const j = neighbors[n];
    const o = agents[j];
    if (!o.alive) continue;
    const dx = o.x - agent.x;
    const dy = o.y - agent.y;
    const d2 = dx * dx + dy * dy;
    if (nearest.length < K) {
      nearest.push(j);
      nearestD2.push(d2);
    } else {
      let far = 0;
      for (let m = 1; m < K; m++) if (nearestD2[m] > nearestD2[far]) far = m;
      if (d2 < nearestD2[far]) {
        nearest[far] = j;
        nearestD2[far] = d2;
      }
    }
  }
  // Atención a individuos destacados (además de los más cercanos):
  // aquel a quien sigue, el más seguido del entorno y aquel en quien más confía.
  let bondedNow = 0;
  if (agent.bond.ticksLeft > 0) {
    const t = world.byId.get(agent.bond.target);
    if (t && t.alive) {
      bondedNow = 1;
      if (nearest.indexOf(t.index) < 0) {
        const dx = t.x - agent.x;
        const dy = t.y - agent.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= radius * radius) {
          nearest.push(t.index);
          nearestD2.push(d2);
        }
      }
    }
  }
  if (per.salientCandidates && neighbors.length > nearest.length) {
    let popular = -1;
    let popularF = 1;
    let trusted = -1;
    let trustedT = 0.2;
    for (let n = 0; n < neighbors.length; n++) {
      const j = neighbors[n];
      const o = agents[j];
      if (!o.alive) continue;
      if (o.followers > popularF) {
        popularF = o.followers;
        popular = j;
      }
      const e = findEntry(agent, o.id);
      if (e && e.trust > trustedT) {
        trustedT = e.trust;
        trusted = j;
      }
    }
    for (const j of [popular, trusted]) {
      if (j < 0 || nearest.indexOf(j) >= 0) continue;
      const o = agents[j];
      const dx = o.x - agent.x;
      const dy = o.y - agent.y;
      nearest.push(j);
      nearestD2.push(dx * dx + dy * dy);
    }
  }

  // --- Rasgos de estado propio ---
  const st = s.state;
  const a = agent.matter[0];
  const b = agent.matter[1];
  const cell = grid.cellIndexAt(agent.x, agent.y);
  const capMax = cfg.ecology.capacityMax;
  const keepFrac = bondedNow ? 1 - cfg.bond.flowFraction : 1;
  const localGain = gainOf(agent, s.harvestA[cell] * keepFrac, s.harvestB[cell] * keepFrac, cfg);

  // Mejor celda percibida (ponderada por lo que el agente necesita).
  // Quien sigue a otro forrajea dentro de su radio: si se ha alejado, la
  // "mejor celda" es volver junto a él.
  const cs = grid.cellSize;
  const span = Math.max(1, Math.round(radius / cs));
  const ccx = cell % grid.cols;
  const ccy = (cell / grid.cols) | 0;
  let bestScore = localGain;
  let bestX = agent.x;
  let bestY = agent.y;
  let bestDist = 0;
  let anchorX = 0;
  let anchorY = 0;
  let anchorR2 = Infinity;
  const restrict = bondedNow === 1 && cfg.bond.restrictForaging;
  if (restrict) {
    const t = world.byId.get(agent.bond.target)!;
    anchorX = t.x;
    anchorY = t.y;
    const kr = cfg.bond.keepRadius;
    anchorR2 = kr * kr * 2.25;
    const lx = t.x - agent.x;
    const ly = t.y - agent.y;
    if (lx * lx + ly * ly > kr * kr) {
      bestScore = -Infinity;
      bestX = t.x;
      bestY = t.y;
      bestDist = Math.sqrt(lx * lx + ly * ly);
    }
  }
  if (bestScore !== -Infinity) {
    for (let dy = -span; dy <= span; dy++) {
      const cy = ccy + dy;
      if (cy < 0 || cy >= grid.rows) continue;
      for (let dx = -span; dx <= span; dx++) {
        const cx = ccx + dx;
        if (cx < 0 || cx >= grid.cols || (dx === 0 && dy === 0)) continue;
        const px = (cx + 0.5) * cs;
        const py = (cy + 0.5) * cs;
        if (restrict) {
          const qx = px - anchorX;
          const qy = py - anchorY;
          if (qx * qx + qy * qy > anchorR2) continue;
        }
        const ci = cy * grid.cols + cx;
        const ex = px - agent.x;
        const ey = py - agent.y;
        const dist = Math.sqrt(ex * ex + ey * ey);
        const score = gainOf(agent, s.harvestA[ci] * keepFrac, s.harvestB[ci] * keepFrac, cfg) - 0.03 * dist;
        if (score > bestScore) {
          bestScore = score;
          bestX = px;
          bestY = py;
          bestDist = dist;
        }
      }
    }
  }

  st[F_BIAS] = 1;
  st[F_ENERGY] = agent.energy / body.maxEnergy;
  st[F_CARRIED] = (a + b) / body.carryCapacity;
  const local = (grid.stockA[cell] + grid.stockB[cell]) / (2 * capMax);
  st[F_LOCAL_STOCK] = local > 1 ? 1 : local;
  st[F_BEST_GAIN] = bestScore === -Infinity ? 1 : clamp((bestScore - localGain) / 1.5, -1, 1);
  st[F_GROWTH] = clamp(grid.growthFactor(cell) - 1, -1, 1);
  st[F_CROWDING] = Math.min(1, neighbors.length / 12);
  st[F_INJURY] = agent.injury;
  st[F_IMBALANCE] = Math.abs(a - b) / (a + b + 1);

  // Estado social percibido
  let trustedNear = 0;
  let esteemNear = 0;
  let threatNear = 0;
  for (let n = 0; n < neighbors.length; n++) {
    const k = agents[neighbors[n]];
    if (!k.alive) continue;
    const mine = findEntry(agent, k.id);
    if (mine) {
      if (mine.trust > 0) trustedNear += mine.trust;
      if (mine.fear > 0) {
        const f = effectiveFear(mine.fear, k.strength, agent.strength, cfg);
        if (f > threatNear) threatNear = f;
      }
    }
    const theirs = findEntry(k, agent.id);
    if (theirs && theirs.trust > 0) esteemNear += theirs.trust;
  }
  st[F_TRUSTED_NEAR] = Math.min(1, trustedNear / 3);
  st[F_ESTEEM_NEAR] = Math.min(1, esteemNear / 3);
  st[F_THREAT_NEAR] = threatNear;
  st[F_BONDED] = bondedNow;
  st[F_FOLLOWERS] = Math.min(1, agent.followers / 6);

  const speed = body.maxSpeed;
  const mv = body.moveCostPerUnit;

  // --- Cabeza física: candidatos sin objetivo ---
  pushCandidate(s, Slot.GATHER, -1, agent.x, agent.y, localGain, false);
  pushCandidate(s, Slot.REST, -1, agent.x, agent.y, body.basalCost * (1 - body.restCostFactor), false);
  if (bestDist > 0) {
    pushCandidate(s, Slot.MOVE_RICHEST, -1, bestX, bestY, -mv * Math.min(speed, bestDist), false);
  }
  pushCandidate(s, Slot.MOVE_EXPLORE, -1, agent.x, agent.y, -mv * speed, false);
  // --- Cabeza social: no hacer nada con nadie ---
  pushCandidate(s, Slot.NONE, -1, agent.x, agent.y, 0, false);

  if (nearest.length === 0) return;

  // Poder propio percibido (aliados visibles: quienes me siguen o a quien sigo)
  const con = cfg.contest;
  const hp = con.helperPowerFactor;
  let ownPower = agent.strength;
  for (let n = 0; n < neighbors.length; n++) {
    const k = agents[neighbors[n]];
    if (!k.alive) continue;
    if (isBondedTo(k, agent.id) || isBondedTo(agent, k.id)) ownPower += k.strength * hp * con.assistScale;
  }

  const total = a + b;
  const deficient = a < b ? 0 : 1;
  const imbalance = st[F_IMBALANCE];
  const valueNow = bundleValue(a, b, cfg);
  const r2Int = per.interactionRadius * per.interactionRadius;
  const rd2 = con.defenseRadius * con.defenseRadius;
  const tf = s.targetFeats;
  const injuryRisk = con.injuryScale * 0.5 * con.injuryEnergyCost;

  for (let m = 0; m < nearest.length; m++) {
    const jIdx = nearest[m];
    const o = agents[jIdx];
    const d2 = nearestD2[m];
    const dist = Math.sqrt(d2);
    const entry = findEntry(agent, o.id);
    const trust = entry ? entry.trust : 0;
    const fear = entry ? effectiveFear(entry.fear, o.strength, agent.strength, cfg) : 0;

    // Defensa estimada del otro: él y quienes visiblemente le acompañan
    let defense = o.strength * (o.resting ? con.restDefenseFactor : 1);
    for (let n = 0; n < neighbors.length; n++) {
      const kIdx = neighbors[n];
      if (kIdx === jIdx) continue;
      const k = agents[kIdx];
      if (!k.alive) continue;
      const ex = k.x - o.x;
      const ey = k.y - o.y;
      if (ex * ex + ey * ey > rd2) continue;
      const tied = isBondedTo(k, o.id) || isBondedTo(o, k.id);
      defense += k.strength * hp * (tied ? 0.8 : 0.2);
    }
    const odds = contestOdds(ownPower, defense, con.contestExponent);

    const om = o.matter;
    const sx = agent.signal[0] - o.signal[0];
    const sy = agent.signal[1] - o.signal[1];
    const sz = agent.signal[2] - o.signal[2];

    tf[F_TRUST] = trust;
    tf[F_FEAR] = fear;
    tf[F_REL_STRENGTH] = (o.strength - agent.strength) / (o.strength + agent.strength + 1e-9);
    tf[F_WIN_ODDS] = odds;
    tf[F_OTHER_WEALTH] = Math.min(1, (om[0] + om[1]) / body.carryCapacity);
    tf[F_SIMILARITY] = 1 - Math.sqrt(sx * sx + sy * sy + sz * sz) / SQRT3;
    tf[F_OTHER_ENERGY] = o.energy / body.maxEnergy;
    tf[F_COMPLEMENT] = Math.min(1, om[deficient] / (0.25 * body.carryCapacity)) * imbalance;
    tf[F_I_FOLLOW] = isBondedTo(agent, o.id) ? 1 : 0;
    tf[F_FOLLOWS_ME] = isBondedTo(o, agent.id) ? 1 : 0;
    tf[F_OTHER_FOLLOWERS] = Math.min(1, o.followers / 8);

    // Cabeza física: acercarse / alejarse
    pushCandidate(s, Slot.MOVE_TOWARD, jIdx, o.x, o.y, -mv * Math.min(speed, Math.max(0, dist - per.interactionRadius * 0.7)), true);
    pushCandidate(s, Slot.MOVE_AWAY, jIdx, o.x, o.y, -mv * speed, true);

    // Cabeza social: vincularse (ceder tau de lo recolectado mientras se esté cerca)
    pushCandidate(s, Slot.ATTACH, jIdx, o.x, o.y, -cfg.bond.flowFraction * localGain, true);
    // Cabeza social: imitar su señal
    pushCandidate(s, Slot.EMIT, jIdx, o.x, o.y, -cfg.signal.emitCost, true);

    if (d2 <= r2Int) {
      // Transferir el nutriente sobrante
      if (total > cfg.transfer.minAmount) {
        const kind = a >= b ? 0 : 1;
        const amt = cfg.transfer.fraction * agent.matter[kind];
        if (amt >= cfg.transfer.minAmount) {
          const after = kind === 0 ? bundleValue(a - amt, b, cfg) : bundleValue(a, b - amt, cfg);
          pushCandidate(s, Slot.TRANSFER, jIdx, o.x, o.y, after - valueNow, true);
        }
      }
      // Tomar por la fuerza (consume el tick: se pierde la recolección)
      const loot = con.lootFraction * (1 - con.deadweightLoss);
      const lootGain = gainOf(agent, om[0] * loot, om[1] * loot, cfg);
      const expected = odds * lootGain - con.strikeCost - (1 - odds) * injuryRisk - localGain;
      pushCandidate(s, Slot.TAKE, jIdx, o.x, o.y, expected, true);
    }
  }
}
