/**
 * Tipos de datos del motor.
 *
 * Vocabulario permitido aquí: física, economía y cognición. Ningún concepto
 * político (ver tests/lexicon.test.ts). Las formas sociales que aparezcan
 * las nombrará la telemetría (estructura) y el Cronista (interpretación).
 */

export type AgentId = number; // identificador único, nunca reutilizado; -1 = ninguno
export type Tick = number;
export type Vec3 = [number, number, number];
export type Nutrients = [number, number]; // [a, b]

export interface WorldConfig {
  seed: number;
  world: { width: number; height: number; cellSize: number };
  population: { initial: number; max: number; initialEnergy: number; initialMatter: number };
  body: {
    maxEnergy: number; // E_max
    basalCost: number; // c0, energía por tick
    restCostFactor: number; // multiplicador de c0 al descansar (< 1)
    moveCostPerUnit: number; // c_mv
    maxSpeed: number;
    carryCapacity: number; // M_max (a + b)
    digestRate: number; // materia procesable por tick
    digestEfficiency: number; // eta_d: energía por unidad de materia en dieta equilibrada
    monoDietEfficiency: number; // q0: fracción de eta_d si solo hay un nutriente
    spoilLinear: number; // delta0
    spoilQuadratic: number; // delta1 (coste convexo de acumular)
    maturityAge: number;
    senescenceAge: number; // a_s
    senescenceScale: number; // tau_sen
    gompertzBase: number; // h0
    gompertzRate: number; // b
    maxAge: number;
    injuryHealRate: number;
    wealthStrength: number; // cuánto aumenta la fuerza la materia cargada (recursos -> capacidad de lucha)
  };
  perception: { radius: number; interactionRadius: number; maxCandidates: number; salientCandidates: boolean };
  gather: {
    rate: number;
    halfSaturation: number;
    maxShareOfStock: number;
    cooperationBonus: number; // rendimiento extra al recolectar junto a quienes se confía
    cooperationRadius: number;
  };
  ecology: {
    regenBase: number; // r_base
    seedRegen: number; // epsilon_seed: rebrote desde cero
    capacityMax: number;
    noiseScale: number;
    noiseOctaves: number;
    barrenThreshold: number; // por debajo, tierra casi estéril
    seasonPeriod: number; // P (ticks por ciclo)
    seasonAmplitude: number; // A en [0, 1)
    seasonPhaseGradient: number; // fracción del ciclo de desfase de norte a sur
    shockRate: number; // probabilidad por tick de iniciar una sequía
    shockRadius: number;
    shockSeverity: number;
    shockDuration: number;
    depletionThreshold: number;
    depletionLag: number;
    degradationRate: number;
    recoveryRate: number;
    groundDecay: number; // pudrición de la materia por encima de la capacidad
  };
  contest: {
    strikeCost: number; // c_s
    lootFraction: number; // lambda
    deadweightLoss: number; // eta_w
    injuryScale: number; // epsilon
    contestExponent: number; // gamma (función de contienda de Tullock)
    luckSpread: number; // u ~ U(1 - l, 1 + l)
    defenseRadius: number; // R_d
    defenseTrustThreshold: number; // theta_d
    defenseSharpness: number; // kappa_d
    defenseCost: number; // c_def
    minHelperEnergy: number;
    assistScale: number; // propensión relativa a apoyar a un agresor de confianza
    helperPowerFactor: number;
    restDefenseFactor: number;
    maxHelpers: number;
    injuryEnergyCost: number; // energía perdida por unidad de lesión recibida
  };
  bond: {
    flowFraction: number;
    duration: number;
    keepRadius: number;
    flowRadius: number;
    restrictForaging: boolean; // si es true, quien sigue a otro solo forrajea en su radio
  };
  transfer: { fraction: number; minAmount: number };
  signal: { emitCost: number; alignRate: number; driftSigma: number; driftEvery: number; inheritSigma: number };
  memory: {
    capacity: number;
    trustRate: number; // alpha_T
    fearRate: number; // alpha_F
    trustDecay: number; // mu_T
    fearDecay: number; // mu_F
    witnessWeight: number; // omega
    witnessLimit: number;
    fearPerceptionGain: number; // kappa_F
    disappointment: number; // peso del error de predicción cuando no llega la ayuda esperada
    kinTrust: number; // confianza inicial progenitor <-> descendiente
    flowTrustScale: number; // peso de los flujos de vínculo en la confianza
    familiarityRate: number; // confianza ganada por tick de convivencia pacífica recolectando cerca
    familiarityCap: number; // la familiaridad sola no lleva la confianza por encima de esto
  };
  cognition: {
    actorRate: number; // alpha_w
    criticRate: number; // alpha_v
    discount: number; // gamma_d
    traceDecay: number; // lambda_e
    temperature: number; // T
    minExploration: number; // epsilon_min
    deltaClip: number;
    weightClip: number;
    initialWeightSigma: number;
    decisionInterval: number; // cada cuántos ticks delibera un agente (entre medias continúa su actividad)
  };
  culture: { imitationPeriod: number; imitationProb: number; imitationBlend: number; successSharpness: number };
  reproduction: {
    energyThreshold: number; // fracción de E_max
    matterThreshold: number; // materia cargada mínima (excedente) para reproducirse
    childEnergyFraction: number;
    birthOverhead: number;
    matterShare: number;
    cooldown: number;
    mutationSigma: number;
    regardMutation: number; // sigma de la mutación de rho
    policyInheritance: number; // mu_p
    memoryInheritance: number; // beta_m
  };
  telemetry: { snapshotEvery: number; seriesCapacity: number };
}

