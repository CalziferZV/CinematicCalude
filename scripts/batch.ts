/**
 * Modo multiverso: ejecuta muchos universos sin interfaz (entornos x semillas)
 * en paralelo y resume qué emerge en cada entorno.
 *
 *   npm run batch -- --presets templado,hostil,escasez --seeds 1-6 --ticks 24000 --jobs 4
 *
 * Escribe runs/multiverso-<fecha>.json (cargable en la pestaña Multiverso de la
 * app, donde el Cronista puede compararlos) y un .csv con una fila por universo.
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { PRESETS, createWorld, presetById, step, view } from '../src/engine';
import { TelemetryCollector } from '../src/telemetry';

interface Job {
  preset: string;
  seed: number;
  ticks: number;
}

interface RunResult {
  preset: string;
  seed: number;
  ticks: number;
  survived: boolean;
  final: Record<string, number>;
  means: Record<string, number>;
  events: Record<string, number>;
}

function runJob(job: Job): RunResult {
  const preset = presetById(job.preset);
  const world = createWorld({ ...preset.patch, seed: job.seed });
  const collector = new TelemetryCollector({ runId: `${job.preset}-${job.seed}` });
  const events: Record<string, number> = {};
  const acc: Record<string, number> = {};
  let samples = 0;
  let last = collector.collect(view(world));
  const half = job.ticks / 2;
  for (let t = 0; t < job.ticks; t++) {
    step(world);
    collector.observeTick(view(world));
    if (world.tick % 30 !== 0) continue;
    const s = collector.collect(view(world));
    last = s;
    for (const e of s.events) events[e.kind] = (events[e.kind] ?? 0) + 1;
    if (t >= half && s.population.alive > 0) {
      const n = s.population.alive;
      const add = (k: string, v: number) => (acc[k] = (acc[k] ?? 0) + v);
      add('population', n);
      add('gini', s.economy.giniWealth);
      add('takes', (s.conflict.takes * 10000) / (n * 30));
      add('transfers', (s.economy.transfers * 10000) / (n * 30));
      add('bonded', s.structure.bondedFraction);
      add('maxFollowers', s.structure.maxFollowers);
      add('centralization', s.structure.degreeCentralization);
      add('depth', s.structure.maxDepth);
      add('consent', s.cognition.consentCoercionRatio);
      add('fearBonds', s.structure.fearBondFraction);
      add('clusters', s.structure.clusterCount);
      add('largestCluster', s.structure.largestClusterShare);
      add('collectiveDefenses', s.conflict.collectiveDefenses);
      add('meanEnergy', s.economy.meanEnergy);
      samples++;
    }
    if (world.agents.length === 0) break;
  }
  const means: Record<string, number> = {};
  for (const [k, v] of Object.entries(acc)) means[k] = v / Math.max(1, samples);
  return {
    preset: job.preset,
    seed: job.seed,
    ticks: world.tick,
    survived: world.agents.length > 0,
    final: {
      population: last.population.alive,
      gini: last.economy.giniWealth,
      maxFollowers: last.structure.maxFollowers,
      otherRegard: last.cognition.meanOtherRegard,
      helpReflex: last.cognition.meanHelpReflex,
      maxGeneration: last.population.maxGeneration,
      degradedLand: last.ecology.degradedFraction,
    },
    means,
    events,
  };
}

function parseSeeds(spec: string): number[] {
  const out: number[] = [];
  for (const part of spec.split(',')) {
    const m = /^(\d+)-(\d+)$/.exec(part.trim());
    if (m) for (let s = Number(m[1]); s <= Number(m[2]); s++) out.push(s);
    else if (part.trim()) out.push(Number(part.trim()));
  }
  return out;
}

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

async function main(): Promise<void> {
  const presets = arg('presets', PRESETS.map((p) => p.id).join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  for (const p of presets) if (!PRESETS.some((x) => x.id === p)) throw new Error(`Entorno desconocido: ${p}. Disponibles: ${PRESETS.map((x) => x.id).join(', ')}`);
  const seeds = parseSeeds(arg('seeds', '1-3'));
  const ticks = Number(arg('ticks', '24000'));
  const jobsN = Math.max(1, Math.min(Number(arg('jobs', String(Math.max(1, cpus().length - 1)))), 32));
  const jobs: Job[] = [];
  for (const preset of presets) for (const seed of seeds) jobs.push({ preset, seed, ticks });
  console.log(`Multiverso: ${jobs.length} universos (${presets.join(', ')} × semillas ${seeds.join(',')}) · ${ticks} ticks · ${jobsN} hilos`);

  const results: RunResult[] = [];
  let next = 0;
  const t0 = Date.now();
  await new Promise<void>((resolveAll, reject) => {
    let active = 0;
    const launch = () => {
      if (next >= jobs.length) {
        if (active === 0) resolveAll();
        return;
      }
      const job = jobs[next++];
      active++;
      const w = new Worker(new URL(import.meta.url), { workerData: job });
      w.once('message', (r: RunResult) => {
        results.push(r);
        console.log(
          `  ✓ ${r.preset.padEnd(10)} semilla ${String(r.seed).padStart(3)} · ${r.survived ? 'sobrevive' : 'EXTINGUIDO'} · pob ${Math.round(r.means.population ?? 0)} · Gini ${(r.means.gini ?? 0).toFixed(2)} · máx.seg ${(r.means.maxFollowers ?? 0).toFixed(1)} · ρ ${r.final.otherRegard.toFixed(3)} (${results.length}/${jobs.length})`,
        );
      });
      w.once('error', reject);
      w.once('exit', () => {
        active--;
        launch();
      });
    };
    for (let k = 0; k < Math.min(jobsN, jobs.length); k++) launch();
  });
  results.sort((a, b) => presets.indexOf(a.preset) - presets.indexOf(b.preset) || a.seed - b.seed);

  // Resumen por entorno
  const metricKeys = ['population', 'gini', 'takes', 'transfers', 'bonded', 'maxFollowers', 'centralization', 'depth', 'consent', 'fearBonds', 'clusters', 'largestCluster', 'collectiveDefenses', 'meanEnergy'];
  const summary = presets.map((preset) => {
    const rs = results.filter((r) => r.preset === preset);
    const row: Record<string, number | string> = { preset, runs: rs.length, survival: rs.filter((r) => r.survived).length / Math.max(1, rs.length) };
    for (const k of metricKeys) row[k] = rs.reduce((s, r) => s + (r.means[k] ?? 0), 0) / Math.max(1, rs.length);
    row.otherRegard = rs.reduce((s, r) => s + r.final.otherRegard, 0) / Math.max(1, rs.length);
    row.helpReflex = rs.reduce((s, r) => s + r.final.helpReflex, 0) / Math.max(1, rs.length);
    return row;
  });

  const report = { kind: 'polis0-multiverse', version: 1, createdAt: new Date().toISOString(), ticks, runs: results, summary };
  const dir = join(process.cwd(), 'runs');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = arg('out', join(dir, `multiverso-${stamp}.json`));
  writeFileSync(out, JSON.stringify(report, null, 2));
  const csvCols = ['preset', 'seed', 'survived', ...metricKeys.map((k) => `mean_${k}`), 'final_population', 'final_otherRegard', 'final_helpReflex', 'final_maxGeneration'];
  const csv = [csvCols.join(',')]
    .concat(
      results.map((r) =>
        [r.preset, r.seed, r.survived ? 1 : 0, ...metricKeys.map((k) => (r.means[k] ?? 0).toFixed(4)), r.final.population, r.final.otherRegard.toFixed(4), r.final.helpReflex.toFixed(4), r.final.maxGeneration].join(','),
      ),
    )
    .join('\n');
  writeFileSync(out.replace(/\.json$/, '.csv'), csv + '\n');

  console.log(`\nResumen por entorno (medias de la segunda mitad; tomas/regalos por 100 agentes y 100 ticks):`);
  console.table(
    summary.map((r) => ({
      entorno: r.preset,
      n: r.runs,
      superv: (r.survival as number).toFixed(2),
      pob: Math.round(r.population as number),
      gini: (r.gini as number).toFixed(2),
      tomas: (r.takes as number).toFixed(1),
      regalos: (r.transfers as number).toFixed(1),
      vinc: (r.bonded as number).toFixed(2),
      maxSeg: (r.maxFollowers as number).toFixed(1),
      prof: (r.depth as number).toFixed(1),
      consent: (r.consent as number).toFixed(2),
      rho: (r.otherRegard as number).toFixed(3),
    })),
  );
  console.log(`Informe: ${out} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}

if (isMainThread) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  parentPort!.postMessage(runJob(workerData as Job));
}
