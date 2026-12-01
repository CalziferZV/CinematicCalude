import type { AgentInspection, DeepPartial, WorldConfig } from '../engine';
import { deepFreeze } from '../telemetry/freeze';
import type { DeepReadonly, TelemetrySnapshot } from '../telemetry/types';
import type { ControlCommand, FrameMessage, ReadyMessage, StatusMessage, WorkerMessage } from './protocol';
import { createSimHost, type SimHost } from './simHost';

type Listener<T> = (value: T) => void;

/** Lo único que el observador puede recibir: snapshots congelados, en un solo sentido. */
export interface SnapshotSource {
  subscribe(listener: (snapshot: DeepReadonly<TelemetrySnapshot>) => void): () => void;
  latest(): DeepReadonly<TelemetrySnapshot> | null;
}

/**
 * Puente entre la UI y la simulación.
 * - La simulación corre en un Web Worker. Si el entorno no los permite (algunas
 *   páginas incrustadas), corre en el hilo principal con el mismo protocolo.
 * - Las órdenes de control (play, pausa, velocidad...) solo las emite la UI.
 * - Los snapshots llegan por copia estructurada y se congelan antes de
 *   repartirse; nadie fuera del anfitrión toca jamás el estado del motor.
 */
export class SimulationBridge {
  private worker: Worker | null = null;
  private inline: SimHost | null = null;
  private mode: 'pending' | 'worker' | 'inline' = 'pending';
  private queue: ControlCommand[] = [];
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  /** Dónde corre la simulación (informativo para la UI). */
  runtime: 'worker' | 'inline' | 'pending' = 'pending';
  private frameListeners = new Set<Listener<FrameMessage>>();
  private snapshotListeners = new Set<Listener<DeepReadonly<TelemetrySnapshot>>>();
  private statusListeners = new Set<Listener<StatusMessage>>();
  private readyListeners = new Set<Listener<ReadyMessage>>();
  private inspectionListeners = new Set<Listener<AgentInspection | null>>();
  latestFrame: FrameMessage | null = null;
  latestSnapshot: DeepReadonly<TelemetrySnapshot> | null = null;
  latestStatus: StatusMessage | null = null;
  ready: ReadyMessage | null = null;

  constructor() {
    try {
      const w = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
      this.worker = w;
      w.onmessage = (ev: MessageEvent<WorkerMessage>) => {
        if (this.mode === 'pending') this.confirmWorker();
        if (this.mode === 'worker') this.handle(ev.data);
      };
      w.onerror = () => this.fallback('el worker no pudo cargarse');
      // Un worker sano envía su estado en menos de medio segundo
      this.fallbackTimer = setTimeout(() => this.mode === 'pending' && this.fallback('el worker no respondió'), 4000);
    } catch {
      this.fallback('este entorno no permite Web Workers');
    }
  }

  private confirmWorker(): void {
    this.mode = 'worker';
    this.runtime = 'worker';
    this.queue = [];
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
  }

  private fallback(reason: string): void {
    if (this.mode === 'inline') return;
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.worker?.terminate();
    this.worker = null;
    this.mode = 'inline';
    this.runtime = 'inline';
    // Misma semántica que el worker: los snapshots viajan como copia
    this.inline = createSimHost((msg) => this.handle(msg.type === 'snapshot' ? structuredClone(msg) : msg), { budgetMs: 9 });
    const pending = this.queue;
    this.queue = [];
    for (const cmd of pending) this.inline.handle(cmd);
    console.info(`[POLIS-0] La simulación corre en el hilo principal (${reason}).`);
  }

  private send(cmd: ControlCommand): void {
    if (this.mode === 'inline') {
      this.inline!.handle(cmd);
      return;
    }
    if (this.mode === 'pending' && cmd.type !== 'frameAck') this.queue.push(cmd);
    this.worker?.postMessage(cmd);
  }

  private handle(msg: WorkerMessage): void {
    switch (msg.type) {
      case 'frame':
        this.latestFrame = msg;
        for (const l of this.frameListeners) l(msg);
        break;
      case 'snapshot': {
        const snap = deepFreeze(msg.snapshot) as DeepReadonly<TelemetrySnapshot>;
        this.latestSnapshot = snap;
        for (const l of this.snapshotListeners) l(snap);
        break;
      }
      case 'status':
        this.latestStatus = msg;
        for (const l of this.statusListeners) l(msg);
        break;
      case 'ready':
        this.ready = msg;
        this.latestSnapshot = null;
        this.latestFrame = null;
        for (const l of this.readyListeners) l(msg);
        break;
      case 'inspection':
        for (const l of this.inspectionListeners) l(msg.data);
        break;
      default:
        break;
    }
  }

  // --- Controles (solo UI) ---
  init(config: DeepPartial<WorldConfig>, runId: string): void {
    this.send({ type: 'init', config, runId });
  }
  play(): void {
    this.send({ type: 'play' });
  }
  pause(): void {
    this.send({ type: 'pause' });
  }
  setSpeed(value: number): void {
    this.send({ type: 'speed', value });
  }
  stepTicks(ticks: number): void {
    this.send({ type: 'step', ticks });
  }
  inspect(id: number | null): void {
    this.send({ type: 'inspect', id });
  }
  ackFrame(): void {
    this.send({ type: 'frameAck' });
  }

  // --- Suscripciones ---
  onFrame(l: Listener<FrameMessage>): () => void {
    this.frameListeners.add(l);
    return () => this.frameListeners.delete(l);
  }
  onSnapshot(l: Listener<DeepReadonly<TelemetrySnapshot>>): () => void {
    this.snapshotListeners.add(l);
    return () => this.snapshotListeners.delete(l);
  }
  onStatus(l: Listener<StatusMessage>): () => void {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }
  onReady(l: Listener<ReadyMessage>): () => void {
    this.readyListeners.add(l);
    return () => this.readyListeners.delete(l);
  }
  onInspection(l: Listener<AgentInspection | null>): () => void {
    this.inspectionListeners.add(l);
    return () => this.inspectionListeners.delete(l);
  }

  /** Vista de solo lectura para el observador: sin acceso a ningún control. */
  snapshotSource(): SnapshotSource {
    return {
      subscribe: (listener) => this.onSnapshot(listener),
      latest: () => this.latestSnapshot,
    };
  }

  dispose(): void {
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.worker?.terminate();
    this.inline?.dispose();
  }
}
