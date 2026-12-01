import type { AgentInspection, DeepPartial, WorldConfig } from '../engine';
import type { TelemetrySnapshot } from '../telemetry/types';

/**
 * Protocolo entre la UI (hilo principal) y el worker de simulación.
 *
 * Hacia el worker solo viajan órdenes de control que da el USUARIO
 * (crear universo, pausar, velocidad, inspeccionar). El observador no tiene
 * acceso a este canal: solo recibe snapshots a través de SnapshotSource.
 */
export type ControlCommand =
  | { type: 'init'; config: DeepPartial<WorldConfig>; runId: string }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'speed'; value: number }
  | { type: 'step'; ticks: number }
  | { type: 'inspect'; id: number | null }
  | { type: 'frameAck' };

/** Campos por agente en el buffer de frame. */
export const FRAME_STRIDE = 9;
export const F_X = 0;
export const F_Y = 1;
export const F_R = 2;
export const F_G = 3;
export const F_B = 4;
export const F_SIZE = 5;
export const F_FOLLOWERS = 6;
export const F_FLAGS = 7;
export const F_ID = 8;

export const FLAG_BONDED = 1;
export const FLAG_RESTING = 2;
export const FLAG_FIGHTING = 4;
export const FLAG_GIVING = 8;

/** Campos por suceso visual. */
export const EVENT_STRIDE = 6; // tipo, x1, y1, x2, y2, magnitud
export const EV_TRANSFER = 0;
export const EV_TAKE_WIN = 1;
export const EV_TAKE_FAIL = 2;
export const EV_BIRTH = 3;
export const EV_DEATH = 4;
export const EV_DEFENSE = 5;

export interface FrameMessage {
  type: 'frame';
  tick: number;
  count: number;
  agents: Float32Array;
  bonds: Float32Array; // x1, y1, x2, y2 por vínculo
  bondCount: number;
  events: Float32Array;
  eventCount: number;
  resources?: Uint8Array; // cols*rows*2 (stock relativo de a y b)
  shock?: Uint8Array; // cols*rows (intensidad de sequía)
}

export interface ReadyMessage {
  type: 'ready';
  config: WorldConfig;
  cols: number;
  rows: number;
  runId: string;
}

export interface StatusMessage {
  type: 'status';
  running: boolean;
  speed: number;
  tps: number;
  tick: number;
  population: number;
}

export interface SnapshotMessage {
  type: 'snapshot';
  snapshot: TelemetrySnapshot;
}

export interface InspectionMessage {
  type: 'inspection';
  data: AgentInspection | null;
}

export type WorkerMessage = FrameMessage | ReadyMessage | StatusMessage | SnapshotMessage | InspectionMessage;
