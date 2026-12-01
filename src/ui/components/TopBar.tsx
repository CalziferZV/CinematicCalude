import { useState } from 'react';
import { PRESETS } from '../../engine';
import type { StatusMessage } from '../../runtime/protocol';
import type { Snapshot, UniverseSpec } from '../hooks/useSimulation';

const SPEEDS = [1, 2, 4, 8, 16, 32, 64];

function seasonLabel(phase: number): string {
  if (phase < 0.25) return 'primavera';
  if (phase < 0.5) return 'verano';
  if (phase < 0.75) return 'otoño';
  return 'invierno';
}

interface Props {
  universe: UniverseSpec;
  status: StatusMessage | null;
  snapshot: Snapshot | null;
  speed: number;
  onSpeed: (v: number) => void;
  onNew: (spec: UniverseSpec) => void;
  onPlay: () => void;
  onPause: () => void;
  onStep: (n: number) => void;
  onAbout: () => void;
}

export function TopBar({ universe, status, snapshot, speed, onSpeed, onNew, onPlay, onPause, onStep, onAbout }: Props) {
  const [presetId, setPresetId] = useState(universe.presetId);
  const [seed, setSeed] = useState(String(universe.seed));
  const running = status?.running ?? false;
  const target = 20 * speed;
  const slow = running && status && status.tps < target * 0.8;
  const preset = PRESETS.find((p) => p.id === presetId);

  return (
    <header className="gutter-x flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-800 bg-ink-900/70 py-2 backdrop-blur">
      <div className="flex items-baseline gap-2">
        <h1 className="text-lg font-bold tracking-[0.2em] text-ink-100">
          POLIS<span className="text-ember">-0</span>
        </h1>
        <span className="hidden text-xs text-ink-400 2xl:inline">sandbox sociopolítica emergente</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
          className="rounded-lg border border-ink-600 bg-ink-800 px-2 py-1.5 text-xs text-ink-100"
          title={preset?.description}
          aria-label="Entorno"
        >
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-ink-400">
          semilla
          <input
            value={seed}
            onChange={(e) => setSeed(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))}
            className="num w-20 rounded-lg border border-ink-600 bg-ink-800 px-2 py-1.5 text-xs text-ink-100"
            aria-label="Semilla"
          />
        </label>
        <button className="btn" title="Semilla aleatoria" onClick={() => setSeed(String(Math.floor(Math.random() * 1e6)))}>
          ⟳
        </button>
        <button className="btn btn-primary" onClick={() => onNew({ presetId, seed: Number(seed) || 1 })}>
          Nuevo universo
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        {running ? (
          <button className="btn min-w-[76px] whitespace-nowrap" onClick={onPause}>
            ❚❚ Pausa
          </button>
        ) : (
          <button className="btn min-w-[76px] whitespace-nowrap" onClick={onPlay}>
            ▶ Seguir
          </button>
        )}
        <button className="btn" onClick={() => onStep(1)} disabled={running} title="Avanzar 1 tick">
          +1
        </button>
        <button className="btn" onClick={() => onStep(30)} disabled={running} title="Avanzar 30 ticks">
          +30
        </button>
        <div className="ml-1 flex overflow-hidden rounded-lg border border-ink-600">
          {SPEEDS.map((s) => (
            <button
              key={s}
              onClick={() => onSpeed(s)}
              className={`num px-2 py-1.5 text-[11px] transition ${s === speed ? 'bg-ember/20 text-ember' : 'bg-ink-800 text-ink-300 hover:bg-ink-700'}`}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <div className="ml-auto flex items-center gap-3 text-xs">
        <div className="flex flex-col leading-tight">
          <span className="label">tiempo</span>
          <span className="num text-ink-100">
            año {snapshot ? snapshot.year.toFixed(1) : '0.0'} · {snapshot ? seasonLabel(snapshot.seasonPhase) : '—'}
          </span>
        </div>
        <div className="flex flex-col leading-tight">
          <span className="label">población</span>
          <span className="num text-ink-100">{status?.population ?? 0}</span>
        </div>
        <div className="flex flex-col leading-tight" title="ticks por segundo reales (objetivo: 20 × velocidad)">
          <span className="label">ticks/s</span>
          <span className={`num ${slow ? 'text-ember' : 'text-ink-100'}`}>
            {status ? Math.round(status.tps) : 0}
            <span className="text-ink-500">/{target}</span>
          </span>
        </div>
        <button className="btn" onClick={onAbout} title="Qué es esto">
          ?
        </button>
      </div>
    </header>
  );
}
