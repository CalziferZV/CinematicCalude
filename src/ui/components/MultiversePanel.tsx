import { useState } from 'react';
import { PRESETS } from '../../engine';
import { buildComparisonContext } from '../../observer';
import type { Snapshot } from '../hooks/useSimulation';

export interface MultiverseRun {
  preset: string;
  seed: number;
  ticks: number;
  survived: boolean;
  final: Record<string, number>;
  means: Record<string, number>;
  events: Record<string, number>;
}

export interface MultiverseSummaryRow {
  preset: string;
  runs: number;
  survival: number;
  [metric: string]: number | string;
}

export interface MultiverseReport {
  kind: 'polis0-multiverse';
  version: 1;
  createdAt: string;
  ticks: number;
  runs: MultiverseRun[];
  summary: MultiverseSummaryRow[];
}

interface Props {
  snapshot: Snapshot | null;
  onCompare: (context: string, label: string) => void;
}

const COLUMNS: [string, string, number][] = [
  ['survival', 'superviv.', 2],
  ['population', 'población', 0],
  ['gini', 'Gini', 2],
  ['takes', 'tomas', 1],
  ['transfers', 'regalos', 1],
  ['bonded', 'vinculados', 2],
  ['maxFollowers', 'máx. seg.', 1],
  ['consent', 'consent.', 2],
  ['fearBonds', 'v. miedo', 2],
  ['otherRegard', 'ρ', 3],
];

type SaveFn = { save(args: { filename: string; data: Blob | string }): Promise<unknown> };

/** Descarga un JSON: con la capacidad de la plataforma si existe, si no con un enlace. */
async function download(name: string, data: unknown): Promise<string> {
  const json = JSON.stringify(data, null, 2);
  const c = (globalThis as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (c && typeof c.use === 'function') {
    const downloads = (await c.use('downloads').catch(() => null)) as SaveFn | null;
    if (downloads) {
      try {
        await downloads.save({ filename: name, data: new Blob([json], { type: 'application/json' }) });
        return 'Descarga ofrecida.';
      } catch {
        return 'La descarga no se completó.';
      }
    }
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'Descarga iniciada.';
}

export function MultiversePanel({ snapshot, onCompare }: Props) {
  const [report, setReport] = useState<MultiverseReport | null>(null);
  const [error, setError] = useState('');
  const [saveNote, setSaveNote] = useState('');

  const accept = (data: MultiverseReport) => {
    if (data.kind !== 'polis0-multiverse' || !Array.isArray(data.summary)) throw new Error('No es un informe de multiverso de POLIS-0.');
    setReport(data);
  };
  const load = async (file: File) => {
    setError('');
    try {
      accept(JSON.parse(await file.text()) as MultiverseReport);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const loadReference = async () => {
    setError('');
    try {
      const res = await fetch('./multiverso-referencia.json');
      if (!res.ok) throw new Error(`No se pudo cargar el informe de referencia (${res.status}).`);
      accept((await res.json()) as MultiverseReport);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto px-3 py-3 text-xs">
      <section className="space-y-2 text-ink-300">
        <h3 className="text-sm font-semibold text-ink-100">Multiverso</h3>
        <p>
          Un solo universo no puede decir qué forma de organización es «mejor»: depende del entorno y del azar. El modo multiverso ejecuta muchos universos sin interfaz,
          variando entorno y semilla, y resume qué emerge en cada caso.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={loadReference}>
            Ver el multiverso de referencia
          </button>
          <label className="btn cursor-pointer">
            Cargar un informe (.json)
            <input type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
          </label>
        </div>
        <p className="text-ink-400">
          El de referencia son 14 universos (7 entornos × 2 semillas × 12 años). Para generar los tuyos, con POLIS-0 instalado en local:
        </p>
        <pre className="overflow-x-auto rounded-lg border border-ink-800 bg-ink-950 p-2 font-mono text-[11px] text-ink-200">
          npm run batch -- --presets templado,hostil,escasez --seeds 1-6 --ticks 24000
        </pre>
        {error && <p className="text-blood">{error}</p>}
      </section>

      {report && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-ink-100">
              {report.runs.length} universos · {report.ticks} ticks cada uno
            </h3>
            <button
              className="btn btn-primary"
              onClick={() =>
                onCompare(
                  buildComparisonContext({ ticks: report.ticks, presets: PRESETS.map((p) => ({ id: p.id, description: p.description })), summary: report.summary, runs: report.runs.map((r) => ({ preset: r.preset, seed: r.seed, survived: r.survived, final: r.final, events: r.events })) }),
                  `${report.runs.length} universos (${report.summary.map((r) => r.preset).join(', ')})`,
                )
              }
            >
              Pedir al Cronista que compare
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="text-ink-400">
                <tr className="text-left">
                  <th className="py-1 font-medium">entorno</th>
                  <th className="py-1 text-right font-medium">n</th>
                  {COLUMNS.map(([, label]) => (
                    <th key={label} className="py-1 text-right font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="num text-ink-200">
                {report.summary.map((row) => (
                  <tr key={row.preset} className="border-t border-ink-800">
                    <td className="py-1 text-ink-100">{PRESETS.find((p) => p.id === row.preset)?.name ?? row.preset}</td>
                    <td className="py-1 text-right">{row.runs}</td>
                    {COLUMNS.map(([k, , d]) => (
                      <td key={k} className="py-1 text-right">
                        {typeof row[k] === 'number' ? (row[k] as number).toFixed(d) : '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-ink-500">Medias por entorno sobre la segunda mitad de cada ejecución (tomas y regalos por 100 agentes y 100 ticks).</p>
        </section>
      )}

      <section className="space-y-2 border-t border-ink-800 pt-3 text-ink-300">
        <h3 className="font-semibold text-ink-100">Exportar</h3>
        <p>Descarga el snapshot de telemetría actual (lo mismo que ve el Cronista) para analizarlo fuera.</p>
        <button className="btn" disabled={!snapshot} onClick={async () => snapshot && setSaveNote(await download(`polis0-${snapshot.runId}-t${snapshot.tick}.json`, snapshot))}>
          Descargar snapshot
        </button>
        {saveNote && <p className="text-[11px] text-ink-400">{saveNote}</p>}
      </section>
    </div>
  );
}
