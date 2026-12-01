import type { AgentInspection } from '../../engine';
import { signalCss } from '../render/palette';
import { agentName, characterOf, relationsOf, type Relation } from './names';
import { Icon, type GameIcon } from './Icons';

interface Props {
  data: AgentInspection | null;
  selectedId: number;
  follow: boolean;
  onFollow: (v: boolean) => void;
  onSelect: (id: number | null) => void;
  seasonPeriod: number;
  carryCapacity: number;
  /** Pregunta al Cronista por este habitante */
  onAsk?: () => void;
  askDisabled?: boolean;
}

const REL_ICON: Record<Relation['kind'], GameIcon> = {
  familia: 'tree',
  amistad: 'heart',
  miedo: 'skull',
  rencor: 'fist',
  recelo: 'scatter',
  conocido: 'people',
};
const REL_COLOR: Record<Relation['kind'], string> = {
  familia: '#c9e6a5',
  amistad: '#7fd38a',
  miedo: '#ff7a6b',
  rencor: '#f4a35a',
  recelo: '#d8b98a',
  conocido: '#a89f8c',
};

function Bar({ label, value, max, color, right }: { label: string; value: number; max: number; color: string; right?: string }) {
  return (
    <div>
      <div className="flex justify-between text-xs font-semibold text-[#cfc6b2]">
        <span>{label}</span>
        <span>{right}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, value / max)) * 100}%`, background: color }} />
      </div>
    </div>
  );
}

/** Retrato sencillo del habitante, del color de su señal. */
function Portrait({ color }: { color: string }) {
  return (
    <svg width="54" height="54" viewBox="0 0 54 54" aria-hidden>
      <circle cx="27" cy="27" r="26" fill="#121a33" stroke="#f4c35a" strokeWidth="2" />
      <circle cx="27" cy="21" r="9" fill={color} stroke="#0a0e1a" strokeWidth="2" />
      <path d="M11 47c2-10 8-15 16-15s14 5 16 15" fill={color} stroke="#0a0e1a" strokeWidth="2" />
    </svg>
  );
}

export function CharacterCard({ data, selectedId, follow, onFollow, onSelect, seasonPeriod, carryCapacity, onAsk, askDisabled }: Props) {
  if (!data) {
    return (
      <div className="gpanel p-4 font-game text-sm text-[#cfc6b2]" data-panel="ficha">
        <div className="flex items-center justify-between">
          <span>{agentName(selectedId)} ya no está entre los vivos.</span>
          <button className="gbtn" onClick={() => onSelect(null)} aria-label="Cerrar">
            <Icon name="close" />
          </button>
        </div>
      </div>
    );
  }
  const name = agentName(data.id);
  const ch = characterOf(data);
  const rels = relationsOf(data);
  const food = data.matter[0] + data.matter[1];
  return (
    <div className="gpanel max-h-full overflow-y-auto p-4 font-game" data-panel="ficha">
      <div className="flex items-start gap-3">
        <Portrait color={signalCss(data.signal)} />
        <div className="min-w-0 flex-1">
          <div className="font-display text-xl font-bold leading-tight text-[#f6eedd]">{name}</div>
          <div className="text-xs text-[#a89f8c]">
            {(data.age / seasonPeriod).toFixed(1)} años · generación {data.generation}
            {data.parentId >= 0 ? (
              <>
                {' '}
                · descendiente de{' '}
                <button className="font-bold text-[#cfc6b2] underline-offset-2 hover:underline" onClick={() => onSelect(data.parentId)}>
                  {agentName(data.parentId)}
                </button>
              </>
            ) : (
              ' · de los primeros'
            )}
          </div>
          <div className="mt-1 font-display text-sm font-bold text-gold">{ch.title}</div>
        </div>
        <div className="flex flex-col gap-1.5">
          <button className="gbtn !p-2" onClick={() => onSelect(null)} aria-label="Cerrar ficha">
            <Icon name="close" size={16} />
          </button>
          <button className={`gbtn !p-2 ${follow ? 'gbtn-on' : ''}`} onClick={() => onFollow(!follow)} title="Seguir con la cámara" aria-label="Seguir con la cámara">
            <Icon name="target" size={16} />
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {ch.traits.map((t) => (
          <span key={t} className="gchip">
            {t}
          </span>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
        <Bar label="Energía" value={data.energy} max={100} color="#7fd38a" right={`${Math.round(data.energy)}%`} />
        <Bar label="Fuerza" value={data.strength} max={1.6} color="#a6d8ff" />
        <Bar label="Comida guardada" value={food} max={carryCapacity} color="#e0b04a" right={food.toFixed(0)} />
        <Bar label="Heridas" value={data.injury} max={1} color="#ff7a6b" right={data.injury > 0.05 ? `${Math.round(data.injury * 100)}%` : 'ninguna'} />
      </div>

      <div className="mt-3 space-y-1 text-[13px] text-[#d9d1bf]">
        <div className="flex items-center gap-1.5">
          <Icon name="link" size={15} />
          {data.bondTarget >= 0 ? (
            <>
              Sigue a{' '}
              <button className="font-bold text-[#f6eedd] hover:text-gold" onClick={() => onSelect(data.bondTarget)}>
                {agentName(data.bondTarget)}
              </button>
            </>
          ) : (
            'No sigue a nadie'
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Icon name="flag" size={15} />
          {data.followers.length === 0 ? (
            'Nadie le sigue'
          ) : (
            <>
              Le {data.followers.length === 1 ? 'sigue' : 'siguen'} {data.followers.length}:
              {data.followers.slice(0, 4).map((f) => (
                <button key={f} className="font-bold text-[#f6eedd] hover:text-gold" onClick={() => onSelect(f)}>
                  {agentName(f)}
                </button>
              ))}
              {data.followers.length > 4 && <span>…</span>}
            </>
          )}
        </div>
      </div>

      {rels.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-bold text-[#a89f8c]">Relaciones</div>
          <ul className="space-y-1">
            {rels.map((r) => (
              <li key={r.id} className="flex items-center gap-2 text-[13px]">
                <span style={{ color: REL_COLOR[r.kind] }}>
                  <Icon name={REL_ICON[r.kind]} size={15} />
                </span>
                {r.alive ? (
                  <button className="font-bold text-[#f6eedd] hover:text-gold" onClick={() => onSelect(r.id)}>
                    {r.name}
                  </button>
                ) : (
                  <span className="font-bold text-[#7d7668] line-through">{r.name}</span>
                )}
                <span className="text-[#cfc6b2]">{r.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {onAsk && (
        <button className="gbtn mt-3 w-full" onClick={onAsk} disabled={askDisabled} title={askDisabled ? 'El Cronista está hablando' : undefined}>
          <Icon name="chat" size={16} /> Preguntar al Cronista por {name}
        </button>
      )}

      <div className="mt-3 border-t border-white/10 pt-2 text-xs leading-relaxed text-[#a89f8c]">
        Ha regalado {data.stats.given.toFixed(0)} · ha recibido {(data.stats.received + data.stats.bondReceived).toFixed(0)} · le han robado {data.stats.takenLoss.toFixed(0)} · peleas ganadas {data.stats.attacksWon} de {data.stats.attacks} · ha defendido a otros {data.stats.helped} veces
      </div>
    </div>
  );
}
