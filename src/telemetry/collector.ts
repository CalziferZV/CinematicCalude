import type { WorldView } from '../engine';
import { SLOT_COUNT, SLOT_HEAD, SLOT_NAMES, bundleValue, configHash } from '../engine';
import type { ClusterSummary, EmergentEvent, HubSummary, SeriesPoint, TelemetrySnapshot, Triple } from './types';
import { analyzeBonds, detectCommunities, type WeightedEdge } from './metrics/graph';
import { gini, mean, topShare } from './metrics/inequality';
import { signalStats } from './metrics/signals';
import { SeriesBuffer } from './series';
import { EventDetector, type TickInteraction } from './events/detectors';

interface CounterMark {
  tick: number;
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
  slotCounts: number[];
}

const K_TRANSFER = 0;
const K_TAKE_WIN = 1;
const K_TAKE_FAIL = 2;
const CLUSTER_MIN = 4;
const MAX_HUBS = 12;
const MAX_CLUSTERS = 12;

/**
 * Extractor de métricas e hitos. Lee el mundo a través de una vista de solo
 * lectura y produce snapshots planos (sin referencias al estado del motor).
 */
export class TelemetryCollector {
  readonly runId: string;
  private readonly detector = new EventDetector();
  private readonly series: SeriesBuffer;
  private prev: CounterMark | null = null;
  private prevFlows = new Map<number, { inflow: number; outflow: number }>();
  private hubSince = new Map<number, number>();
  private prevHubs = new Set<number>();
  private prevTargetOf = new Map<number, number>();
  private transferPairs = new Map<string, number>();
  private collectiveInWindow = 0;
  private configHashValue = '';

  constructor(opts: { runId?: string; seriesCapacity?: number } = {}) {
    this.runId = opts.runId ?? 'run';
    this.series = new SeriesBuffer(opts.seriesCapacity ?? 400);
  }

  /** Debe llamarse tras cada tick: procesa las interacciones del tick. */
  observeTick(view: WorldView): void {
    const tick = view.tick - 1;
    const log = view.log as readonly TickInteraction[];
    this.detector.observeTick(tick, log);
    for (const e of log) {
      if (e.kind === K_TRANSFER) this.transferPairs.set(`${e.a}>${e.b}`, tick);
      else if ((e.kind === K_TAKE_WIN || e.kind === K_TAKE_FAIL) && e.helpersB >= 3) this.collectiveInWindow++;
    }
  }

  private mark(view: WorldView): CounterMark {
    const c = view.counters;
    return {
      tick: view.tick,
      births: c.births,
      deathsStarvation: c.deathsStarvation,
      deathsContest: c.deathsContest,
      deathsAge: c.deathsAge,
      transfers: c.transfers,
      transferVolume: c.transferVolume,
      takes: c.takes,
      takesWon: c.takesWon,
      takeVolume: c.takeVolume,
      deadweightLost: c.deadweightLost,
      helpEvents: c.helpEvents,
      helpers: c.helpers,
      bondFlowVolume: c.bondFlowVolume,
      imitations: c.imitations,
      slotCounts: Array.from(c.slotCounts),
    };
  }

