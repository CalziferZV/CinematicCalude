/**
 * Anfitrión de la simulación: motor + telemetría + bucle de paso fijo,
 * independiente de dónde corra. El worker (sim.worker.ts) lo usa con
 * postMessage; si el entorno no permite Web Workers, el bridge lo ejecuta en
 * el hilo principal con exactamente el mismo protocolo.
 * La velocidad solo cambia cuántos ticks se ejecutan por segundo, nunca el
 * resultado de cada tick.
 */
import { InteractionKind, createWorld, inspectAgent, step, view, type World } from '../engine';
import { TelemetryCollector } from '../telemetry/collector';
import type { EmergentEvent, TelemetrySnapshot } from '../telemetry/types';
import {
  EVENT_STRIDE,
  EV_BIRTH,
  EV_DEATH,
  EV_DEFENSE,
  EV_TAKE_FAIL,
  EV_TAKE_WIN,
  EV_TRANSFER,
  FLAG_BONDED,
  FLAG_FIGHTING,
  FLAG_GIVING,
  FLAG_RESTING,
  FRAME_STRIDE,
  type ControlCommand,
  type WorkerMessage,
} from './protocol';

const BASE_TPS = 20;
const MAX_EVENTS = 800;

export interface SimHost {
  handle(cmd: ControlCommand): void;
  dispose(): void;
}

export type PostFn = (msg: WorkerMessage, transfer: Transferable[]) => void;

