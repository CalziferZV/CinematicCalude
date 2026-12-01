import type { Snapshot } from '../hooks/useSimulation';
import { LineChart, SegmentedBar, StatTile, formatNumber } from './charts';
import { signalCss } from '../render/palette';
import { agentName } from '../../observer/names';

interface Props {
  snapshot: Snapshot | null;
  seasonPeriod: number;
  onSelectAgent: (id: number) => void;
}

const PHYSICAL: [string, string][] = [
  ['GATHER', 'recolectar'],
  ['MOVE_RICHEST', 'ir a mejor celda'],
  ['REST', 'descansar'],
  ['MOVE_EXPLORE', 'explorar'],
  ['MOVE_TOWARD', 'acercarse'],
  ['MOVE_AWAY', 'alejarse'],
];
const SOCIAL: [string, string][] = [
  ['NONE', 'nada'],
  ['ATTACH', 'vincularse'],
  ['EMIT', 'imitar señal'],
  ['TRANSFER', 'transferir'],
  ['TAKE', 'tomar'],
];

export function MetricsPanel({ snapshot: s, seasonPeriod, onSelectAgent }: Props) {
  if (!s) return <div className="p-3 text-sm text-ink-400">Esperando telemetría…</div>;
  const series = s.series;
  const xs = series.map((p) => p.tick / seasonPeriod);
  const col = <K extends keyof (typeof series)[number]>(k: K) => series.map((p) => p[k] as number);
  const st = s.structure;

  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto px-3 py-3">
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <StatTile label="Población" value={formatNumber(s.population.alive)} trend={col('population')} />
        <StatTile label="Desigualdad (Gini)" value={s.economy.giniWealth.toFixed(2)} trend={col('giniWealth')} hint="0 = igualdad perfecta, 1 = uno lo tiene todo" />
        <StatTile label="Máx. seguidores" value={String(st.maxFollowers)} trend={col('maxFollowers')} />
        <StatTile label="Vinculados" value={`${Math.round(st.bondedFraction * 100)}%`} trend={col('bondedFraction')} />
        <StatTile label="Consentimiento" value={s.cognition.consentCoercionRatio.toFixed(2)} trend={col('consent')} hint="Confianza / (confianza + miedo) en los vínculos" />
        <StatTile label="Comunidades" value={String(st.clusterCount)} trend={col('clusters')} />
        <StatTile
          label="Persistencia de vínculos"
          value={`${Math.round(st.bondPersistence * 100)}%`}
          trend={col('bondPersistence')}
          hint="Vínculos que se mantienen (mismo seguidor y mismo seguido) entre dos mediciones, ~30 ticks"
        />
        <StatTile label="Altruismo (ρ medio)" value={s.cognition.meanOtherRegard.toFixed(3)} hint="Gen de consideración por otros; partió de ~0.01" />
        <StatTile label="Reflejo de ayuda" value={s.cognition.meanHelpReflex.toFixed(2)} hint="Propensión heredable a defender a quien se tiene confianza" />
        <StatTile label="Generación máx." value={String(s.population.maxGeneration)} />
        <StatTile label="Profundidad jerárquica" value={String(st.maxDepth)} hint="Niveles de seguimiento contando solo nodos que ramifican (≥2 seguidores)" />
        <StatTile label="Vínculos con miedo" value={`${Math.round(st.fearBondFraction * 100)}%`} hint="Vínculos en los que el seguidor teme más de lo que confía en el seguido" />
        <StatTile label="Defensas colectivas" value={String(s.conflict.collectiveDefenses)} hint="Ataques con 3 o más defensores en la última ventana" />
      </section>

      <section className="grid grid-cols-1 gap-4">
        <LineChart title="Población" xs={xs} series={[{ name: 'agentes', values: col('population') }]} />
        <LineChart
          title="Cooperación y depredación"
          subtitle="por 100 agentes y 100 ticks"
          xs={xs}
          series={[
            { name: 'regalos', values: col('transfersPerCapita') },
            { name: 'tomas', values: col('takesPerCapita') },
          ]}
          digits={1}
        />
        <LineChart title="Desigualdad del bienestar (Gini)" xs={xs} series={[{ name: 'Gini', values: col('giniWealth') }]} digits={2} yMin={0} />
        <LineChart title="Seguidores del nodo mayor" xs={xs} series={[{ name: 'seguidores', values: col('maxFollowers') }]} yMin={0} />
        <LineChart title="Consentimiento en los vínculos" subtitle="1 = solo confianza · 0 = solo miedo" xs={xs} series={[{ name: 'consentimiento', values: col('consent') }]} digits={2} yMin={0} yMax={1} />
        <LineChart title="Stock vegetal (fracción de la capacidad)" xs={xs} series={[{ name: 'stock', values: col('stockRatio') }]} digits={2} yMin={0} />
      </section>

      <section className="space-y-3">
        <SegmentedBar title="Acción física (última ventana)" parts={PHYSICAL.map(([k, name]) => ({ name, value: s.cognition.actionShare[k] ?? 0 }))} />
        <SegmentedBar title="Acción social (última ventana)" parts={SOCIAL.map(([k, name]) => ({ name, value: s.cognition.actionShare[k] ?? 0 }))} />
      </section>

      <section>
        <h3 className="mb-1.5 text-xs font-semibold text-ink-100">Nodos con más seguidores</h3>
        {st.hubs.length === 0 ? (
          <p className="text-xs text-ink-400">Ningún agente tiene 3 o más seguidores ahora mismo.</p>
        ) : (
          <table className="w-full text-[11px]">
            <thead className="text-ink-400">
              <tr className="text-left">
                <th className="py-1 font-medium">agente</th>
                <th className="py-1 text-right font-medium">seguid.</th>
                <th className="py-1 text-right font-medium">red</th>
                <th className="py-1 text-right font-medium">confianza</th>
                <th className="py-1 text-right font-medium">miedo</th>
                <th className="py-1 text-right font-medium">redistr.</th>
              </tr>
            </thead>
            <tbody className="num text-ink-200">
              {st.hubs.slice(0, 8).map((h) => (
                <tr key={h.id} className="border-t border-ink-800 hover:bg-ink-800/60">
                  <td className="py-1">
                    <button className="flex items-center gap-1.5 text-ink-100 hover:text-ember" onClick={() => onSelectAgent(h.id)}>
                      <i className="inline-block h-2 w-2 rounded-full" style={{ background: signalCss(h.signal) }} />
                      {agentName(h.id)} <span className="text-ink-400">#{h.id}</span>
                    </button>
                  </td>
                  <td className="py-1 text-right">{h.followers}</td>
                  <td className="py-1 text-right">{h.subtreeSize}</td>
                  <td className="py-1 text-right">{h.trustIn.toFixed(2)}</td>
                  <td className="py-1 text-right">{h.fearIn.toFixed(2)}</td>
                  <td className="py-1 text-right">{h.redistributionRatio.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h3 className="mb-1.5 text-xs font-semibold text-ink-100">Comunidades más grandes</h3>
        {st.clusters.length === 0 ? (
          <p className="text-xs text-ink-400">No hay comunidades de 4 o más miembros.</p>
        ) : (
          <table className="w-full text-[11px]">
            <thead className="text-ink-400">
              <tr className="text-left">
                <th className="py-1 font-medium">comunidad</th>
                <th className="py-1 text-right font-medium">miembros</th>
                <th className="py-1 text-right font-medium">conf. interna</th>
                <th className="py-1 text-right font-medium">Gini</th>
                <th className="py-1 text-right font-medium">nodo</th>
              </tr>
            </thead>
            <tbody className="num text-ink-200">
              {st.clusters.slice(0, 8).map((c) => (
                <tr key={c.id} className="border-t border-ink-800">
                  <td className="py-1">
                    <span className="flex items-center gap-1.5">
                      <i className="inline-block h-2 w-2 rounded-full" style={{ background: signalCss(c.meanSignal) }} />C{c.id}
                    </span>
                  </td>
                  <td className="py-1 text-right">{c.size}</td>
                  <td className="py-1 text-right">{c.internalTrust.toFixed(2)}</td>
                  <td className="py-1 text-right">{c.giniWealth.toFixed(2)}</td>
                  <td className="py-1 text-right">
                    {c.hubId !== null ? (
                      <button className="hover:text-ember" onClick={() => onSelectAgent(c.hubId!)}>
                        {agentName(c.hubId)} #{c.hubId}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
