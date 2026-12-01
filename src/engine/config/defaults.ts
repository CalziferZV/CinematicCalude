import type { WorldConfig } from '../types';

/**
 * Física por defecto. Cada número es una decisión del creador y está
 * documentado en docs/ASSUMPTIONS.md. La calibración busca que pueda pasar
 * algo interesante, no garantizar ningún resultado (ver docs/MODEL.md §5).
 */
export const DEFAULT_CONFIG: WorldConfig = {
  seed: 1,
  world: { width: 480, height: 320, cellSize: 8 },
  population: { initial: 360, max: 2600, initialEnergy: 60, initialMatter: 6 },
  body: {
    maxEnergy: 100,
    basalCost: 0.2,
    restCostFactor: 0.55,
    moveCostPerUnit: 0.06,
    maxSpeed: 1.2,
    carryCapacity: 50,
    digestRate: 0.32,
    digestEfficiency: 2.0,
    monoDietEfficiency: 0.35,
    spoilLinear: 0.0006,
    spoilQuadratic: 0.00003,
    maturityAge: 400,
    senescenceAge: 2000,
    senescenceScale: 1500,
    gompertzBase: 0.0004,
    gompertzRate: 0.0025,
    maxAge: 4800,
    injuryHealRate: 0.0015,
    wealthStrength: 0,
  },
  perception: { radius: 16, interactionRadius: 4, maxCandidates: 3, salientCandidates: true },
  gather: { rate: 0.9, halfSaturation: 6, maxShareOfStock: 0.4, cooperationBonus: 0.5, cooperationRadius: 10 },
  ecology: {
    regenBase: 0.025,
    seedRegen: 0.004,
    capacityMax: 24,
    noiseScale: 110,
    noiseOctaves: 3,
    barrenThreshold: 0.36,
    seasonPeriod: 1200,
    seasonAmplitude: 0.5,
    seasonPhaseGradient: 0.35,
    shockRate: 0.0008,
    shockRadius: 45,
    shockSeverity: 0.85,
    shockDuration: 360,
    depletionThreshold: 0.08,
    depletionLag: 150,
    degradationRate: 0.0012,
    recoveryRate: 0.0006,
    groundDecay: 0.02,
  },
  contest: {
    strikeCost: 1.5,
    lootFraction: 0.5,
    deadweightLoss: 0.25,
    injuryScale: 0.35,
    contestExponent: 1.5,
    luckSpread: 0.35,
    defenseRadius: 9,
    defenseTrustThreshold: 0.15,
    defenseSharpness: 6,
    defenseCost: 0.8,
    minHelperEnergy: 20,
    assistScale: 0.6,
    helperPowerFactor: 0.8,
    restDefenseFactor: 0.6,
    maxHelpers: 8,
    injuryEnergyCost: 25,
  },
  bond: { flowFraction: 0.12, duration: 150, keepRadius: 12, flowRadius: 14, restrictForaging: false },
  transfer: { fraction: 0.15, minAmount: 0.1 },
  signal: { emitCost: 0.05, alignRate: 0.25, driftSigma: 0.012, driftEvery: 10, inheritSigma: 0.03 },
  memory: {
    capacity: 12,
    trustRate: 0.25,
    fearRate: 0.3,
    trustDecay: 0.0012,
    fearDecay: 0.0015,
    witnessWeight: 0.35,
    witnessLimit: 10,
    fearPerceptionGain: 3,
    disappointment: 0.5,
    kinTrust: 0.3,
    flowTrustScale: 0.5,
    familiarityRate: 0.004,
    familiarityCap: 0.4,
  },
  cognition: {
    actorRate: 0.015,
    criticRate: 0.03,
    discount: 0.98,
    traceDecay: 0.9,
    temperature: 0.6,
    minExploration: 0.06,
    deltaClip: 15,
    weightClip: 8,
    initialWeightSigma: 0.01,
    decisionInterval: 2,
  },
  culture: { imitationPeriod: 40, imitationProb: 0.25, imitationBlend: 0.25, successSharpness: 5 },
  reproduction: {
    energyThreshold: 0.9,
    matterThreshold: 35,
    childEnergyFraction: 0.4,
    birthOverhead: 0.15,
    matterShare: 0.5,
    cooldown: 700,
    mutationSigma: 0.05,
    regardMutation: 0.03,
    policyInheritance: 0.75,
    memoryInheritance: 0.5,
  },
  telemetry: { snapshotEvery: 30, seriesCapacity: 400 },
};

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v);
}

/** Mezcla profunda: devuelve una configuración nueva sin tocar la original. */
export function mergeConfig(base: WorldConfig, patch?: DeepPartial<WorldConfig>): WorldConfig {
  const out = JSON.parse(JSON.stringify(base)) as WorldConfig;
  if (!patch) return out;
  const apply = (target: Record<string, unknown>, src: Record<string, unknown>) => {
    for (const key of Object.keys(src)) {
      const value = src[key];
      if (value === undefined) continue;
      if (isPlainObject(value) && isPlainObject(target[key])) {
        apply(target[key] as Record<string, unknown>, value);
      } else {
        target[key] = value;
      }
    }
  };
  apply(out as unknown as Record<string, unknown>, patch as Record<string, unknown>);
  return out;
}

/** Hash corto y estable de la configuración (FNV-1a sobre JSON canónico). */
export function configHash(config: WorldConfig): string {
  const canon = (v: unknown): string => {
    if (isPlainObject(v)) {
      return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  };
  const s = canon(config);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
