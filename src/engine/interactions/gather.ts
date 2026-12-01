import type { Agent } from '../types';
import { dexp } from '../core/dmath';
import type { World } from '../world/state';
import { addMatter, bundleValue } from '../agents/body';
import { findEntry, reinforce, touch } from '../agents/memory';

let demandA = new Float64Array(0);
let demandB = new Float64Array(0);
let marked = new Uint8Array(0);
const touched: number[] = [];
const near: number[] = [];
let gatheringMark = new Uint8Array(0);

/**
 * GATHER: cosecha con saturación de Michaelis-Menten, reparto proporcional
 * cuando varios recolectan en la misma celda, y flujo de vínculo: quien sigue
 * a otro y está cerca de él le cede la fracción tau de lo recolectado.
 */
export function resolveGathers(world: World, gatherers: Agent[]): void {
  const cfg = world.config;
  const grid = world.grid;
  const g = cfg.gather;
  if (demandA.length !== grid.n) {
    demandA = new Float64Array(grid.n);
    demandB = new Float64Array(grid.n);
    marked = new Uint8Array(grid.n);
  }
  touched.length = 0;
  const cells: number[] = new Array(gatherers.length);
  const wantA: number[] = new Array(gatherers.length);
  const wantB: number[] = new Array(gatherers.length);
  for (let n = 0; n < gatherers.length; n++) {
    const ag = gatherers[n];
    const c = grid.cellIndexAt(ag.x, ag.y);
    cells[n] = c;
    const sA = grid.stockA[c];
    const sB = grid.stockB[c];
    const ha = (g.rate * sA) / (sA + g.halfSaturation);
    const hb = (g.rate * sB) / (sB + g.halfSaturation);
    wantA[n] = ha;
    wantB[n] = hb;
    if (marked[c] === 0) {
      marked[c] = 1;
      touched.push(c);
    }
    demandA[c] += ha;
    demandB[c] += hb;
  }
  // Factor de reparto por celda, con el stock previo a cualquier cosecha:
  // entre todos no pueden llevarse más de maxShareOfStock del stock en un tick.
  for (let k = 0; k < touched.length; k++) {
    const c = touched[k];
    const capA = g.maxShareOfStock * grid.stockA[c];
    const capB = g.maxShareOfStock * grid.stockB[c];
    demandA[c] = demandA[c] > capA ? capA / demandA[c] : 1;
    demandB[c] = demandB[c] > capB ? capB / demandB[c] : 1;
  }
  // Quién está recolectando este tick (por índice en world.agents)
  if (gatheringMark.length < world.agents.length) gatheringMark = new Uint8Array(world.agents.length * 2);
  for (let n = 0; n < gatherers.length; n++) gatheringMark[gatherers[n].index] = 1;

  const flowFrac = cfg.bond.flowFraction;
  const flowR2 = cfg.bond.flowRadius * cfg.bond.flowRadius;
  const mem = cfg.memory;
  const coop = g.cooperationBonus;
  const famRate = mem.familiarityRate;
  const famCap = mem.familiarityCap;
  for (let n = 0; n < gatherers.length; n++) {
    const ag = gatherers[n];
    if (!ag.alive) continue;
    const c = cells[n];
    // Sinergia: recolectar junto a otros rinde más si la confianza es mutua
    // (coordinarse exige que ambos se fíen: cuenta min(T_ij, T_ji)).
    let synergy = 1;
    if (coop > 0 || famRate > 0) {
      world.hash.query(ag.x, ag.y, g.cooperationRadius, ag.index, near);
      let partners = 0;
      let familiar = 0;
      for (let m = 0; m < near.length; m++) {
        const k = world.agents[near[m]];
        if (!k.alive || gatheringMark[near[m]] !== 1) continue;
        // Familiaridad: convivir en paz recolectando cerca genera confianza poco a poco
        if (famRate > 0 && familiar < 3) {
          familiar++;
          const fe = touch(ag, k.id, world.tick, k.strength);
          if (fe.trust < famCap && fe.fear < 0.3) {
            fe.trust += famRate * (famCap - fe.trust);
          }
        }
        const mine = findEntry(ag, k.id);
        if (!mine || mine.trust <= 0.1) continue;
        const theirs = findEntry(k, ag.id);
        if (!theirs || theirs.trust <= 0.1) continue;
        partners += mine.trust < theirs.trust ? mine.trust : theirs.trust;
      }
      synergy = 1 + coop * Math.min(1, partners / 3);
    }
    let ha = wantA[n] * demandA[c] * synergy;
    let hb = wantB[n] * demandB[c] * synergy;
    if (ha > grid.stockA[c]) ha = grid.stockA[c];
    if (hb > grid.stockB[c]) hb = grid.stockB[c];
    grid.stockA[c] -= ha;
    grid.stockB[c] -= hb;
    ag.stats.gatheredA += ha;
    ag.stats.gatheredB += hb;

    // Flujo de vínculo
    if (ag.bond.ticksLeft > 0) {
      const t = world.byId.get(ag.bond.target);
      if (t && t.alive) {
        const dx = t.x - ag.x;
        const dy = t.y - ag.y;
        if (dx * dx + dy * dy <= flowR2) {
          const fa2 = ha * flowFrac;
          const fb2 = hb * flowFrac;
          ha -= fa2;
          hb -= fb2;
          const before = bundleValue(t.matter[0], t.matter[1], cfg);
          const kept = addMatter(t, fa2, fb2, grid, cfg);
          const value = bundleValue(t.matter[0], t.matter[1], cfg) - before;
          const e = touch(t, ag.id, world.tick, ag.strength);
          reinforce(e, (1 - dexp(-value / 4)) * mem.flowTrustScale, mem.trustRate);
          e.netFlow += kept;
          const ef = touch(ag, t.id, world.tick, t.strength);
          ef.netFlow -= fa2 + fb2;
          ag.stats.bondPaid += fa2 + fb2;
          t.stats.bondReceived += kept;
          world.counters.bondFlowVolume += fa2 + fb2;
        }
      }
    }
    addMatter(ag, ha, hb, grid, cfg);
  }
  for (let k = 0; k < touched.length; k++) {
    demandA[touched[k]] = 0;
    demandB[touched[k]] = 0;
    marked[touched[k]] = 0;
  }
  for (let n = 0; n < gatherers.length; n++) gatheringMark[gatherers[n].index] = 0;
}
