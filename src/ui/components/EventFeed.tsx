import type { ReadonlyEvent } from '../hooks/useSimulation';
import { agentName } from '../../observer/names';

const KIND_STYLE: Record<string, { icon: string; color: string; label: string }> = {
  FIRST_TRANSFER: { icon: '◇', color: 'text-moss', label: 'primera transferencia' },
  FIRST_TAKE: { icon: '✕', color: 'text-blood', label: 'primera apropiación' },
  FIRST_BOND: { icon: '⟜', color: 'text-ink-200', label: 'primer vínculo' },
  RECIPROCAL_PAIR: { icon: '⇄', color: 'text-moss', label: 'reciprocidad' },
  COLLECTIVE_DEFENSE: { icon: '◎', color: 'text-ink-100', label: 'defensa colectiva' },
  HUB_EMERGED: { icon: '✦', color: 'text-ember', label: 'nodo emergente' },
  HUB_COLLAPSED: { icon: '✧', color: 'text-ink-400', label: 'caída de nodo' },
  HUB_SUCCESSION: { icon: '♛', color: 'text-ember', label: 'sucesión' },
  DEPTH_INCREASED: { icon: '⋮', color: 'text-ember', label: 'jerarquía más profunda' },
  MASS_DETACHMENT: { icon: '⚡', color: 'text-blood', label: 'desvinculación masiva' },
  REDISTRIBUTION_PULSE: { icon: '⟲', color: 'text-moss', label: 'redistribución' },
  CLUSTER_SPLIT: { icon: '⟡', color: 'text-tide', label: 'escisión' },
  CLUSTER_MERGE: { icon: '⊕', color: 'text-tide', label: 'fusión' },
  SIGNAL_CONVERGENCE: { icon: '◐', color: 'text-tide', label: 'convergencia de señales' },
  INTERGROUP_CONFLICT: { icon: '⚔', color: 'text-blood', label: 'conflicto intergrupal' },
  FAMINE: { icon: '☠', color: 'text-ember', label: 'hambruna' },
  POPULATION_CRASH: { icon: '▼', color: 'text-blood', label: 'colapso demográfico' },
  ECO_DEGRADATION: { icon: '◌', color: 'text-ember', label: 'degradación ecológica' },
  STAGNATION: { icon: '═', color: 'text-ink-400', label: 'estancamiento' },
  EXTINCTION: { icon: '∅', color: 'text-blood', label: 'extinción' },
};

interface Props {
  events: readonly ReadonlyEvent[];
  seasonPeriod: number;
  onFocus: (e: ReadonlyEvent) => void;
  onSelectAgent: (id: number) => void;
}

export function EventFeed({ events, seasonPeriod, onFocus, onSelectAgent }: Props) {
  const list = [...events].reverse();
  return (
    <div className="h-full min-h-0 overflow-y-auto px-3 py-3">
      {list.length === 0 && <p className="text-sm text-ink-400">Aún no hay hitos. Los detectores observan la telemetría con histéresis para no confundir ruido con estructura.</p>}
      <ol className="space-y-2">
        {list.map((e) => {
          const st = KIND_STYLE[e.kind] ?? { icon: '•', color: 'text-ink-300', label: e.kind };
          return (
            <li key={e.id} className="rounded-lg border border-ink-800 bg-ink-850/70 px-2.5 py-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className={`flex items-center gap-1.5 font-semibold ${st.color}`}>
                  <span aria-hidden>{st.icon}</span>
                  {st.label}
                </span>
                <span className="num text-ink-500">año {(e.tick / seasonPeriod).toFixed(1)}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-200">{e.description}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {e.location && (
                  <button className="chip bg-ink-700/70 text-ink-200 hover:bg-ink-600" onClick={() => onFocus(e)}>
                    ver lugar
                  </button>
                )}
                {e.actors.slice(0, 3).map((id) => (
                  <button key={id} className="chip num bg-ink-700/70 text-ink-200 hover:bg-ink-600" onClick={() => onSelectAgent(id)}>
                    {agentName(id)} #{id}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
