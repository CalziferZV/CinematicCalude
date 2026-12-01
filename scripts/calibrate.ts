// Calibración: aplica un parche JSON a la configuración y resume la dinámica cada 2 años.
// Uso: node scripts/exec.mjs scripts/calibrate.ts --label base --ticks 14400 --patch '{"seed":7}'
import { createWorld, step, view } from '../src/engine';
import { TelemetryCollector } from '../src/telemetry';
const patch = JSON.parse(process.argv[process.argv.indexOf('--patch') + 1] ?? '{}');
const ticks = Number(process.argv[process.argv.indexOf('--ticks') + 1] ?? 14400);
const label = process.argv[process.argv.indexOf('--label') + 1] ?? 'v';
const w = createWorld(patch);
const c = new TelemetryCollector();
const ev = new Map<string, number>();
const out: string[] = [];
for (let t = 0; t < ticks; t++) {
  step(w);
  c.observeTick(view(w));
  if (w.tick % 30 !== 0) continue;
  const s = c.collect(view(w));
  for (const e of s.events) ev.set(e.kind, (ev.get(e.kind) ?? 0) + 1);
  if (w.tick % 2400 === 0) {
    const st = s.structure, ec = s.economy, a = s.cognition.actionShare;
    const top = st.hubs[0];
    out.push(`[${label}] y${s.year.toFixed(0).padStart(2)} N=${s.population.alive} E=${ec.meanEnergy.toFixed(0)} W=${ec.meanWealth.toFixed(0)} M=${(ec.totalCarried / Math.max(1, s.population.alive)).toFixed(1)} g=${ec.giniWealth.toFixed(2)} tr=${ec.transfers} tk=${s.conflict.takes} d3=${s.conflict.collectiveDefenses} vinc=${(st.bondedFraction * 100).toFixed(0)} hubs=${st.hubCount} maxF=${st.maxFollowers} c=${st.degreeCentralization.toFixed(3)} cl=${st.clusterCount} big=${(st.largestClusterShare * 100).toFixed(0)} cons=${s.cognition.consentCoercionRatio.toFixed(2)} rho=${s.cognition.meanOtherRegard.toFixed(3)} d=${s.cognition.meanHelpReflex.toFixed(2)} | TR=${(100 * a.TRANSFER).toFixed(0)} TK=${(100 * a.TAKE).toFixed(0)} AT=${(100 * a.ATTACH).toFixed(0)} EM=${(100 * a.EMIT).toFixed(0)} NO=${(100 * a.NONE).toFixed(0)} TOW=${(100 * a.MOVE_TOWARD).toFixed(0)}${top ? ` hub f=${top.followers} in=${top.inflowRate.toFixed(2)} out=${top.outflowRate.toFixed(2)} T=${top.trustIn.toFixed(2)}` : ''}`);
  }
  if (w.agents.length === 0) { out.push(`[${label}] EXTINCIÓN t=${w.tick}`); break; }
}
out.push(`[${label}] hitos: ` + [...ev.entries()].map(([k, v]) => `${k}=${v}`).join(' '));
console.log(out.join('\n'));