export function createSimHost(postFn: PostFn, opts: { budgetMs?: number } = {}): SimHost {
  const budgetMs = opts.budgetMs ?? 12;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const post = (msg: WorkerMessage, transfer: Transferable[] = []) => {
    if (!disposed) postFn(msg, transfer);
  };

  let world: World | null = null;
  let collector: TelemetryCollector | null = null;
  let runId = 'run';
  let running = false;
  let speed = 1;
  let acc = 0;
  let last = performance.now();
  let frameAcked = true;
  let lastFrameTick = -1;
  let lastFramePost = 0;
  let lastSnapshotPost = 0;
  let lastStatusPost = 0;
  let pendingEvents: EmergentEvent[] = [];
  let latest: TelemetrySnapshot | null = null;
  let snapshotDirty = false;
  let inspectId: number | null = null;
  let lastInspect = 0;
  let ticksSinceMeasure = 0;
  let measureStart = performance.now();
  let tps = 0;
  let resourceCountdown = 0;

  // Sucesos visuales acumulados entre frames
  const eventBuf = new Float32Array(MAX_EVENTS * EVENT_STRIDE);
  let eventCount = 0;
  const fightingIds = new Set<number>();
  const givingIds = new Set<number>();


  function pushEvent(kind: number, x1: number, y1: number, x2: number, y2: number, mag: number): void {
    if (eventCount >= MAX_EVENTS) return;
    const o = eventCount * EVENT_STRIDE;
    eventBuf[o] = kind;
    eventBuf[o + 1] = x1;
    eventBuf[o + 2] = y1;
    eventBuf[o + 3] = x2;
    eventBuf[o + 4] = y2;
    eventBuf[o + 5] = mag;
    eventCount++;
  }

  function harvestLog(w: World): void {
    for (const e of w.log) {
      switch (e.kind) {
        case InteractionKind.TRANSFER:
          pushEvent(EV_TRANSFER, e.x, e.y, e.bx, e.by, e.amount);
          givingIds.add(e.a);
          break;
        case InteractionKind.TAKE_WIN:
        case InteractionKind.TAKE_FAIL:
          pushEvent(e.kind === InteractionKind.TAKE_WIN ? EV_TAKE_WIN : EV_TAKE_FAIL, e.x, e.y, e.bx, e.by, e.amount);
          if (e.helpersB >= 2) pushEvent(EV_DEFENSE, e.bx, e.by, e.bx, e.by, e.helpersB);
          fightingIds.add(e.a);
          fightingIds.add(e.b);
          break;
        case InteractionKind.BIRTH:
          pushEvent(EV_BIRTH, e.x, e.y, e.x, e.y, 1);
          break;
        case InteractionKind.DEATH_STARVATION:
        case InteractionKind.DEATH_CONTEST:
        case InteractionKind.DEATH_AGE:
          pushEvent(EV_DEATH, e.x, e.y, e.x, e.y, e.kind);
          break;
        default:
          break;
      }
    }
  }

  function stepOnce(): void {
    if (!world || !collector) return;
    step(world);
    const v = view(world);
    collector.observeTick(v);
    harvestLog(world);
    if (world.tick % world.config.telemetry.snapshotEvery === 0) {
      latest = collector.collect(v);
      pendingEvents.push(...latest.events);
      snapshotDirty = true;
    }
    ticksSinceMeasure++;
  }

  function buildFrame(): void {
    if (!world) return;
    const agents = world.agents;
    const n = agents.length;
    const buf = new Float32Array(Math.max(1, n) * FRAME_STRIDE);
    const bonds: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      const o = i * FRAME_STRIDE;
      buf[o] = a.x;
      buf[o + 1] = a.y;
      buf[o + 2] = a.signal[0];
      buf[o + 3] = a.signal[1];
      buf[o + 4] = a.signal[2];
      buf[o + 5] = a.strength;
      buf[o + 6] = a.followers;
      let flags = 0;
      if (a.bond.ticksLeft > 0) {
        const t = world.byId.get(a.bond.target);
        if (t && t.alive) {
          flags |= FLAG_BONDED;
          bonds.push(a.x, a.y, t.x, t.y);
        }
      }
      if (a.resting) flags |= FLAG_RESTING;
      if (fightingIds.has(a.id)) flags |= FLAG_FIGHTING;
      if (givingIds.has(a.id)) flags |= FLAG_GIVING;
      buf[o + 7] = flags;
      buf[o + 8] = a.id;
    }
    fightingIds.clear();
    givingIds.clear();
    const events = eventBuf.slice(0, eventCount * EVENT_STRIDE);
    const bondArr = new Float32Array(bonds);
    const transfer: Transferable[] = [buf.buffer, events.buffer, bondArr.buffer];
    let resources: Uint8Array | undefined;
    let shock: Uint8Array | undefined;
    if (resourceCountdown <= 0) {
      resourceCountdown = 6;
      const g = world.grid;
      const capMax = world.config.ecology.capacityMax;
      resources = new Uint8Array(g.n * 2);
      shock = new Uint8Array(g.n);
      for (let i = 0; i < g.n; i++) {
        resources[i * 2] = Math.min(255, Math.round((g.stockA[i] / capMax) * 255));
        resources[i * 2 + 1] = Math.min(255, Math.round((g.stockB[i] / capMax) * 255));
        shock[i] = Math.min(255, Math.round((1 - g.shock[i]) * 255));
      }
      transfer.push(resources.buffer, shock.buffer);
    }
    resourceCountdown--;
    post(
      {
        type: 'frame',
        tick: world.tick,
        count: n,
        agents: buf,
        bonds: bondArr,
        bondCount: bonds.length / 4,
        events,
        eventCount,
        resources,
        shock,
      },
      transfer,
    );
    eventCount = 0;
    lastFrameTick = world.tick;
  }

  function postSnapshot(): void {
    if (!latest) return;
    const snapshot: TelemetrySnapshot = { ...latest, events: pendingEvents };
    pendingEvents = [];
    snapshotDirty = false;
    post({ type: 'snapshot', snapshot });
  }

  function postStatus(): void {
    post({
      type: 'status',
      running,
      speed,
      tps,
      tick: world ? world.tick : 0,
      population: world ? world.agents.length : 0,
    });
  }

  function loop(): void {
    const now = performance.now();
    const dt = Math.min(250, now - last);
    last = now;
    if (world && running) {
      acc += (dt / 1000) * BASE_TPS * speed;
      const maxBacklog = BASE_TPS * speed * 0.25 + 1;
      if (acc > maxBacklog) acc = maxBacklog;
      const end = now + budgetMs;
      while (acc >= 1 && performance.now() < end) {
        stepOnce();
        acc -= 1;
        if (world.agents.length === 0) {
          running = false;
          break;
        }
      }
    }
    if (now - measureStart >= 1000) {
      tps = (ticksSinceMeasure * 1000) / (now - measureStart);
      ticksSinceMeasure = 0;
      measureStart = now;
    }
    if (world && frameAcked && (world.tick !== lastFrameTick || now - lastFramePost > 500)) {
      frameAcked = false;
      lastFramePost = now;
      buildFrame();
    }
    if (snapshotDirty && now - lastSnapshotPost > 500) {
      lastSnapshotPost = now;
      postSnapshot();
    }
    if (now - lastStatusPost > 400) {
      lastStatusPost = now;
      postStatus();
    }
    if (world && inspectId !== null && now - lastInspect > 250) {
      lastInspect = now;
      post({ type: 'inspection', data: inspectAgent(world, inspectId) });
    }
    if (!disposed) timer = setTimeout(loop, 4);
  }

  function handle(cmd: ControlCommand): void {
    switch (cmd.type) {
      case 'init': {
        runId = cmd.runId;
        world = createWorld(cmd.config);
        collector = new TelemetryCollector({ runId, seriesCapacity: world.config.telemetry.seriesCapacity });
        acc = 0;
        pendingEvents = [];
        latest = collector.collect(view(world));
        snapshotDirty = true;
        eventCount = 0;
        resourceCountdown = 0;
        lastFrameTick = -1;
        frameAcked = true;
        inspectId = null;
        post({ type: 'ready', config: world.config, cols: world.grid.cols, rows: world.grid.rows, runId });
        break;
      }
      case 'play':
        running = true;
        last = performance.now();
        break;
      case 'pause':
        running = false;
        break;
      case 'speed':
        speed = Math.max(0.25, Math.min(256, cmd.value));
        break;
      case 'step':
        for (let k = 0; k < Math.max(1, Math.min(1000, cmd.ticks)); k++) stepOnce();
        break;
      case 'inspect':
        inspectId = cmd.id;
        lastInspect = 0;
        if (cmd.id === null) post({ type: 'inspection', data: null });
        break;
      case 'frameAck':
        frameAcked = true;
        break;
      default:
        break;
    }
  }


  timer = setTimeout(loop, 4);
  return {
    handle,
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