  /** Calcula un snapshot completo. Los eventos devueltos son los nuevos desde la última llamada. */
  collect(view: WorldView): TelemetrySnapshot {
    const cfg = view.config;
    if (!this.configHashValue) this.configHashValue = configHash(cfg as never);
    const now = this.mark(view);
    const prev = this.prev ?? { ...now, tick: 0, births: 0, deathsStarvation: 0, deathsContest: 0, deathsAge: 0, transfers: 0, transferVolume: 0, takes: 0, takesWon: 0, takeVolume: 0, deadweightLost: 0, helpEvents: 0, helpers: 0, bondFlowVolume: 0, imitations: 0, slotCounts: new Array(SLOT_COUNT).fill(0) };
    const window = Math.max(1, now.tick - prev.tick);
    const agents = view.agents;
    const n = agents.length;
    const tick = view.tick;
    const P = cfg.ecology.seasonPeriod;

    // --- Agentes ---
    const ids: number[] = new Array(n);
    const indexOf = new Map<number, number>();
    const wealth: number[] = new Array(n);
    const energy: number[] = new Array(n);
    const signals: Triple[] = new Array(n);
    let ageSum = 0;
    let genSum = 0;
    let maxGen = 0;
    let carried = 0;
    let helpSum = 0;
    let regardSum = 0;
    let trustSum = 0;
    let fearSum = 0;
    let memCount = 0;
    let specSum = 0;
    let specN = 0;
    const alive = new Set<number>();
    const parentOf = new Map<number, number>();
    const positionOf = new Map<number, { x: number; y: number }>();
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      ids[i] = a.id;
      indexOf.set(a.id, i);
      alive.add(a.id);
      parentOf.set(a.id, a.parentId);
      positionOf.set(a.id, { x: a.x, y: a.y });
      const w = a.energy + bundleValue(a.matter[0], a.matter[1], cfg as never);
      wealth[i] = w;
      energy[i] = a.energy;
      signals[i] = [a.signal[0], a.signal[1], a.signal[2]];
      ageSum += tick - a.birthTick;
      genSum += a.generation;
      if (a.generation > maxGen) maxGen = a.generation;
      carried += a.matter[0] + a.matter[1];
      helpSum += a.genome.helpReflex;
      regardSum += a.genome.otherRegard;
      for (const e of a.memory.entries) {
        trustSum += e.trust;
        fearSum += e.fear;
        memCount++;
      }
      const g = a.stats.gatheredA + a.stats.gatheredB;
      if (g > 5) {
        specSum += Math.abs(a.stats.gatheredA - a.stats.gatheredB) / g;
        specN++;
      }
    }

    // --- Vínculos ---
    const targetOf = new Map<number, number>();
    for (const a of agents) {
      if (a.bond.ticksLeft > 0 && alive.has(a.bond.target)) targetOf.set(a.id, a.bond.target);
    }
    const bonds = analyzeBonds(ids, targetOf);
    // Persistencia: cuántos siguen al mismo que en el snapshot anterior
    let keptBonds = 0;
    for (const [f, l] of targetOf) if (this.prevTargetOf.get(f) === l) keptBonds++;
    const bondPersistence = targetOf.size > 0 && this.prevTargetOf.size > 0 ? keptBonds / targetOf.size : 0;
    this.prevTargetOf = targetOf;
    let consentT = 0;
    let consentF = 0;
    let distrustBonds = 0;
    let fearBonds = 0;
    for (const [f, l] of targetOf) {
      const fa = agents[indexOf.get(f)!];
      for (const e of fa.memory.entries) {
        if (e.other === l) {
          if (e.trust > 0) consentT += e.trust;
          consentF += e.fear;
          if (e.trust < 0) distrustBonds++;
          if (e.fear > Math.max(0, e.trust)) fearBonds++;
          break;
        }
      }
    }

