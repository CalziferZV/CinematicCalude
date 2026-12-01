/**
 * Ejecución sin interfaz de un universo, imprimiendo la telemetría periódica
 * y los hitos emergentes. Uso:
 *   npm run sim -- --seed 7 --ticks 24000 --every 1200 [--events]
 */
import { createWorld, step, view } from '../src/engine';
import { TelemetryCollector } from '../src/telemetry';

function arg(name: string, def: number): number {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
}
const showEvents = process.argv.includes('--events');
const seed = arg('seed', 1);
const ticks = arg('ticks', 12000);
const every = arg('every', 1200);
const snapshotEvery = 30;

const world = createWorld({ seed });
const collector = new TelemetryCollector({ runId: `seed-${seed}` });
const eventCounts = new Map<string, number>();
let t0 = performance.now();
let lastLine = 0;

console.log(`POLIS-0 · semilla ${seed} · ${ticks} ticks`);
for (let t = 0; t < ticks; t++) {
  step(world);
  collector.observeTick(view(world));
  if (world.tick % snapshotEvery !== 0 && t !== ticks - 1) continue;
  const s = collector.collect(view(world));
  for (const e of s.events) {
    eventCounts.set(e.kind, (eventCounts.get(e.kind) ?? 0) + 1);
    if (showEvents) console.log(`   · [${e.tick}] ${e.kind}: ${e.description}`);
  }
  if (world.tick - lastLine >= every || world.agents.length === 0) {
    lastLine = world.tick;
    const ms = (performance.now() - t0) / every;
    t0 = performance.now();
    const st = s.structure;
    const ec = s.economy;
    const top = st.hubs[0];
    const share = (k: string) => (100 * (s.cognition.actionShare[k] ?? 0)).toFixed(0).padStart(2);
    console.log(
      `año ${s.year.toFixed(1).padStart(5)} N=${String(s.population.alive).padStart(4)} ` +
        `E=${ec.meanEnergy.toFixed(0)} W=${ec.meanWealth.toFixed(0)} gini=${ec.giniWealth.toFixed(2)} ` +
        `tr=${ec.transfers} recip=${ec.reciprocity.toFixed(2)} tk=${s.conflict.takes} ok=${s.conflict.takeSuccessRate.toFixed(2)} def3=${s.conflict.collectiveDefenses} ` +
        `vinc=${(st.bondedFraction * 100).toFixed(0)}% mut=${(st.mutualBondFraction * 100).toFixed(0)}% hubs=${st.hubCount} maxF=${st.maxFollowers} prof=${st.maxDepth} ` +
        `centr=${st.degreeCentralization.toFixed(3)} clus=${st.clusterCount} mayor=${(st.largestClusterShare * 100).toFixed(0)}% ` +
        `consent=${s.cognition.consentCoercionRatio.toFixed(2)} T=${s.cognition.meanTrust.toFixed(2)} sig=${s.signals.entropy.toFixed(2)} ` +
        `${ms.toFixed(1)}ms`,
    );
    console.log(
      `        fís: GATH ${share('GATHER')} REST ${share('REST')} RICH ${share('MOVE_RICHEST')} EXPL ${share('MOVE_EXPLORE')} TOW ${share('MOVE_TOWARD')} AWAY ${share('MOVE_AWAY')}` +
        ` | soc: NONE ${share('NONE')} TRANS ${share('TRANSFER')} TAKE ${share('TAKE')} ATT ${share('ATTACH')} EMIT ${share('EMIT')}` +
        (top ? ` | hub#${top.id} f=${top.followers} sub=${top.subtreeSize} in=${top.inflowRate.toFixed(2)} out=${top.outflowRate.toFixed(2)} T=${top.trustIn.toFixed(2)} F=${top.fearIn.toFixed(2)}` : ''),
    );
  }
  if (world.agents.length === 0) break;
}
console.log('Hitos:', [...eventCounts.entries()].map(([k, v]) => `${k}=${v}`).join(' '));
