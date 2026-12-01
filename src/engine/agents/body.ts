import type { Agent, MatterLedger, WorldConfig } from '../types';
import { dexp } from '../core/dmath';
import type { ResourceGrid } from '../world/resources';

/**
 * Valor energético potencial de un paquete de nutrientes:
 * los pares equilibrados rinden eta_d por unidad; el exceso de un solo
 * nutriente rinde q0 * eta_d. V(a,b) = eta * (2 min(a,b) + q0 |a - b|).
 */
export function bundleValue(a: number, b: number, cfg: WorldConfig): number {
  const eta = cfg.body.digestEfficiency;
  const q0 = cfg.body.monoDietEfficiency;
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  return eta * (2 * lo + q0 * (hi - lo));
}

/** Bienestar físico: energía + energía potencial de lo que carga. */
export function wealthOf(agent: Agent, cfg: WorldConfig): number {
  return agent.energy + bundleValue(agent.matter[0], agent.matter[1], cfg);
}

export function ageOf(agent: Agent, tick: number): number {
  return tick - agent.birthTick;
}

/** Fuerza física derivada del cuerpo: no existe ningún rango social. */
export function computeStrength(agent: Agent, tick: number, cfg: WorldConfig): number {
  const b = cfg.body;
  const age = ageOf(agent, tick);
  let s = agent.genome.strengthGene * Math.sqrt(Math.max(0, agent.energy) / b.maxEnergy) * (1 - agent.injury);
  if (b.wealthStrength > 0) {
    const carried = (agent.matter[0] + agent.matter[1]) / b.carryCapacity;
    s *= 1 + b.wealthStrength * (carried > 1 ? 1 : carried);
  }
  if (age < b.maturityAge) s *= 0.4 + (0.6 * Math.max(0, age)) / b.maturityAge;
  else if (age > b.senescenceAge) s *= dexp(-(age - b.senescenceAge) / b.senescenceScale);
  return s > 0.01 ? s : 0.01;
}

/**
 * Añade materia respetando la capacidad de carga; el desborde cae al suelo
 * de la celda actual. Devuelve la cantidad realmente retenida.
 */
export function addMatter(agent: Agent, a: number, b: number, grid: ResourceGrid, cfg: WorldConfig): number {
  const room = cfg.body.carryCapacity - agent.matter[0] - agent.matter[1];
  const total = a + b;
  if (total <= 0) return 0;
  if (total <= room) {
    agent.matter[0] += a;
    agent.matter[1] += b;
    return total;
  }
  const keep = room > 0 ? room / total : 0;
  const ka = a * keep;
  const kb = b * keep;
  agent.matter[0] += ka;
  agent.matter[1] += kb;
  grid.deposit(grid.cellIndexAt(agent.x, agent.y), a - ka, b - kb);
  return ka + kb;
}

/** Digestión: primero pares equilibrados (eficiencia plena), luego el exceso (q0). */
export function digest(agent: Agent, cfg: WorldConfig, ledger: MatterLedger): void {
  const b = cfg.body;
  let need = b.maxEnergy - agent.energy;
  if (need <= 0) return;
  const eta = b.digestEfficiency;
  let budget = b.digestRate;
  let ma = agent.matter[0];
  let mb = agent.matter[1];
  // pares equilibrados
  let p = Math.min(ma, mb, budget / 2, need / (2 * eta));
  if (p > 0) {
    ma -= p;
    mb -= p;
    agent.energy += 2 * p * eta;
    need -= 2 * p * eta;
    budget -= 2 * p;
    ledger.digested += 2 * p;
  }
  // exceso de un solo nutriente
  if (budget > 0 && need > 0) {
    const effMono = eta * b.monoDietEfficiency;
    const useA = ma >= mb;
    const avail = useA ? ma : mb;
    const x = Math.min(avail, budget, need / effMono);
    if (x > 0) {
      if (useA) ma -= x;
      else mb -= x;
      agent.energy += x * effMono;
      ledger.digested += x;
    }
  }
  agent.matter[0] = ma;
  agent.matter[1] = mb;
}

/** Metabolismo basal + coste de desplazamiento del tick. */
export function metabolize(agent: Agent, cfg: WorldConfig): void {
  const b = cfg.body;
  const basal = b.basalCost * (agent.resting ? b.restCostFactor : 1);
  agent.energy -= basal + b.moveCostPerUnit * agent.moved;
}

/** La materia se pudre con coste convexo: acumular mucho sale caro. */
export function spoil(agent: Agent, cfg: WorldConfig, ledger: MatterLedger): void {
  const d0 = cfg.body.spoilLinear;
  const d1 = cfg.body.spoilQuadratic;
  for (let k = 0; k < 2; k++) {
    const m = agent.matter[k];
    if (m <= 0) continue;
    const loss = Math.min(m, d0 * m + d1 * m * m);
    agent.matter[k] = m - loss;
    ledger.spoiledCarried += loss;
  }
}

/** Probabilidad de muerte por edad en este tick (Gompertz tras la senescencia). */
export function ageHazard(agent: Agent, tick: number, cfg: WorldConfig): number {
  const b = cfg.body;
  const age = ageOf(agent, tick);
  if (age >= b.maxAge) return 1;
  if (age <= b.senescenceAge) return 0;
  const h = b.gompertzBase * dexp(b.gompertzRate * (age - b.senescenceAge));
  return h > 1 ? 1 : h;
}
