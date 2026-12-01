import type { DeepReadonly, TelemetrySnapshot } from '../telemetry/types';

/**
 * Tipos del observador. Esta capa SOLO puede importar `telemetry/types`.
 * No conoce el motor, ni el worker, ni el bridge: recibe snapshots
 * congelados a través de una interfaz de suscripción de un solo sentido.
 */
export type ReadonlySnapshot = DeepReadonly<TelemetrySnapshot>;

export interface SnapshotFeed {
  subscribe(listener: (snapshot: ReadonlySnapshot) => void): () => void;
  latest(): ReadonlySnapshot | null;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ObserverMode = 'chat' | 'narrate' | 'compare';

export interface ObserverRequest {
  mode: ObserverMode;
  context: string;
  messages: ChatMessage[];
}

export interface ProviderStatus {
  provider: string;
  model: string;
  configured: boolean;
  /** platform: Claude de claude.ai · server: proxy local · local: sin IA en el navegador */
  transport?: 'platform' | 'server' | 'local';
  note?: string;
}
