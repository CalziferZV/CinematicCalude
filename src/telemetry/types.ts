/**
 * Contratos de la telemetría.
 *
 * Vocabulario permitido aquí: estructura y teoría de grafos (hubs,
 * centralización, clusters...). Nada de etiquetas políticas: interpretar
 * le corresponde al Cronista. Estos tipos son lo único que el observador
 * puede importar del resto del sistema.
 */

export type AgentRef = number;
export type Triple = [number, number, number];

export interface HubSummary {
  id: AgentRef;
  followers: number;
  subtreeSize: number; // seguidores directos e indirectos
  depth: number; // niveles de seguimiento por debajo
  inflowRate: number; // materia recibida por tick (flujos de vínculo + regalos)
  outflowRate: number; // materia regalada por tick
  redistributionRatio: number; // salida / entrada
  trustIn: number; // confianza media de sus seguidores hacia él
  fearIn: number; // miedo medio de sus seguidores hacia él
  tenure: number; // ticks desde que alcanzó >= 3 seguidores
  energy: number;
  age: number;
  generation: number;
  kinFollowers: number; // seguidores que son descendientes directos
  signal: Triple;
  x: number;
  y: number;
}

export interface ClusterSummary {
  id: number;
  size: number;
  centroid: [number, number];
  spatialRadius: number;
  meanSignal: Triple;
  internalTrust: number;
  hubId: AgentRef | null;
  giniWealth: number;
  meanWealth: number;
}

export interface SeriesPoint {
  tick: number;
  population: number;
  giniWealth: number;
  takesPerCapita: number; // por cada 100 agentes y 100 ticks
  transfersPerCapita: number;
  bondedFraction: number;
  maxFollowers: number;
  centralization: number;
  consent: number;
  clusters: number;
  stockRatio: number;
  meanEnergy: number;
  bondPersistence: number;
}

export type ActionShare = Readonly<Record<string, number>>;

export interface TelemetrySnapshot {
  readonly schemaVersion: 1;
  readonly runId: string;
  readonly seed: number;
  readonly configHash: string;
  readonly tick: number;
  readonly year: number; // tick / periodo estacional
  readonly seasonPhase: number; // [0, 1)
  readonly seasonFactor: number; // factor medio de crecimiento vegetal
  readonly population: {
    alive: number;
    births: number; // en la ventana desde el snapshot anterior
    deathsStarvation: number;
    deathsContest: number;
    deathsAge: number;
    meanAge: number;
    maxGeneration: number;
    meanGeneration: number;
  };
  readonly economy: {
    totalCarried: number;
    totalStock: number;
    meanEnergy: number;
    meanWealth: number;
    giniWealth: number;
    giniEnergy: number;
    top10Share: number;
    transfers: number;
    transferVolume: number;
    bondFlowVolume: number;
    specializationIndex: number;
    reciprocity: number;
  };
  readonly conflict: {
    takes: number;
    takeSuccessRate: number;
    takeVolume: number;
    deadweightLost: number;
    helpEvents: number;
    meanHelpers: number;
    collectiveDefenses: number;
  };
  readonly structure: {
    bonds: number;
    bondedFraction: number;
    mutualBondFraction: number;
    distrustBondFraction: number; // vínculos donde el seguidor tiene confianza negativa en el seguido
    fearBondFraction: number; // vínculos donde el miedo del seguidor supera a su confianza
    hubCount: number;
    maxFollowers: number;
    maxDepth: number;
    degreeCentralization: number;
    flowHierarchy: number;
    hubs: readonly HubSummary[];
    clusters: readonly ClusterSummary[];
    clusterCount: number;
    largestClusterShare: number;
    modularity: number;
    hubTurnover: number; // hubs que dejaron de serlo en la ventana
    bondPersistence: number; // fracción de los vínculos actuales que ya existían (mismo seguidor, mismo seguido) en el snapshot anterior
  };
  readonly cognition: {
    meanTrust: number;
    meanFear: number;
    consentCoercionRatio: number;
    policyDiversity: number;
    meanHelpReflex: number;
    meanOtherRegard: number; // media del gen rho (consideración por otros)
    actionShare: ActionShare; // proporción por ranura dentro de su cabeza
    imitations: number;
  };
  readonly signals: { entropy: number; modes: readonly { centroid: Triple; share: number }[] };
  readonly ecology: { meanStockRatio: number; degradedFraction: number; activeShocks: number };
  readonly events: readonly EmergentEvent[];
  readonly series: readonly SeriesPoint[];
}

export type EmergentEventKind =
  | 'FIRST_TRANSFER'
  | 'FIRST_TAKE'
  | 'FIRST_BOND'
  | 'RECIPROCAL_PAIR'
  | 'COLLECTIVE_DEFENSE'
  | 'HUB_EMERGED'
  | 'HUB_COLLAPSED'
  | 'HUB_SUCCESSION'
  | 'DEPTH_INCREASED'
  | 'MASS_DETACHMENT'
  | 'REDISTRIBUTION_PULSE'
  | 'CLUSTER_SPLIT'
  | 'CLUSTER_MERGE'
  | 'SIGNAL_CONVERGENCE'
  | 'INTERGROUP_CONFLICT'
  | 'FAMINE'
  | 'POPULATION_CRASH'
  | 'ECO_DEGRADATION'
  | 'STAGNATION'
  | 'EXTINCTION';

export interface EmergentEvent {
  readonly id: string;
  readonly tick: number;
  readonly kind: EmergentEventKind;
  readonly severity: number; // [0, 1]
  readonly actors: readonly AgentRef[];
  readonly clusterId?: number;
  readonly location?: { x: number; y: number };
  readonly metrics: Readonly<Record<string, number>>;
  readonly description: string; // texto neutro y estructural (español)
}

/** Solo lectura profunda para todo lo que cruza hacia el observador. */
export type DeepReadonly<T> = T extends (infer R)[]
  ? ReadonlyArray<DeepReadonly<R>>
  : T extends object
    ? { readonly [P in keyof T]: DeepReadonly<T[P]> }
    : T;
