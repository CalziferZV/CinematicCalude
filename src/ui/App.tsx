import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSimulation, type ReadonlyEvent } from './hooks/useSimulation';
import { TopBar } from './components/TopBar';
import { SimCanvas } from './components/SimCanvas';
import { ChroniclePanel, type CompareRequest } from './components/ChroniclePanel';
import { EventFeed } from './components/EventFeed';
import { MetricsPanel } from './components/MetricsPanel';
import { AgentInspector } from './components/AgentInspector';
import { MultiversePanel } from './components/MultiversePanel';
import { AboutModal } from './components/AboutModal';

type Tab = 'cronista' | 'hitos' | 'metricas' | 'agente' | 'multiverso';
const TABS: [Tab, string][] = [
  ['cronista', 'Cronista'],
  ['hitos', 'Hitos'],
  ['metricas', 'Métricas'],
  ['agente', 'Agente'],
  ['multiverso', 'Multiverso'],
];

export function App() {
  const sim = useSimulation();
  const { bridge, ready, status, snapshot, events, inspection, selectedId, select, universe, newUniverse, controls } = sim;
  const [tab, setTab] = useState<Tab>('cronista');
  const [speed, setSpeed] = useState(1);
  const [follow, setFollow] = useState(false);
  const [about, setAbout] = useState(false);
  const [focus, setFocus] = useState<{ x: number; y: number; nonce: number } | null>(null);
  const [compare, setCompare] = useState<CompareRequest | null>(null);
  const [seenEvents, setSeenEvents] = useState(0);
  const feed = useMemo(() => bridge.snapshotSource(), [bridge]);
  const seasonPeriod = ready?.config.ecology.seasonPeriod ?? 1200;

  useEffect(() => {
    newUniverse({ presetId: 'templado', seed: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === 'hitos') setSeenEvents(events.length);
  }, [tab, events.length]);

  const onSelect = useCallback(
    (id: number | null) => {
      select(id);
      if (id !== null) setTab('agente');
      else setFollow(false);
    },
    [select],
  );

  const relations = useMemo(() => (inspection ? inspection.memory.filter((m) => m.alive).map((m) => ({ other: m.other, trust: m.trust, fear: m.fear })) : []), [inspection]);
  const unseen = Math.max(0, events.length - seenEvents);

  return (
    <div className="flex h-full flex-col">
      <TopBar
        universe={universe}
        status={status}
        snapshot={snapshot}
        speed={speed}
        onSpeed={(v) => {
          setSpeed(v);
          controls.setSpeed(v);
        }}
        onNew={(spec) => {
          setFollow(false);
          newUniverse(spec);
        }}
        onPlay={controls.play}
        onPause={controls.pause}
        onStep={controls.step}
        onAbout={() => setAbout(true)}
      />
      <main className="gutter-x flex min-h-0 flex-1 flex-col gap-3 py-3 lg:flex-row">
        <section className="h-[56vh] min-h-[320px] flex-1 lg:h-auto lg:min-h-0">
          <SimCanvas bridge={bridge} ready={ready} selectedId={selectedId} relations={relations} onSelect={onSelect} focus={focus} follow={follow} />
        </section>
        <aside className="panel flex h-[72vh] w-full flex-col overflow-hidden lg:h-auto lg:w-[440px] xl:w-[480px]">
          <nav className="flex shrink-0 border-b border-ink-800" role="tablist">
            {TABS.map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`relative flex-1 px-1 py-2.5 text-xs font-medium transition ${tab === id ? 'text-ink-100' : 'text-ink-400 hover:text-ink-200'}`}
              >
                {label}
                {id === 'hitos' && unseen > 0 && tab !== 'hitos' && <span className="num ml-1 rounded-full bg-ember/20 px-1.5 text-[10px] text-ember">{unseen > 99 ? '99+' : unseen}</span>}
                {tab === id && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-ember" />}
              </button>
            ))}
          </nav>
          <div className="relative min-h-0 flex-1">
            <div className={`absolute inset-0 ${tab === 'cronista' ? '' : 'hidden'}`}>
              <ChroniclePanel feed={feed} compare={compare} />
            </div>
            <div className={`absolute inset-0 ${tab === 'hitos' ? '' : 'hidden'}`}>
              <EventFeed
                events={events}
                seasonPeriod={seasonPeriod}
                onFocus={(e: ReadonlyEvent) => e.location && setFocus({ x: e.location.x, y: e.location.y, nonce: Date.now() })}
                onSelectAgent={(id) => onSelect(id)}
              />
            </div>
            <div className={`absolute inset-0 ${tab === 'metricas' ? '' : 'hidden'}`}>
              {tab === 'metricas' && <MetricsPanel snapshot={snapshot} seasonPeriod={seasonPeriod} onSelectAgent={(id) => onSelect(id)} />}
            </div>
            <div className={`absolute inset-0 ${tab === 'agente' ? '' : 'hidden'}`}>
              <AgentInspector
                data={inspection}
                selectedId={selectedId}
                follow={follow}
                onFollow={setFollow}
                onSelect={onSelect}
                seasonPeriod={seasonPeriod}
                carryCapacity={ready?.config.body.carryCapacity ?? 50}
              />
            </div>
            <div className={`absolute inset-0 ${tab === 'multiverso' ? '' : 'hidden'}`}>
              <MultiversePanel
                snapshot={snapshot}
                onCompare={(context, label) => {
                  setCompare({ context, label, nonce: Date.now() });
                  setTab('cronista');
                }}
              />
            </div>
          </div>
        </aside>
      </main>
      <AboutModal open={about} onClose={() => setAbout(false)} />
    </div>
  );
}