    // --- Hubs ---
    const flowsNow = new Map<number, { inflow: number; outflow: number }>();
    const redistribution = new Map<number, { inflow: number; ratio: number }>();
    const hubList: HubSummary[] = [];
    const hubsNow = new Set<number>();
    for (const [leader, fs] of bonds.followers) {
      if (fs.length < 3) continue;
      const i = indexOf.get(leader);
      if (i === undefined) continue;
      const a = agents[i];
      hubsNow.add(leader);
      if (!this.hubSince.has(leader)) this.hubSince.set(leader, tick);
      const inflowTotal = a.stats.bondReceived + a.stats.received;
      const outflowTotal = a.stats.given;
      flowsNow.set(leader, { inflow: inflowTotal, outflow: outflowTotal });
      const p = this.prevFlows.get(leader);
      const inflowRate = p ? Math.max(0, inflowTotal - p.inflow) / window : 0;
      const outflowRate = p ? Math.max(0, outflowTotal - p.outflow) / window : 0;
      let tIn = 0;
      let fIn = 0;
      let kin = 0;
      for (const f of fs) {
        const fa = agents[indexOf.get(f)!];
        if (fa.parentId === leader) kin++;
        for (const e of fa.memory.entries) {
          if (e.other === leader) {
            tIn += e.trust;
            fIn += e.fear;
            break;
          }
        }
      }
      const ratio = inflowRate > 1e-6 ? outflowRate / inflowRate : 0;
      redistribution.set(leader, { inflow: inflowRate, ratio });
      hubList.push({
        id: leader,
        followers: fs.length,
        subtreeSize: bonds.subtree.get(leader) ?? fs.length,
        depth: bonds.depth.get(leader) ?? 1,
        inflowRate,
        outflowRate,
        redistributionRatio: ratio,
        trustIn: tIn / fs.length,
        fearIn: fIn / fs.length,
        tenure: tick - (this.hubSince.get(leader) ?? tick),
        energy: a.energy,
        age: tick - a.birthTick,
        generation: a.generation,
        kinFollowers: kin,
        signal: [a.signal[0], a.signal[1], a.signal[2]],
        x: a.x,
        y: a.y,
      });
    }
    for (const id of [...this.hubSince.keys()]) if (!hubsNow.has(id)) this.hubSince.delete(id);
    let hubTurnover = 0;
    for (const id of this.prevHubs) if (!hubsNow.has(id)) hubTurnover++;
    this.prevHubs = hubsNow;
    // Mantener también los flujos de quien está a punto de ser hub
    for (const a of agents) {
      if (!flowsNow.has(a.id) && (bonds.followers.get(a.id)?.length ?? 0) >= 2) {
        flowsNow.set(a.id, { inflow: a.stats.bondReceived + a.stats.received, outflow: a.stats.given });
      }
    }
    this.prevFlows = flowsNow;
    hubList.sort((x, y) => y.followers - x.followers || y.subtreeSize - x.subtreeSize || x.id - y.id);
    let maxFollowers = 0;
    for (const fs of bonds.followers.values()) if (fs.length > maxFollowers) maxFollowers = fs.length;

