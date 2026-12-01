import type { EmergentEvent, EmergentEventKind, HubSummary, ClusterSummary } from '../types';

/** Lo que el detector necesita del tick (extraído del log del motor). */
export interface TickInteraction {
  kind: number;
  a: number;
  b: number;
  x: number;
  y: number;
  amount: number;
  helpersA: number;
  helpersB: number;
}

/** Lo que el detector necesita de cada recolección de métricas. */
export interface CollectContext {
  tick: number;
  burnIn: number; // antes de este tick se ignoran los hitos estructurales (transitorio del estado cero)
  population: number;
  starvationInWindow: number;
  hubs: readonly HubSummary[];
  followersOf: ReadonlyMap<number, readonly number[]>;
  bondTargetOf: ReadonlyMap<number, number>;
  alive: ReadonlySet<number>;
  parentOf: ReadonlyMap<number, number>;
  positionOf: ReadonlyMap<number, { x: number; y: number }>;
  maxDepth: number;
  clusters: readonly ClusterSummary[];
  clusterMembers: ReadonlyMap<number, readonly number[]>;
  signalEntropy: number;
  degradedFraction: number;
  structureSignature: number[];
  redistribution: ReadonlyMap<number, { inflow: number; ratio: number }>;
}

// Tipos de interacción del motor (copiados como números: la telemetría no los reinterpreta)
const K_TRANSFER = 0;
const K_TAKE_WIN = 1;
const K_TAKE_FAIL = 2;
const K_ATTACH = 7;

interface HubState {
  peak: number;
  history: Array<{ tick: number; followers: number }>;
  since: number;
  weak: number; // recolecciones seguidas con <= 2 seguidores
}

interface Orphans {
  deadHub: number;
  followers: number[];
  deadline: number;
  peak: number;
}

/**
 * Detectores de hitos con histéresis y limitación de frecuencia, para no
 * disparar con ruido. Todo se deriva de la telemetría: nunca del motor directo.
 */
export class EventDetector {
  private pending: EmergentEvent[] = [];
  private seq = 0;
  private firsts = new Set<string>();
  private pairCounts = new Map<string, number>();
  private reciprocalFound = false;
  private lastDefenseTick = -1e9;
  private lastDefenseSize = 0;
  private hubs = new Map<number, HubState>();
  private orphans: Orphans[] = [];
  private depthRecord = 1;
  private redistributionSeen = new Map<number, number>();
  private prevClusters: Map<number, Set<number>> = new Map();
  private highEntropy = true;
  private lastFamine = -1e9;
  private popHistory: Array<{ tick: number; pop: number }> = [];
  private lastCrash = -1e9;
  private degraded = false;
  private signatures: Array<{ tick: number; sig: number[] }> = [];
  private lastStagnation = -1e9;
  private lastStructuralEvent = 0;
  private extinct = false;
  private intergroup = new Map<string, number>();
  private lastIntergroup = -1e9;
  clusterOf = new Map<number, number>();

  private emit(
    tick: number,
    kind: EmergentEventKind,
    severity: number,
    actors: number[],
    description: string,
    metrics: Record<string, number> = {},
    location?: { x: number; y: number },
    clusterId?: number,
  ): void {
    if (
      kind === 'HUB_EMERGED' ||
      kind === 'HUB_COLLAPSED' ||
      kind === 'HUB_SUCCESSION' ||
      kind === 'MASS_DETACHMENT' ||
      kind === 'CLUSTER_SPLIT' ||
      kind === 'CLUSTER_MERGE' ||
      kind === 'DEPTH_INCREASED'
    ) {
      this.lastStructuralEvent = tick;
    }
    this.pending.push({
      id: `${tick}-${kind}-${this.seq++}`,
      tick,
      kind,
      severity: Math.max(0, Math.min(1, severity)),
      actors,
      clusterId,
      location,
      metrics,
      description,
    });
  }