/** Celda de recursos (vista conceptual; en memoria vive como arrays SoA en ResourceGrid). */
export interface ResourceCell {
  readonly index: number;
  readonly cx: number;
  readonly cy: number;
  stock: Nutrients;
  capacity: Nutrients;
  readonly baseCapacity: Nutrients;
  readonly fertility: Nutrients;
  readonly seasonPhase: number;
  shockFactor: number;
  depletedTicks: number;
}

/** Acciones primitivas (nombres neutros). */
export const ActionType = {
  GATHER: 0,
  MOVE: 1,
  TRANSFER: 2, // ceder materia
  TAKE: 3, // tomar materia por la fuerza
  ATTACH: 4, // seguir a otro y cederle parte de lo recolectado
  EMIT: 5, // acercar la propia señal a la de otro
  REST: 6,
} as const;
export type ActionType = (typeof ActionType)[keyof typeof ActionType];
export const ACTION_NAMES = ['GATHER', 'MOVE', 'TRANSFER', 'TAKE', 'ATTACH', 'EMIT', 'REST'] as const;

/**
 * Ranuras de decisión: cada una tiene su propio vector de pesos aprendido.
 * Hay dos cabezas que se eligen a la vez en cada tick:
 *  - cabeza física (0): qué hace el cuerpo (recolectar, descansar, moverse)
 *  - cabeza social (1): qué hace con otro agente (nada, dar, tomar, vincularse, emitir)
 * Solo TAKE (una pelea) consume el tick y cancela la acción física.
 */
export const Slot = {
  GATHER: 0,
  REST: 1,
  MOVE_RICHEST: 2,
  MOVE_EXPLORE: 3,
  MOVE_TOWARD: 4,
  MOVE_AWAY: 5,
  NONE: 6,
  TRANSFER: 7,
  TAKE: 8,
  ATTACH: 9,
  EMIT: 10,
} as const;
export type Slot = (typeof Slot)[keyof typeof Slot];
export const SLOT_COUNT = 11;
export const SLOT_NAMES = [
  'GATHER', 'REST', 'MOVE_RICHEST', 'MOVE_EXPLORE', 'MOVE_TOWARD', 'MOVE_AWAY', 'NONE', 'TRANSFER', 'TAKE', 'ATTACH', 'EMIT',
] as const;
/** Cabeza a la que pertenece cada ranura (0 física, 1 social). */
export const SLOT_HEAD: readonly number[] = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
export const SLOT_ACTION: readonly (ActionType | -1)[] = [
  ActionType.GATHER,
  ActionType.REST,
  ActionType.MOVE,
  ActionType.MOVE,
  ActionType.MOVE,
  ActionType.MOVE,
  -1,
  ActionType.TRANSFER,
  ActionType.TAKE,
  ActionType.ATTACH,
  ActionType.EMIT,
];
/** Ranuras que requieren un objetivo (otro agente). */
export const SLOT_TARGETED: readonly boolean[] = [false, false, false, false, true, true, false, true, true, true, true];

export type MoveMode = 'RICHEST' | 'TOWARD' | 'AWAY' | 'EXPLORE';

export interface ActionIntent {
  agent: AgentId;
  slot: Slot;
  type: ActionType;
  target: AgentId; // -1 si no aplica
  tx: number; // destino espacial (MOVE_RICHEST)
  ty: number;
}

export interface MemoryEntry {
  other: AgentId;
  trust: number; // [-1, 1]; negativo = hostilidad aprendida
  fear: number; // [0, 1]
  netFlow: number; // materia recibida menos dada (con decaimiento)
  lastStrength: number;
  lastSeen: Tick;
}

