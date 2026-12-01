import { useState, type ReactNode } from 'react';
import type { ReadonlyEvent, Snapshot } from '../hooks/useSimulation';
import { MetricsPanel } from '../components/MetricsPanel';
import { EventFeed } from '../components/EventFeed';
import { MultiversePanel } from '../components/MultiversePanel';
import { Icon } from './Icons';

type LabTab = 'graficas' | 'cronica' | 'habitante' | 'multiverso';

const TABS: { id: LabTab; label: string; hint: string }[] = [
  { id: 'graficas', label: 'Gráficas', hint: 'Las cifras exactas del mundo: población, desigualdad, conflicto, estructura de lazos y ecología.' },
  { id: 'cronica', label: 'Crónica completa', hint: 'Todos los hitos detectados, con su nombre técnico y sus métricas. Toca uno para verlo en el mapa.' },
  { id: 'habitante', label: 'Habitante', hint: 'La mente del habitante elegido: sus propensiones aprendidas, su cuerpo y su memoria de los demás, con sus valores numéricos.' },
  { id: 'multiverso', label: 'Multiverso', hint: 'Compara cientos de mundos simulados en paralelo y pide al Cronista que busque patrones.' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  snapshot: Snapshot | null;
  events: readonly ReadonlyEvent[];
  seasonPeriod: number;
  onSelectAgent: (id: number) => void;
  onFocusEvent: (e: ReadonlyEvent) => void;
  onCompare: (context: string, label: string) => void;
  /** Ficha técnica del habitante seleccionado */
  agent: ReactNode;
}

/**
 * El Laboratorio: aquí vive todo lo técnico (gráficas, crónica con métricas,
 * multiverso). Es opcional; el juego se entiende sin abrirlo.
 */
export function LabDrawer({ open, onClose, snapshot, events, seasonPeriod, onSelectAgent, onFocusEvent, onCompare, agent }: Props) {
  const [tab, setTab] = useState<LabTab>('graficas');
  if (!open) return null;
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        className="toast-in flex h-full w-full flex-col border-l border-white/10 bg-[#0b0f15]/97 shadow-[-12px_0_40px_rgba(0,0,0,0.55)] backdrop-blur-md sm:w-[560px]"
        onClick={(e) => e.stopPropagation()}
        aria-label="Laboratorio"
      >
        <header className="gutter-x shrink-0 border-b border-white/10 pb-0 pt-4 font-game">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 text-[#a6d8ff]">
              <Icon name="flask" size={26} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-xl font-bold text-[#f6eedd]">Laboratorio</h2>
              <p className="text-[13px] leading-snug text-[#a89f8c]">Los números de verdad: lo mismo que lee el Cronista, sin traducir.</p>
            </div>
            <button className="gbtn !p-2" onClick={onClose} aria-label="Cerrar el Laboratorio">
              <Icon name="close" size={18} />
            </button>
          </div>
          <nav className="mt-3 flex gap-1 overflow-x-auto" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`relative shrink-0 rounded-t-lg px-3 py-2 text-sm font-bold transition ${tab === t.id ? 'bg-white/[0.07] text-[#f6eedd]' : 'text-[#a89f8c] hover:text-[#e3dccb]'}`}
              >
                {t.label}
                {tab === t.id && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#a6d8ff]" />}
              </button>
            ))}
          </nav>
        </header>
        <p className="gutter-x shrink-0 border-b border-white/5 bg-white/[0.03] py-2 font-game text-xs leading-snug text-[#a89f8c]">{current.hint}</p>
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-0">
            {tab === 'graficas' && <MetricsPanel snapshot={snapshot} seasonPeriod={seasonPeriod} onSelectAgent={onSelectAgent} />}
            {tab === 'cronica' && <EventFeed events={events} seasonPeriod={seasonPeriod} onFocus={onFocusEvent} onSelectAgent={onSelectAgent} />}
            {tab === 'habitante' && agent}
            {tab === 'multiverso' && <MultiversePanel snapshot={snapshot} onCompare={onCompare} />}
          </div>
        </div>
      </aside>
    </div>
  );
}