  /** Observa las interacciones de un tick. */
  observeTick(tick: number, log: readonly TickInteraction[]): void {
    for (const e of log) {
      if (e.kind === K_TRANSFER) {
        if (!this.firsts.has('transfer')) {
          this.firsts.add('transfer');
          this.emit(tick, 'FIRST_TRANSFER', 0.5, [e.a, e.b], `Primera transferencia voluntaria de materia: #${e.a} cede a #${e.b}.`, { amount: e.amount }, { x: e.x, y: e.y });
        }
        if (!this.reciprocalFound) {
          const key = `${e.a}>${e.b}`;
          const n = (this.pairCounts.get(key) ?? 0) + 1;
          this.pairCounts.set(key, n);
          const back = this.pairCounts.get(`${e.b}>${e.a}`) ?? 0;
          if (n >= 3 && back >= 3) {
            this.reciprocalFound = true;
            this.pairCounts.clear();
            this.emit(tick, 'RECIPROCAL_PAIR', 0.6, [e.a, e.b], `Primera relación de intercambio recíproco sostenido: #${e.a} y #${e.b} se han transferido materia al menos 3 veces en cada sentido.`, {}, { x: e.x, y: e.y });
          }
          if (this.pairCounts.size > 50000) this.pairCounts.clear();
        }
      } else if (e.kind === K_TAKE_WIN || e.kind === K_TAKE_FAIL) {
        if (!this.firsts.has('take')) {
          this.firsts.add('take');
          this.emit(tick, 'FIRST_TAKE', 0.5, [e.a, e.b], `Primera apropiación por la fuerza: #${e.a} intenta tomar materia de #${e.b} (${e.kind === K_TAKE_WIN ? 'lo consigue' : 'fracasa'}).`, { amount: e.amount }, { x: e.x, y: e.y });
        }
        const helpers = e.helpersB;
        if (helpers >= 3 && (tick - this.lastDefenseTick > 240 || helpers > this.lastDefenseSize + 1)) {
          this.lastDefenseTick = tick;
          this.lastDefenseSize = helpers;
          const ok = e.kind === K_TAKE_FAIL;
          this.emit(
            tick,
            'COLLECTIVE_DEFENSE',
            Math.min(1, 0.4 + helpers * 0.08),
            [e.b, e.a],
            `Defensa colectiva: ${helpers} agentes acuden a proteger a #${e.b} frente a #${e.a}${e.helpersA > 0 ? ` (apoyado por ${e.helpersA})` : ''}. ${ok ? 'El ataque fracasa.' : 'El ataque triunfa pese a la defensa.'}`,
            { defenders: helpers, attackersHelpers: e.helpersA, repelled: ok ? 1 : 0 },
            { x: e.x, y: e.y },
          );
        }
        const ca = this.clusterOf.get(e.a);
        const cb = this.clusterOf.get(e.b);
        if (ca !== undefined && cb !== undefined && ca !== cb) {
          const key = ca < cb ? `${ca}|${cb}` : `${cb}|${ca}`;
          this.intergroup.set(key, (this.intergroup.get(key) ?? 0) + 1);
        }
      } else if (e.kind === K_ATTACH && !this.firsts.has('bond')) {
        this.firsts.add('bond');
        this.emit(tick, 'FIRST_BOND', 0.5, [e.a, e.b], `Primer vínculo de seguimiento: #${e.a} se compromete a ceder parte de lo que recolecte a #${e.b}.`, {}, { x: e.x, y: e.y });
      }
    }
  }

