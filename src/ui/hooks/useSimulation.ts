import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { presetById, type AgentInspection } from '../../engine';
import { SimulationBridge } from '../../runtime/bridge';
import type { ReadyMessage, StatusMessage } from '../../runtime/protocol';
import type { DeepReadonly, EmergentEvent, TelemetrySnapshot } from '../../telemetry/types';

export type Snapshot = DeepReadonly<TelemetrySnapshot>;
export type ReadonlyEvent = DeepReadonly<EmergentEvent>;

const MAX_EVENTS = 400;

export interface UniverseSpec {
  presetId: string;
  seed: number;
}

/** Estado de la simulación para React (el bucle y el render viven fuera de React). */
export function useSimulation() {
  const bridgeRef = useRef<SimulationBridge | null>(null);
  if (!bridgeRef.current && typeof window !== 'undefined') bridgeRef.current = new SimulationBridge();
  const bridge = bridgeRef.current!;

  const [ready, setReady] = useState<ReadyMessage | null>(null);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [events, setEvents] = useState<ReadonlyEvent[]>([]);
  const [inspection, setInspection] = useState<AgentInspection | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [universe, setUniverse] = useState<UniverseSpec>({ presetId: 'templado', seed: 1 });

  useEffect(() => {
    const offs = [
      bridge.onReady((r) => {
        setReady(r);
        setEvents([]);
        setSnapshot(null);
        setInspection(null);
        setSelectedId(null);
      }),
      bridge.onStatus(setStatus),
      bridge.onSnapshot((s) => {
        setSnapshot(s);
        if (s.events.length > 0) {
          setEvents((prev) => {
            const next = [...prev, ...s.events];
            return next.length > MAX_EVENTS ? next.slice(next.length - MAX_EVENTS) : next;
          });
        }
      }),
      bridge.onInspection(setInspection),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);

  // El worker vive lo que vive la página. (No se destruye al desmontar: en
  // desarrollo, StrictMode desmonta y vuelve a montar los efectos.)

  const newUniverse = useCallback(
    (spec: UniverseSpec, autoplay = true) => {
      setUniverse(spec);
      const preset = presetById(spec.presetId);
      // Cada creación es un universo nuevo aunque repita entorno y semilla
      const runId = `${preset.id}-${spec.seed}-${(Date.now() % 1e6).toString(36)}`;
      bridge.init({ ...preset.patch, seed: spec.seed }, runId);
      if (autoplay) bridge.play();
    },
    [bridge],
  );

  const select = useCallback(
    (id: number | null) => {
      setSelectedId(id);
      if (id === null) setInspection(null);
      bridge.inspect(id);
    },
    [bridge],
  );

  const controls = useMemo(
    () => ({
      play: () => bridge.play(),
      pause: () => bridge.pause(),
      setSpeed: (v: number) => bridge.setSpeed(v),
      step: (n: number) => bridge.stepTicks(n),
    }),
    [bridge],
  );

  return { bridge, ready, status, snapshot, events, inspection, selectedId, select, universe, newUniverse, controls };
}
