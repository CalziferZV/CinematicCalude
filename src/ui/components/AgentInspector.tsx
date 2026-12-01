import type { AgentInspection } from '../../engine';
import { signalCss } from '../render/palette';
import { agentName } from '../../observer/names';

const SLOT_LABEL: Record<string, string> = {
  GATHER: 'recolectar',
  REST: 'descansar',
  MOVE_RICHEST: 'ir a mejor celda',
  MOVE_EXPLORE: 'explorar',
  MOVE_TOWARD: 'acercarse',
  MOVE_AWAY: 'alejarse',
  NONE: 'nada (social)',
  TRANSFER: 'transferir',
  TAKE: 'tomar',
  ATTACH: 'vincularse',
  EMIT: 'imitar señal',
};

interface Props {
  data: AgentInspection | null;
  selectedId: number | null;
  follow: boolean;
  onFollow: (v: boolean) => void;
  onSelect: (id: number | null) => void;
  seasonPeriod: number;
  carryCapacity: number;
}

function Bar({ value, max = 1, color = '#338ced' }: { value: number; max?: number; color?: string }) {
  const w = Math.max(0, Math.min(1, value / max)) * 100;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-800">
      <div className="h-full rounded-full" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

export function AgentInspector({ data, selectedId, follow, onFollow, onSelect, seasonPeriod, carryCapacity }: Props) {
  if (selectedId === null) {
    return <div className="p-3 text-sm text-ink-400">Haz clic sobre un punto del mapa para inspeccionar a ese agente: su cuerpo, sus propensiones aprendidas y su memoria social.</div>;
  }
  if (!data) {
    return (
      <div className="space-y-2 p-3 text-sm text-ink-400">
        <p>{agentName(selectedId)} (#{selectedId}) ya no existe (o aún no hay datos).</p>
        <button className="btn" onClick={() => onSelect(null)}>
          Cerrar
        </button>
      </div>
    );
  }
  const physical = data.propensities.slice(0, 6);
  const social = data.propensities.slice(6);
  return (
    <div className="h-full min-h-0 space-y-4 overflow-y-auto px-3 py-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block h-4 w-4 rounded-full border border-ink-500" style={{ background: signalCss(data.signal) }} />
          <div>
            <div className="text-sm font-semibold text-ink-100">
              {agentName(data.id)} <span className="num text-ink-400">#{data.id}</span>
            </div>
            <div className="text-[11px] text-ink-400">
              generación {data.generation} · edad {(data.age / seasonPeriod).toFixed(1)} años · {data.parentId >= 0 ? `hijo de #${data.parentId}` : 'fundador'}
            </div>
          </div>
        </div>
        <div className="flex gap-1">
          <button className={`btn ${follow ? 'btn-primary' : ''}`} onClick={() => onFollow(!follow)}>
            {follow ? 'Siguiendo' : 'Seguir'}
          </button>
          <button className="btn" onClick={() => onSelect(null)}>
            ✕
          </button>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-x-4 gap-y-2">
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>energía</span>
            <span className="num text-ink-200">{data.energy.toFixed(0)}</span>
          </div>
          <Bar value={data.energy} max={100} />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>fuerza</span>
            <span className="num text-ink-200">{data.strength.toFixed(2)}</span>
          </div>
          <Bar value={data.strength} max={2} />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>nutriente a</span>
            <span className="num text-ink-200">{data.matter[0].toFixed(1)}</span>
          </div>
          <Bar value={data.matter[0]} max={carryCapacity} color="#f2a65a" />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>nutriente b</span>
            <span className="num text-ink-200">{data.matter[1].toFixed(1)}</span>
          </div>
          <Bar value={data.matter[1]} max={carryCapacity} color="#4fc3c8" />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>lesión</span>
            <span className="num text-ink-200">{data.injury.toFixed(2)}</span>
          </div>
          <Bar value={data.injury} max={1} color="#e5484d" />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-ink-400">
            <span>reflejo de ayuda</span>
            <span className="num text-ink-200">{data.helpReflex.toFixed(2)}</span>
          </div>
          <Bar value={data.helpReflex} max={1} color="#8796ab" />
        </div>
      </section>

      <section className="space-y-1 text-ink-300">
        <div>
          Sigue a:{' '}
          {data.bondTarget >= 0 ? (
            <button className="num text-ink-100 hover:text-ember" onClick={() => onSelect(data.bondTarget)}>
              {agentName(data.bondTarget)} #{data.bondTarget}
            </button>
          ) : (
            <span className="text-ink-500">nadie</span>
          )}
          {data.bondTarget >= 0 && <span className="text-ink-500"> ({data.bondTicksLeft} ticks restantes)</span>}
        </div>
        <div>
          Le siguen: <span className="num text-ink-100">{data.followers.length}</span>
          {data.followers.length > 0 && (
            <span className="text-ink-500">
              {' '}
              ({data.followers.slice(0, 6).map((f) => `${agentName(f)} #${f}`).join(', ')}
              {data.followers.length > 6 ? '…' : ''})
            </span>
          )}
        </div>
        <div>
          Última acción: <span className="text-ink-100">{SLOT_LABEL[data.lastAction] ?? data.lastAction}</span>
        </div>
      </section>

      <section>
        <h3 className="mb-1.5 font-semibold text-ink-100">Propensiones aprendidas (última decisión)</h3>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
          {[...physical, ...social].map((p) => (
            <div key={p.slot}>
              <div className="flex justify-between text-[10px] text-ink-400">
                <span>{SLOT_LABEL[p.slot] ?? p.slot}</span>
                <span className="num">{Math.round(p.p * 100)}%</span>
              </div>
              <Bar value={p.p} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-1.5 font-semibold text-ink-100">Memoria social</h3>
        {data.memory.length === 0 ? (
          <p className="text-ink-500">Aún no recuerda a nadie.</p>
        ) : (
          <table className="w-full text-[11px]">
            <thead className="text-ink-400">
              <tr className="text-left">
                <th className="py-0.5 font-medium">otro</th>
                <th className="py-0.5 text-right font-medium">confianza</th>
                <th className="py-0.5 text-right font-medium">miedo</th>
                <th className="py-0.5 text-right font-medium">flujo neto</th>
              </tr>
            </thead>
            <tbody className="num">
              {data.memory.map((m) => (
                <tr key={m.other} className="border-t border-ink-800">
                  <td className="py-0.5">
                    <button className={`${m.alive ? 'text-ink-100 hover:text-ember' : 'text-ink-500 line-through'}`} onClick={() => m.alive && onSelect(m.other)}>
                      {agentName(m.other)} #{m.other}
                    </button>
                  </td>
                  <td className={`py-0.5 text-right ${m.trust > 0.15 ? 'text-moss' : m.trust < -0.15 ? 'text-ember' : 'text-ink-300'}`}>{m.trust.toFixed(2)}</td>
                  <td className={`py-0.5 text-right ${m.fear > 0.15 ? 'text-blood' : 'text-ink-300'}`}>{m.fear.toFixed(2)}</td>
                  <td className="py-0.5 text-right text-ink-300">{m.netFlow.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="grid grid-cols-3 gap-2 text-[10px] text-ink-400">
        <div>
          regalado <div className="num text-xs text-ink-200">{data.stats.given.toFixed(1)}</div>
        </div>
        <div>
          recibido <div className="num text-xs text-ink-200">{(data.stats.received + data.stats.bondReceived).toFixed(1)}</div>
        </div>
        <div>
          cedido por vínculo <div className="num text-xs text-ink-200">{data.stats.bondPaid.toFixed(1)}</div>
        </div>
        <div>
          ataques <div className="num text-xs text-ink-200">{data.stats.attacksWon}/{data.stats.attacks}</div>
        </div>
        <div>
          perdido por robo <div className="num text-xs text-ink-200">{data.stats.takenLoss.toFixed(1)}</div>
        </div>
        <div>
          ayudas dadas <div className="num text-xs text-ink-200">{data.stats.helped}</div>
        </div>
      </section>
    </div>
  );
}