  /** Analiza el estado agregado en cada recolección. */
  onCollect(ctx: CollectContext): void {
    const t = ctx.tick;

    if (ctx.population === 0) {
      if (!this.extinct) {
        this.extinct = true;
        this.emit(t, 'EXTINCTION', 1, [], 'Extinción: no queda ningún agente vivo.');
      }
      return;
    }

    // Rodaje: en el estado cero los agentes actúan al azar; sus estructuras son ruido
    const structural = t >= ctx.burnIn;

    // --- Hubs: aparición, colapso, desvinculación masiva, muerte ---
    const current = new Map<number, HubSummary>();
    for (const h of ctx.hubs) current.set(h.id, h);
    for (const h of ctx.hubs) {
      let st = this.hubs.get(h.id);
      if (!st) {
        // Histéresis: hace falta >= 5 seguidores en tres recolecciones seguidas
        if (h.followers >= 5 && structural) {
          const c = (this.candidates.get(h.id) ?? 0) + 1;
          this.candidates.set(h.id, c);
          if (c < 3) continue;
        } else {
          this.candidates.delete(h.id);
          continue;
        }
        this.candidates.delete(h.id);
        st = { peak: h.followers, history: [], since: t, weak: 0 };
        this.hubs.set(h.id, st);
        this.emit(
          t,
          'HUB_EMERGED',
          Math.min(1, 0.35 + h.followers * 0.04),
          [h.id],
          `El agente #${h.id} reúne ${h.followers} seguidores directos (red total de ${h.subtreeSize}, ${h.depth} niveles). Confianza media de sus seguidores: ${h.trustIn.toFixed(2)}; miedo medio: ${h.fearIn.toFixed(2)}.`,
          { followers: h.followers, subtree: h.subtreeSize, depth: h.depth, trustIn: h.trustIn, fearIn: h.fearIn },
          { x: h.x, y: h.y },
        );
      }
      if (st) {
        st.peak = Math.max(st.peak, h.followers);
        st.history.push({ tick: t, followers: h.followers });
        while (st.history.length > 0 && st.history[0].tick < t - 300) st.history.shift();
        const recentMax = st.history.reduce((m, p) => Math.max(m, p.followers), 0);
        const lost = recentMax - h.followers;
        if (recentMax >= 6 && lost >= 4 && h.followers <= recentMax * 0.5) {
          this.emit(
            t,
            'MASS_DETACHMENT',
            Math.min(1, 0.5 + lost * 0.04),
            [h.id],
            `Desvinculación masiva: #${h.id} pierde ${lost} de ${recentMax} seguidores en menos de 300 ticks (confianza media restante ${h.trustIn.toFixed(2)}).`,
            { lost, peak: recentMax, remaining: h.followers },
            { x: h.x, y: h.y },
          );
          st.history = [{ tick: t, followers: h.followers }];
        }
      }
    }
    for (const [id, st] of [...this.hubs]) {
      if (!ctx.alive.has(id)) {
        const followers = this.lastFollowers.get(id) ?? [];
        const pos = this.lastPos.get(id);
        this.emit(
          t,
          'HUB_COLLAPSED',
          Math.min(1, 0.45 + st.peak * 0.04),
          [id],
          `Muere el agente #${id}, que llegó a tener ${st.peak} seguidores directos. Sus ${followers.length} seguidores quedan sin vínculo.`,
          { peak: st.peak, cause: 1, orphans: followers.length },
          pos,
        );
        if (followers.length >= 3) this.orphans.push({ deadHub: id, followers: [...followers], deadline: t + 400, peak: st.peak });
        this.hubs.delete(id);
        continue;
      }
      const h = current.get(id);
      const f = h ? h.followers : (ctx.followersOf.get(id)?.length ?? 0);
      st.weak = f <= 2 ? st.weak + 1 : 0;
      if (st.weak >= 3) {
        this.emit(
          t,
          'HUB_COLLAPSED',
          Math.min(1, 0.35 + st.peak * 0.03),
          [id],
          `El agente #${id} pierde su red: de un máximo de ${st.peak} a ${f} seguidores.`,
          { peak: st.peak, cause: 0, remaining: f },
          ctx.positionOf.get(id),
        );
        this.hubs.delete(id);
      }
    }
    // Limpieza: candidatos que ya no son nodos (murieron o perdieron seguidores)
    for (const id of [...this.candidates.keys()]) if (!current.has(id)) this.candidates.delete(id);
    for (const [id, last] of [...this.redistributionSeen]) if (t - last > 1500 || !ctx.alive.has(id)) this.redistributionSeen.delete(id);

    // Memoria de seguidores y posiciones para detectar sucesiones al morir
    this.lastFollowers = new Map();
    this.lastPos = new Map();
    for (const id of this.hubs.keys()) {
      this.lastFollowers.set(id, [...(ctx.followersOf.get(id) ?? [])]);
      const p = ctx.positionOf.get(id);
      if (p) this.lastPos.set(id, p);
    }

    // --- Sucesión: los huérfanos de un hub muerto se agrupan bajo otro agente ---
    for (let k = this.orphans.length - 1; k >= 0; k--) {
      const o = this.orphans[k];
      const survivors = o.followers.filter((f) => ctx.alive.has(f));
      if (survivors.length < 2 || t > o.deadline) {
        this.orphans.splice(k, 1);
        continue;
      }
      const counts = new Map<number, number>();
      for (const f of survivors) {
        const tg = ctx.bondTargetOf.get(f);
        if (tg !== undefined) counts.set(tg, (counts.get(tg) ?? 0) + 1);
      }
      for (const [succ, c] of counts) {
        if (c >= Math.max(2, Math.ceil(survivors.length * 0.5))) {
          const kin = ctx.parentOf.get(succ) === o.deadHub ? 1 : 0;
          this.emit(
            t,
            'HUB_SUCCESSION',
            0.7,
            [succ, o.deadHub],
            `Sucesión: tras la muerte de #${o.deadHub}, ${c} de sus ${survivors.length} antiguos seguidores supervivientes pasan a seguir a #${succ}${kin ? ', descendiente directo del fallecido' : ''}.`,
            { successor: succ, deadHub: o.deadHub, share: c / survivors.length, kin },
            ctx.positionOf.get(succ),
          );
          this.orphans.splice(k, 1);
          break;
        }
      }
    }

    // --- Profundidad de las cadenas de seguimiento ---
    if (structural && ctx.maxDepth > this.depthRecord && ctx.maxDepth >= 2) {
      this.depthRecord = ctx.maxDepth;
      this.emit(t, 'DEPTH_INCREASED', Math.min(1, 0.4 + ctx.maxDepth * 0.15), [], `La jerarquía alcanza ${ctx.maxDepth} niveles: hay nodos con varios seguidores que a su vez siguen a otro nodo con varios seguidores.`, { depth: ctx.maxDepth });
    }

    // --- Redistribución desde un nodo con red ---
    for (const h of ctx.hubs) {
      if (!structural) break;
      const r = ctx.redistribution.get(h.id);
      if (!r || h.followers < 4 || r.inflow < 0.2 || r.ratio < 0.5) continue;
      const last = this.redistributionSeen.get(h.id) ?? -1e9;
      if (t - last < 1500) continue;
      this.redistributionSeen.set(h.id, t);
      this.emit(t, 'REDISTRIBUTION_PULSE', 0.55, [h.id], `Redistribución: #${h.id} devuelve en regalos el ${Math.round(r.ratio * 100)}% de lo que recibe de su red de ${h.followers} seguidores.`, { ratio: r.ratio, inflow: r.inflow }, { x: h.x, y: h.y });
    }

    // --- Comunidades: escisiones y fusiones ---
    const now = new Map<number, Set<number>>();
    for (const [cid, members] of ctx.clusterMembers) now.set(cid, new Set(members));
    if (structural && this.prevClusters.size > 0 && t - this.lastClusterEvent > 300) {
      for (const [pid, pm] of this.prevClusters) {
        if (pm.size < 15) continue;
        const parts: Array<{ cid: number; n: number }> = [];
        for (const [cid, cm] of now) {
          let n = 0;
          for (const id of pm) if (cm.has(id)) n++;
          if (n >= Math.max(6, pm.size * 0.3)) parts.push({ cid, n });
        }
        if (parts.length >= 2) {
          this.lastClusterEvent = t;
          this.emit(t, 'CLUSTER_SPLIT', 0.6, [], `Una comunidad de ${pm.size} agentes se divide en ${parts.length} (${parts.map((p) => p.n).join(' + ')}).`, { size: pm.size, parts: parts.length }, undefined, pid);
        }
      }
      for (const [cid, cm] of now) {
        if (cm.size < 15) continue;
        const sources: number[] = [];
        for (const [, pm] of this.prevClusters) {
          if (pm.size < 6) continue;
          let n = 0;
          for (const id of pm) if (cm.has(id)) n++;
          if (n >= Math.max(5, pm.size * 0.5)) sources.push(pm.size);
        }
        if (sources.length >= 2) {
          this.lastClusterEvent = t;
          this.emit(t, 'CLUSTER_MERGE', 0.55, [], `${sources.length} comunidades (${sources.join(', ')} agentes) se funden en una de ${cm.size}.`, { size: cm.size, sources: sources.length }, undefined, cid);
        }
      }
    }
    this.prevClusters = now;
    this.clusterOf = new Map();
    for (const [cid, members] of ctx.clusterMembers) for (const id of members) this.clusterOf.set(id, cid);

    // --- Conflicto entre comunidades ---
    if (structural && t - this.lastIntergroup > 600) {
      let worst = '';
      let worstN = 0;
      for (const [k, n] of this.intergroup) {
        if (n > worstN) {
          worst = k;
          worstN = n;
        }
      }
      if (worstN >= 8) {
        const [a, b] = worst.split('|').map(Number);
        this.lastIntergroup = t;
        this.emit(t, 'INTERGROUP_CONFLICT', Math.min(1, 0.45 + worstN * 0.02), [], `Conflicto entre comunidades: ${worstN} apropiaciones por la fuerza entre la comunidad ${a} y la ${b} en la última ventana.`, { takes: worstN, a, b });
      }
      this.intergroup.clear();
    }

    // --- Señales ---
    if (this.highEntropy && ctx.signalEntropy < 0.5) {
      this.highEntropy = false;
      this.emit(t, 'SIGNAL_CONVERGENCE', 0.5, [], `Las señales convergen: la diversidad de marcas cae a ${ctx.signalEntropy.toFixed(2)} (1 = todas distintas).`, { entropy: ctx.signalEntropy });
    } else if (!this.highEntropy && ctx.signalEntropy > 0.7) {
      this.highEntropy = true;
    }

    // --- Demografía ---
    if (ctx.starvationInWindow >= Math.max(5, ctx.population * 0.05) && t - this.lastFamine > 600) {
      this.lastFamine = t;
      this.emit(t, 'FAMINE', Math.min(1, 0.4 + ctx.starvationInWindow / Math.max(1, ctx.population)), [], `Hambruna: ${ctx.starvationInWindow} muertes por inanición en la última ventana (${Math.round((100 * ctx.starvationInWindow) / Math.max(1, ctx.population))}% de la población).`, { deaths: ctx.starvationInWindow });
    }
    this.popHistory.push({ tick: t, pop: ctx.population });
    while (this.popHistory.length > 0 && this.popHistory[0].tick < t - 2400) this.popHistory.shift();
    const maxPop = this.popHistory.reduce((m, p) => Math.max(m, p.pop), 0);
    if (maxPop >= 50 && ctx.population < maxPop * 0.7 && t - this.lastCrash > 2400) {
      this.lastCrash = t;
      this.emit(t, 'POPULATION_CRASH', Math.min(1, 1 - ctx.population / maxPop + 0.3), [], `Colapso demográfico: la población cae de ${maxPop} a ${ctx.population} en menos de 2400 ticks.`, { from: maxPop, to: ctx.population });
    }

    // --- Ecología ---
    if (!this.degraded && ctx.degradedFraction > 0.2) {
      this.degraded = true;
      this.emit(t, 'ECO_DEGRADATION', 0.6, [], `Degradación ecológica: el ${Math.round(ctx.degradedFraction * 100)}% de las celdas ha perdido capacidad por sobreexplotación.`, { degraded: ctx.degradedFraction });
    } else if (this.degraded && ctx.degradedFraction < 0.1) {
      this.degraded = false;
    }

    // --- Estancamiento ---
    this.signatures.push({ tick: t, sig: ctx.structureSignature });
    while (this.signatures.length > 0 && this.signatures[0].tick < t - 6000) this.signatures.shift();
    if (this.signatures.length > 20 && t - this.lastStagnation > 6000 && t - this.lastStructuralEvent > 6000) {
      const first = this.signatures[0].sig;
      let maxRel = 0;
      for (const s of this.signatures) {
        for (let i = 0; i < s.sig.length; i++) {
          const d = Math.abs(s.sig[i] - first[i]) / (Math.abs(first[i]) + 0.05);
          if (d > maxRel) maxRel = d;
        }
      }
      if (maxRel < 0.25) {
        this.lastStagnation = t;
        this.emit(t, 'STAGNATION', 0.3, [], 'Estancamiento: las métricas estructurales apenas han cambiado en los últimos 6000 ticks y no ha habido hitos estructurales.', { window: 6000 });
      }
    }
  }

  private lastFollowers = new Map<number, number[]>();
  private lastPos = new Map<number, { x: number; y: number }>();
  private candidates = new Map<number, number>();
  private lastClusterEvent = -1e9;

  /** Devuelve y vacía los eventos pendientes. */
  drain(): EmergentEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }
}