export interface SocialMemory {
  readonly capacity: number;
  entries: MemoryEntry[];
}

export interface Genome {
  readonly policyPrior: Float64Array; // w0 (SLOT_COUNT x FEATURE_COUNT)
  readonly strengthGene: number; // g_s ~ 1
  readonly helpReflex: number; // d en [0, 1]: propensión refleja a ayudar a quien se tiene confianza
  readonly perceptionGene: number; // multiplicador del radio de percepción
  readonly otherRegard: number; // rho >= 0: peso del bienestar de aquellos en quienes se confía en la recompensa
}

export interface AgentStats {
  given: number;
  received: number;
  bondPaid: number;
  bondReceived: number;
  takenGain: number;
  takenLoss: number;
  gatheredA: number;
  gatheredB: number;
  attacks: number;
  attacksWon: number;
  helped: number;
  slotCounts: Float64Array; // acciones elegidas por ranura (acumulado)
}

export interface Agent {
  id: AgentId;
  index: number; // posición en el array de vivos (se refresca cada tick)
  alive: boolean;
  generation: number;
  parentId: AgentId;
  birthTick: Tick;
  x: number;
  y: number;
  heading: number; // radianes (exploración)
  moved: number; // distancia recorrida este tick
  energy: number;
  matter: Nutrients;
  injury: number; // [0, 1]
  strength: number; // derivada, se recalcula al inicio de cada tick
  followers: number; // cuántos agentes le siguen (se recalcula cada tick)
  genome: Genome;
  policy: Float64Array; // w (actor)
  critic: Float64Array; // v (crítico)
  trace: Float64Array; // e (trazas de elegibilidad)
  prevState: Float64Array; // x_{t-1} (rasgos de estado del crítico)
  prevValue: number;
  wealthMark: number; // bienestar al cierre del tick anterior
  pendingReward: number; // recompensa acumulada desde la última deliberación
  hasPrev: boolean;
  lastReward: number;
  rewardEMA: number;
  slotProbs: Float64Array; // probabilidad agregada por ranura en la última decisión
  signal: Vec3; // en [0,1]^3, sin significado intrínseco
  bond: { target: AgentId; ticksLeft: number };
  memory: SocialMemory;
  reproCooldown: number;
  lastSlot: Slot; // última acción física
  lastSocial: Slot; // última acción social
  lastTarget: AgentId;
  intentTarget: AgentId; // objetivo de la actividad física en curso
  intentX: number;
  intentY: number;
  invested: number; // inversión reproductiva de este tick (no cuenta como pérdida)
  selfReward: number; // cambio de bienestar propio del tick (sin término social)
  resting: boolean;
  stats: AgentStats;
}

/** Tipos de interacción registrados en el log del tick (para telemetría y render). */
export const InteractionKind = {
  TRANSFER: 0,
  TAKE_WIN: 1,
  TAKE_FAIL: 2,
  BIRTH: 3,
  DEATH_STARVATION: 4,
  DEATH_CONTEST: 5,
  DEATH_AGE: 6,
  ATTACH: 7,
  DETACH_BETRAYAL: 8,
} as const;
export type InteractionKind = (typeof InteractionKind)[keyof typeof InteractionKind];

export interface Interaction {
  kind: InteractionKind;
  a: AgentId; // actor
  b: AgentId; // receptor / víctima (-1 si no aplica)
  x: number;
  y: number;
  bx: number;
  by: number;
  amount: number; // materia movida
  helpersA: number; // apoyos del actor (en contiendas)
  helpersB: number; // defensores del receptor
  helperIds: AgentId[]; // ids de defensores (contiendas)
}

/** Contadores acumulados desde el inicio del mundo (la telemetría calcula deltas). */
export interface WorldCounters {
  births: number;
  deathsStarvation: number;
  deathsContest: number;
  deathsAge: number;
  transfers: number;
  transferVolume: number;
  takes: number;
  takesWon: number;
  takeVolume: number;
  deadweightLost: number;
  helpEvents: number;
  helpers: number;
  bondFlowVolume: number;
  imitations: number;
  slotCounts: Float64Array;
}

/** Libro contable de materia (para verificar conservación). */
export interface MatterLedger {
  regenerated: number;
  digested: number;
  spoiledCarried: number;
  groundDecayed: number;
  deadweight: number;
}

export interface Shock {
  cx: number;
  cy: number;
  radius: number;
  severity: number;
  ticksLeft: number;
  duration: number;
}