    // --- Comunidades (grafo de confianza + vínculos) ---
    const edgeMap = new Map<number, number>();
    const key = (i: number, j: number) => (i < j ? i * 100003 + j : j * 100003 + i);
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      for (const e of a.memory.entries) {
        if (e.trust <= 0.2) continue;
        const j = indexOf.get(e.other);
        if (j === undefined || j === i) continue;
        const k = key(i, j);
        edgeMap.set(k, Math.max(edgeMap.get(k) ?? 0, e.trust));
      }
    }
    for (const [f, l] of targetOf) {
      const i = indexOf.get(f)!;
      const j = indexOf.get(l)!;
      const k = key(i, j);
      edgeMap.set(k, (edgeMap.get(k) ?? 0) + 0.5);
    }
    const edges: WeightedEdge[] = [];
    for (const [k, w] of edgeMap) edges.push({ a: Math.floor(k / 100003), b: k % 100003, w });
    edges.sort((x, y) => x.a - y.a || x.b - y.b);
    const comm = detectCommunities(n, edges);
    const groups = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const l = comm.labels[i];
      let g = groups.get(l);
      if (!g) {
        g = [];
        groups.set(l, g);
      }
      g.push(i);
    }
    const internalW = new Map<number, { w: number; c: number }>();
    for (const e of edges) {
      const la = comm.labels[e.a];
      if (la !== comm.labels[e.b]) continue;
      const s = internalW.get(la) ?? { w: 0, c: 0 };
      s.w += e.w;
      s.c++;
      internalW.set(la, s);
    }
    const clusters: ClusterSummary[] = [];
    const clusterMembers = new Map<number, number[]>();
    let largest = 0;
    let clusterCount = 0;
    for (const [label, members] of groups) {
      if (members.length < CLUSTER_MIN) continue;
      clusterCount++;
      if (members.length > largest) largest = members.length;
      const cid = ids[label];
      let cx = 0;
      let cy = 0;
      const sig: Triple = [0, 0, 0];
      const ws: number[] = [];
      let hubId: number | null = null;
      let hubF = 2;
      for (const i of members) {
        const a = agents[i];
        cx += a.x;
        cy += a.y;
        sig[0] += a.signal[0];
        sig[1] += a.signal[1];
        sig[2] += a.signal[2];
        ws.push(wealth[i]);
        const f = bonds.followers.get(a.id)?.length ?? 0;
        if (f > hubF) {
          hubF = f;
          hubId = a.id;
        }
      }
      const m = members.length;
      cx /= m;
      cy /= m;
      let r2 = 0;
      for (const i of members) {
        const a = agents[i];
        r2 += (a.x - cx) * (a.x - cx) + (a.y - cy) * (a.y - cy);
      }
      const iw = internalW.get(label);
      clusterMembers.set(
        cid,
        members.map((i) => ids[i]),
      );
      clusters.push({
        id: cid,
        size: m,
        centroid: [cx, cy],
        spatialRadius: Math.sqrt(r2 / m),
        meanSignal: [sig[0] / m, sig[1] / m, sig[2] / m],
        internalTrust: iw ? iw.w / iw.c : 0,
        hubId,
        giniWealth: gini(ws),
        meanWealth: mean(ws),
      });
    }
    clusters.sort((x, y) => y.size - x.size || x.id - y.id);

    // --- Política (diversidad), acciones, señales, ecología ---
    let policyDiversity = 0;
    if (n > 1) {
      const step = Math.max(1, Math.floor(n / 200));
      const dim = agents[0].policy.length;
      const meanP = new Float64Array(dim);
      let cnt = 0;
      for (let i = 0; i < n; i += step) {
        const p = agents[i].policy;
        for (let k = 0; k < dim; k++) meanP[k] += p[k];
        cnt++;
      }
      for (let k = 0; k < dim; k++) meanP[k] /= cnt;
      let dsum = 0;
      for (let i = 0; i < n; i += step) {
        const p = agents[i].policy;
        let d = 0;
        for (let k = 0; k < dim; k++) d += (p[k] - meanP[k]) * (p[k] - meanP[k]);
        dsum += Math.sqrt(d / dim);
      }
      policyDiversity = dsum / cnt;
    }
    const actionShare: Record<string, number> = {};
    const headTotals = [0, 0];
    const dSlots: number[] = new Array(SLOT_COUNT);
    for (let s = 0; s < SLOT_COUNT; s++) {
      dSlots[s] = now.slotCounts[s] - prev.slotCounts[s];
      headTotals[SLOT_HEAD[s]] += dSlots[s];
    }
    for (let s = 0; s < SLOT_COUNT; s++) actionShare[SLOT_NAMES[s]] = headTotals[SLOT_HEAD[s]] > 0 ? dSlots[s] / headTotals[SLOT_HEAD[s]] : 0;

    const sig = signalStats(signals);
    const grid = view.grid;
    let stock = 0;
    let cap = 0;
    let land = 0;
    let degraded = 0;
    for (let i = 0; i < grid.n; i++) {
      stock += grid.stockA[i] + grid.stockB[i];
      cap += grid.capA[i] + grid.capB[i];
      const base = grid.baseCapA[i] + grid.baseCapB[i];
      if (base > cfg.ecology.capacityMax * 0.3) {
        land++;
        if (grid.capA[i] + grid.capB[i] < 0.7 * base) degraded++;
      }
    }
    let seasonFactor = 0;
    for (let r = 0; r < grid.rows; r++) seasonFactor += grid.rowSeason[r];
    seasonFactor /= Math.max(1, grid.rows);

    // --- Reciprocidad de transferencias (ventana de 600 ticks) ---
    let pairs = 0;
    let recip = 0;
    for (const [k, last] of this.transferPairs) {
      if (tick - last > 600) {
        this.transferPairs.delete(k);
        continue;
      }
      pairs++;
      const [a, b] = k.split('>');
      const back = this.transferPairs.get(`${b}>${a}`);
      if (back !== undefined && tick - back <= 600) recip++;
    }

    const takes = now.takes - prev.takes;
    const transfers = now.transfers - prev.transfers;
    const bondedFraction = n > 0 ? bonds.bonds / n : 0;
    const giniW = gini(wealth);
    const consent = consentT + consentF > 0 ? consentT / (consentT + consentF) : 1;
    const point: SeriesPoint = {
      tick,
      population: n,
      giniWealth: giniW,
      takesPerCapita: n > 0 ? (takes * 10000) / (n * window) : 0,
      transfersPerCapita: n > 0 ? (transfers * 10000) / (n * window) : 0,
      bondedFraction,
      maxFollowers,
      centralization: bonds.degreeCentralization,
      consent,
      clusters: clusterCount,
      stockRatio: cap > 0 ? stock / cap : 0,
      meanEnergy: mean(energy),
      bondPersistence,
    };
    this.series.push(point);

    this.detector.onCollect({
      tick,
      burnIn: P / 2,
      population: n,
      starvationInWindow: now.deathsStarvation - prev.deathsStarvation,
      hubs: hubList,
      followersOf: bonds.followers,
      bondTargetOf: targetOf,
      alive,
      parentOf,
      positionOf,
      maxDepth: bonds.maxDepth,
      clusters,
      clusterMembers,
      signalEntropy: sig.entropy,
      degradedFraction: land > 0 ? degraded / land : 0,
      structureSignature: [bondedFraction, maxFollowers, clusterCount, giniW, point.takesPerCapita, point.transfersPerCapita],
      redistribution,
    });
    const events: EmergentEvent[] = this.detector.drain();

    const helpEvents = now.helpEvents - prev.helpEvents;
    const snapshot: TelemetrySnapshot = {
      schemaVersion: 1,
      runId: this.runId,
      seed: cfg.seed,
      configHash: this.configHashValue,
      tick,
      year: tick / P,
      seasonPhase: (tick % P) / P,
      seasonFactor,
      population: {
        alive: n,
        births: now.births - prev.births,
        deathsStarvation: now.deathsStarvation - prev.deathsStarvation,
        deathsContest: now.deathsContest - prev.deathsContest,
        deathsAge: now.deathsAge - prev.deathsAge,
        meanAge: n > 0 ? ageSum / n : 0,
        maxGeneration: maxGen,
        meanGeneration: n > 0 ? genSum / n : 0,
      },
      economy: {
        totalCarried: carried,
        totalStock: stock,
        meanEnergy: mean(energy),
        meanWealth: mean(wealth),
        giniWealth: giniW,
        giniEnergy: gini(energy),
        top10Share: topShare(wealth, 0.1),
        transfers,
        transferVolume: now.transferVolume - prev.transferVolume,
        bondFlowVolume: now.bondFlowVolume - prev.bondFlowVolume,
        specializationIndex: specN > 0 ? specSum / specN : 0,
        reciprocity: pairs > 0 ? recip / pairs : 0,
      },
      conflict: {
        takes,
        takeSuccessRate: takes > 0 ? (now.takesWon - prev.takesWon) / takes : 0,
        takeVolume: now.takeVolume - prev.takeVolume,
        deadweightLost: now.deadweightLost - prev.deadweightLost,
        helpEvents,
        meanHelpers: helpEvents > 0 ? (now.helpers - prev.helpers) / helpEvents : 0,
        collectiveDefenses: this.collectiveInWindow,
      },
      structure: {
        bonds: bonds.bonds,
        bondedFraction,
        mutualBondFraction: bonds.bonds > 0 ? (2 * bonds.mutualPairs) / bonds.bonds : 0,
        distrustBondFraction: bonds.bonds > 0 ? distrustBonds / bonds.bonds : 0,
        fearBondFraction: bonds.bonds > 0 ? fearBonds / bonds.bonds : 0,
        hubCount: hubList.length,
        maxFollowers,
        maxDepth: bonds.maxDepth,
        degreeCentralization: bonds.degreeCentralization,
        flowHierarchy: bonds.flowHierarchy,
        hubs: hubList.slice(0, MAX_HUBS),
        clusters: clusters.slice(0, MAX_CLUSTERS),
        clusterCount,
        largestClusterShare: n > 0 ? largest / n : 0,
        modularity: comm.modularity,
        hubTurnover,
        bondPersistence,
      },
      cognition: {
        meanTrust: memCount > 0 ? trustSum / memCount : 0,
        meanFear: memCount > 0 ? fearSum / memCount : 0,
        consentCoercionRatio: consent,
        policyDiversity,
        meanHelpReflex: n > 0 ? helpSum / n : 0,
        meanOtherRegard: n > 0 ? regardSum / n : 0,
        actionShare,
        imitations: now.imitations - prev.imitations,
      },
      signals: sig,
      ecology: {
        meanStockRatio: cap > 0 ? stock / cap : 0,
        degradedFraction: land > 0 ? degraded / land : 0,
        activeShocks: view.shocks.length,
      },
      events,
      series: this.series.snapshot(),
    };
    this.collectiveInWindow = 0;
    this.prev = now;
    return snapshot;
  }
}
