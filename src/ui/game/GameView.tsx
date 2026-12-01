import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { presetById } from '../../engine';
import type { useSimulation } from '../hooks/useSimulation';
import { useChronicle, type CompareRequest } from '../hooks/useChronicle';
import type { Layers, Territory } from '../render/renderer';
import { AgentInspector } from '../components/AgentInspector';
import { GameCanvas } from './GameCanvas';
import { CharacterCard } from './CharacterCard';
import { CronistaDock } from './CronistaDock';
import { LabDrawer } from './LabDrawer';
import { AchievementsModal, HelpModal, SocietyPanel, Toasts, meterColor, newsToast, type Toast } from './panels';
import { ACHIEVEMENTS, achievementsMet, eraOf, newsOf, seasonOf, societyMeters, WORLDS } from './society';
import { agentName, describeForCronista } from './names';
import { Icon, OwlPortrait, type GameIcon } from './Icons';

type Sim = ReturnType<typeof useSimulation>;

const SPEEDS = [
  { v: 1, label: '1×', hint: 'Velocidad normal (tecla 1)' },
  { v: 4, label: '4×', hint: 'Rápido (tecla 2)' },
  { v: 16, label: '16×', hint: 'Muy rápido (tecla 3)' },
  { v: 64, label: '64×', hint: 'Lo más rápido que pueda tu equipo (tecla 4)' },
];

const LAYER_DEFS: { key: keyof Layers; label: string; icon: GameIcon; hint: string }[] = [
  { key: 'resources', label: 'Terreno', icon: 'terrain', hint: 'Dónde crece la comida' },
  { key: 'territories', label: 'Territorios', icon: 'flag', hint: 'Zonas de los grupos que se conocen' },
  { key: 'bonds', label: 'Lazos', icon: 'link', hint: 'Líneas entre quien sigue y quien es seguido' },
  { key: 'hubs', label: 'Líderes', icon: 'crown', hint: 'Anillos y banderas sobre quien tiene seguidores' },
  { key: 'events', label: 'Destellos', icon: 'burst', hint: 'Robos, regalos, defensas, nacimientos' },
];

const SEASON_COLOR: Record<'spring' | 'summer' | 'autumn' | 'winter', string> = {
  spring: '#9be08f',
  summer: '#ffd166',
  autumn: '#f4a35a',
  winter: '#bfe3ff',
};

const MAX_TOASTS = 3;
const NEWS_GAP_MS = 4000;
const TOAST_MS = { achievement: 7000, news: 6000 } as const;

const isDesktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

interface Props {
  sim: Sim;
  /** La vista sigue montada bajo el menú para no perder la partida */
  hidden: boolean;
  onMenu: () => void;
}

/** La partida: mapa a pantalla completa y, encima, el HUD, los paneles y el Cronista. */
export function GameView({ sim, hidden, onMenu }: Props) {
  const { bridge, ready, status, snapshot, events, inspection, selectedId, select, universe, controls } = sim;
  const feed = useMemo(() => bridge.snapshotSource(), [bridge]);
  const [compare, setCompare] = useState<CompareRequest | null>(null);
  const chronicle = useChronicle(feed, compare);

  const seasonPeriod = ready?.config.ecology.seasonPeriod ?? 1200;
  const carryCapacity = ready?.config.body.carryCapacity ?? 50;

  const [speed, setSpeed] = useState(1);
  const [running, setRunning] = useState(true);
  const [follow, setFollow] = useState(false);
  const [focus, setFocus] = useState<{ x: number; y: number; nonce: number } | null>(null);
  const [layers, setLayers] = useState<Layers>({ resources: true, bonds: true, events: true, hubs: true, territories: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [achOpen, setAchOpen] = useState(false);
  const [cronistaOpen, setCronistaOpen] = useState(isDesktop);
  const [societyOpen, setSocietyOpen] = useState(isDesktop);
  const [hint, setHint] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [unlocked, setUnlocked] = useState<Map<string, number>>(() => new Map());
  const [dismissedEnd, setDismissedEnd] = useState<string | null>(null);

  // --- Reproducción ---
  const runningRef = useRef(running);
  runningRef.current = running;
  const statusRunning = status?.running;
  useEffect(() => {
    if (statusRunning !== undefined) setRunning(statusRunning);
  }, [statusRunning]);

  const togglePlay = useCallback(() => {
    if (runningRef.current) controls.pause();
    else controls.play();
    setRunning(!runningRef.current);
  }, [controls]);

  const changeSpeed = useCallback(
    (v: number) => {
      setSpeed(v);
      controls.setSpeed(v);
      if (!runningRef.current) {
        controls.play();
        setRunning(true);
      }
    },
    [controls],
  );

  // --- Selección ---
  const autoCollapsed = useRef(false);
  const onSelect = useCallback(
    (id: number | null) => {
      select(id);
      if (id === null) {
        setFollow(false);
        if (autoCollapsed.current) {
          autoCollapsed.current = false;
          setSocietyOpen(true);
        }
        return;
      }
      setHint(false);
      // En pantallas bajas, la ficha necesita el sitio del panel de la sociedad
      if (isDesktop() && window.innerHeight < 940) {
        setSocietyOpen((open) => {
          if (open) autoCollapsed.current = true;
          return false;
        });
      }
    },
    [select],
  );

  // --- Avisos ---
  const timers = useRef(new Map<string, number>());
  const closeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const h = timers.current.get(id);
    if (h !== undefined) window.clearTimeout(h);
    timers.current.delete(id);
  }, []);
  const pushToast = useCallback(
    (t: Toast) => {
      if (timers.current.has(t.id)) return;
      setToasts((prev) => {
        const next = [...prev.filter((x) => x.id !== t.id), t];
        return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
      });
      timers.current.set(
        t.id,
        window.setTimeout(() => closeToast(t.id), TOAST_MS[t.kind]),
      );
    },
    [closeToast],
  );
  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((h) => window.clearTimeout(h));
  }, []);

  // Logros y noticias a partir de cada snapshot nuevo
  const unlockedRef = useRef(new Map<string, number>());
  const runRef = useRef<string | null>(null);
  const lastNewsAt = useRef(0);
  useEffect(() => {
    if (!snapshot) return;
    if (runRef.current !== snapshot.runId) {
      runRef.current = snapshot.runId;
      unlockedRef.current = new Map();
      setUnlocked(new Map());
      timers.current.forEach((h) => window.clearTimeout(h));
      timers.current.clear();
      setToasts([]);
      lastNewsAt.current = 0;
      setHint(true);
    }
    let fresh = false;
    for (const id of achievementsMet(snapshot, events)) {
      if (unlockedRef.current.has(id)) continue;
      unlockedRef.current.set(id, snapshot.tick);
      fresh = true;
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      if (a) pushToast({ id: `logro-${id}`, kind: 'achievement', title: `¡Logro! ${a.title}`, text: a.description, icon: a.icon, tone: 'good' });
    }
    if (fresh) setUnlocked(new Map(unlockedRef.current));
    if (!fresh && snapshot.events.length > 0 && Date.now() - lastNewsAt.current >= NEWS_GAP_MS) {
      const best = [...snapshot.events]
        .sort((x, y) => y.severity - x.severity)
        .map(newsOf)
        .find((n) => n !== null);
      if (best) {
        lastNewsAt.current = Date.now();
        pushToast(newsToast(best, seasonPeriod));
      }
    }
    // `events` llega en el mismo render que `snapshot` (se actualizan juntos)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const onToast = useCallback(
    (t: Toast) => {
      if (t.kind === 'achievement') {
        setAchOpen(true);
        return;
      }
      if (t.agent !== undefined && t.agent >= 0) onSelect(t.agent);
      if (t.focus) setFocus({ x: t.focus.x, y: t.focus.y, nonce: Date.now() });
    },
    [onSelect],
  );

  // La pista inicial desaparece sola al cabo de un rato
  useEffect(() => {
    if (!hint || !snapshot) return;
    const h = window.setTimeout(() => setHint(false), 40_000);
    return () => window.clearTimeout(h);
  }, [hint, snapshot?.runId]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- Datos derivados para la pantalla ---
  const tick = status?.tick ?? snapshot?.tick ?? 0;
  const yearFloat = tick / seasonPeriod;
  const yearNum = Math.floor(yearFloat) + 1;
  const phase = yearFloat - Math.floor(yearFloat);
  const season = seasonOf(phase);
  const population = status?.population ?? snapshot?.population.alive ?? 0;
  const meters = useMemo(() => (snapshot ? societyMeters(snapshot) : []), [snapshot]);
  const era = useMemo(() => (snapshot ? eraOf(snapshot, events) : null), [snapshot, events]);
  const trend = useMemo(() => {
    const ser = snapshot?.series;
    if (!ser || ser.length < 6) return 0;
    const a = ser[ser.length - 6].population;
    const b = ser[ser.length - 1].population;
    if (a <= 0) return 0;
    const r = (b - a) / a;
    return r > 0.04 ? 1 : r < -0.04 ? -1 : 0;
  }, [snapshot]);
  const territories = useMemo<Territory[]>(() => {
    if (!snapshot) return [];
    return [...snapshot.structure.clusters]
      .filter((c) => c.size >= 6)
      .sort((x, y) => y.size - x.size)
      .slice(0, 24)
      .map((c) => ({
        x: c.centroid[0],
        y: c.centroid[1],
        r: c.spatialRadius,
        color: [Math.round(70 + 185 * c.meanSignal[0]), Math.round(70 + 185 * c.meanSignal[1]), Math.round(70 + 185 * c.meanSignal[2])] as [number, number, number],
        label: c.hubId !== null ? `Grupo de ${agentName(c.hubId)} · ${c.size}` : `Grupo de ${c.size}`,
        size: c.size,
      }));
  }, [snapshot]);
  const relations = useMemo(
    () => (inspection ? inspection.memory.filter((m) => m.alive).map((m) => ({ other: m.other, trust: m.trust, fear: m.fear })) : []),
    [inspection],
  );
  const preset = presetById(universe.presetId);
  const world = WORLDS[preset.id];

  const askAbout = useCallback(() => {
    if (!inspection) return;
    const name = agentName(inspection.id);
    setCronistaOpen(true);
    chronicle.send(`Háblame de ${name}: qué papel tiene en este mundo y qué te parece su vida. Esto es lo que veo en su ficha: ${describeForCronista(inspection, seasonPeriod)}`, `Háblame de ${name}.`);
  }, [inspection, chronicle, seasonPeriod]);

  const askExtinction = useCallback(() => {
    setCronistaOpen(true);
    chronicle.send('El último habitante acaba de morir. ¿Por qué crees que se ha extinguido este mundo? Cuéntamelo como el final de una historia.');
  }, [chronicle]);

  // --- Teclado: espacio = pausa, 1-4 = velocidad, Esc = cerrar ---
  useEffect(() => {
    if (hidden) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        else if (achOpen) setAchOpen(false);
        else if (labOpen) setLabOpen(false);
        else if (layersOpen) setLayersOpen(false);
        else if (selectedId !== null) onSelect(null);
      } else if (e.key >= '1' && e.key <= '4' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        changeSpeed(SPEEDS[Number(e.key) - 1].v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hidden, togglePlay, changeSpeed, helpOpen, achOpen, labOpen, layersOpen, selectedId, onSelect]);

  const extinct = !!snapshot && snapshot.population.alive === 0 && snapshot.tick > 0 && dismissedEnd !== snapshot.runId;
  // Zona central del mapa (entre el panel izquierdo y el Cronista) para avisos y pistas
  const centerBand = `lg:left-[322px] ${cronistaOpen ? 'lg:right-[372px] xl:right-[412px]' : ''}`;

  return (
    <div className={`absolute inset-0 overflow-hidden bg-night font-game text-[#efe8d8] ${hidden ? 'invisible' : ''}`} aria-hidden={hidden || undefined}>
      <GameCanvas
        bridge={bridge}
        ready={ready}
        selectedId={selectedId}
        relations={relations}
        onSelect={onSelect}
        focus={focus}
        follow={follow}
        layers={layers}
        territories={territories}
        seasonPhase={phase}
      />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(5,7,14,0.55))]" />

      <div className="pointer-events-none absolute inset-0 flex flex-col">
        {/* --- HUD superior --- */}
        <header className="gutter-x pointer-events-auto relative z-30 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2" style={{ paddingTop: 'max(12px, env(safe-area-inset-top, 0px))' }}>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button className="gbtn gbtn-hud !px-3" onClick={onMenu} title="Menú principal: elegir otro mundo">
              <span className="font-display text-[15px] font-extrabold tracking-[0.06em] text-gold">POLIS-0</span>
            </button>
            <div className="gpanel hidden items-center gap-2 !rounded-xl px-3 py-1.5 sm:flex" title={world ? `${preset.name}: ${world.tagline}` : preset.name}>
              <Icon name="globe" size={16} />
              <span className="text-sm font-bold">{preset.name}</span>
              <span className="text-xs font-semibold text-[#a89f8c]">#{universe.seed}</span>
            </div>
            <div className="gpanel flex items-center gap-2 !rounded-xl px-2.5 py-1.5" title={`${season.name} del año ${yearNum}`}>
              <span style={{ color: SEASON_COLOR[season.icon] }}>
                <Icon name={season.icon} size={18} />
              </span>
              <div className="leading-none">
                <div className="text-sm font-extrabold" id="hud-year">
                  Año {yearNum}
                </div>
                <div className="mt-1 h-1 w-14 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full" style={{ width: `${phase * 100}%`, background: SEASON_COLOR[season.icon] }} />
                </div>
              </div>
              <span className="hidden text-xs font-semibold text-[#cfc6b2] sm:inline">{season.name}</span>
            </div>
            <div className="gpanel flex items-center gap-1.5 !rounded-xl px-2.5 py-1.5 text-sm font-extrabold" title="Habitantes vivos">
              <Icon name="people" size={16} />
              <span id="hud-population">{population.toLocaleString('es-ES')}</span>
              {trend !== 0 && <span className={`text-xs ${trend > 0 ? 'text-[#7fd38a]' : 'text-[#ff7a6b]'}`}>{trend > 0 ? '▲' : '▼'}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="gpanel flex items-center gap-0.5 !rounded-xl p-1">
              <button
                className={`flex h-8 w-9 items-center justify-center rounded-lg transition ${running ? 'text-[#efe8d8] hover:bg-white/10' : 'bg-gold text-night'}`}
                onClick={togglePlay}
                aria-label={running ? 'Pausar' : 'Reanudar'}
                title={running ? 'Pausar (espacio)' : 'Reanudar (espacio)'}
                id="hud-play"
              >
                <Icon name={running ? 'pause' : 'play'} size={16} />
              </button>
              {SPEEDS.map((s) => (
                <button
                  key={s.v}
                  onClick={() => changeSpeed(s.v)}
                  title={s.hint}
                  aria-pressed={speed === s.v}
                  className={`h-8 rounded-lg px-1.5 text-xs font-extrabold transition sm:px-2 ${speed === s.v ? 'bg-white/[0.14] text-gold' : 'text-[#a89f8c] hover:bg-white/10 hover:text-[#efe8d8]'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button className="gbtn gbtn-hud !px-2 sm:!px-2.5" onClick={() => setAchOpen(true)} title="Logros" aria-label={`Logros: ${unlocked.size} de ${ACHIEVEMENTS.length}`}>
              <span className="text-gold">
                <Icon name="trophy" size={16} />
              </span>
              {unlocked.size}
              <span className="hidden text-[#a89f8c] sm:inline">/{ACHIEVEMENTS.length}</span>
            </button>
            <div className="relative">
              <button className={`gbtn gbtn-hud !px-2 sm:!px-2.5 ${layersOpen ? 'gbtn-on' : ''}`} onClick={() => setLayersOpen((o) => !o)} aria-label="Capas del mapa" aria-expanded={layersOpen} title="Qué mostrar en el mapa">
                <Icon name="layers" size={16} />
              </button>
              {layersOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setLayersOpen(false)} />
                  <div className="gpanel absolute right-0 top-full z-30 mt-2 w-64 p-1.5">
                    <div className="px-2 pb-1 pt-1 text-xs font-bold text-[#a89f8c]">Qué mostrar en el mapa</div>
                    {LAYER_DEFS.map((l) => {
                      const on = layers[l.key] !== false;
                      return (
                        <button
                          key={l.key}
                          role="switch"
                          aria-checked={on}
                          onClick={() => setLayers((prev) => ({ ...prev, [l.key]: !(prev[l.key] !== false) }))}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.06]"
                        >
                          <span className={on ? 'text-gold' : 'text-[#7d7668]'}>
                            <Icon name={l.icon} size={17} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold">{l.label}</span>
                            <span className="block text-[11px] leading-tight text-[#a89f8c]">{l.hint}</span>
                          </span>
                          <span className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition ${on ? 'bg-gold' : 'bg-white/15'}`}>
                            <span className={`block h-4 w-4 rounded-full bg-night transition ${on ? 'translate-x-4' : ''}`} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <button className="gbtn gbtn-hud !px-2 sm:!px-2.5" onClick={() => setLabOpen(true)} title="Laboratorio: gráficas y datos técnicos" aria-label="Laboratorio">
              <span className="text-[#a6d8ff]">
                <Icon name="flask" size={16} />
              </span>
              <span className="hidden md:inline">Laboratorio</span>
            </button>
            <button className="gbtn gbtn-hud !px-2 sm:!px-2.5" onClick={() => setHelpOpen(true)} aria-label="Cómo se juega" title="Cómo se juega">
              <Icon name="help" size={16} />
            </button>
          </div>
        </header>

        <div className="relative min-h-0 flex-1">
          {/* --- Columna izquierda: la sociedad y la ficha del habitante --- */}
          <div className="pointer-events-auto absolute left-4 top-3 flex max-h-[calc(100%-1.75rem)] w-[min(300px,calc(100%-2rem))] flex-col gap-2 overflow-y-auto lg:w-[290px]">
            {societyOpen ? (
              <div className="relative">
                <SocietyPanel era={era} meters={meters} population={population} trend={trend} />
                <button className="absolute right-2 top-2 rounded-lg p-1 text-[#a89f8c] hover:bg-white/10 hover:text-white" onClick={() => setSocietyOpen(false)} aria-label="Plegar el panel de la sociedad" title="Plegar">
                  <Icon name="close" size={14} />
                </button>
              </div>
            ) : (
              <button className="gpanel flex w-fit max-w-full items-center gap-2.5 !rounded-xl px-3 py-2 text-left" onClick={() => setSocietyOpen(true)} title="Ver cómo está la sociedad">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#a89f8c]">Era actual</div>
                  <div className="max-w-[170px] font-display text-sm font-bold leading-tight text-gold">{era?.name ?? '…'}</div>
                </div>
                <div className="grid shrink-0 grid-cols-4 gap-1" aria-hidden>
                  {meters.map((m) => (
                    <span key={m.id} className="h-2 w-2 rounded-full" style={{ background: meterColor(m.value) }} />
                  ))}
                </div>
                <Icon name="chevron" size={14} />
              </button>
            )}
            {selectedId !== null && (
              <div className="fixed inset-x-2 bottom-2 z-30 max-h-[58vh] overflow-y-auto rounded-2xl lg:static lg:z-auto lg:max-h-none lg:overflow-visible">
                <CharacterCard
                  data={inspection}
                  selectedId={selectedId}
                  follow={follow}
                  onFollow={setFollow}
                  onSelect={onSelect}
                  seasonPeriod={seasonPeriod}
                  carryCapacity={carryCapacity}
                  onAsk={askAbout}
                  askDisabled={chronicle.busy}
                />
              </div>
            )}
          </div>

          {/* --- Avisos --- */}
          <div className={`pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-4 ${centerBand}`}>
            <Toasts toasts={toasts} onClose={closeToast} onFocus={onToast} />
          </div>

          {/* --- Pistas y pausa --- */}
          {(!running || (hint && snapshot)) && !extinct && (
            <div className={`pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center px-4 lg:bottom-5 ${centerBand}`}>
              {!running ? (
                <div className="flex items-center gap-2 rounded-full border border-gold/40 bg-[#0b1020]/85 px-4 py-2 text-sm font-extrabold tracking-wide text-gold backdrop-blur-md">
                  <Icon name="pause" size={15} /> EN PAUSA
                </div>
              ) : (
                <div className="toast-in flex items-center gap-2 rounded-full border border-white/15 bg-[#0b1020]/85 px-4 py-2 text-sm font-semibold text-[#e3dccb] backdrop-blur-md">
                  <Icon name="target" size={16} /> Toca a cualquier habitante para conocerlo
                </div>
              )}
            </div>
          )}

          {/* --- El Cronista --- */}
          {cronistaOpen ? (
            <>
              <div className="pointer-events-auto fixed inset-0 z-30 bg-black/45 lg:hidden" onClick={() => setCronistaOpen(false)} />
              <div className="pointer-events-auto fixed inset-x-2 bottom-2 z-40 h-[78vh] lg:absolute lg:inset-x-auto lg:bottom-4 lg:right-4 lg:top-3 lg:z-10 lg:h-auto lg:w-[340px] xl:w-[380px]">
                <CronistaDock chronicle={chronicle} onCollapse={() => setCronistaOpen(false)} />
              </div>
            </>
          ) : (
            <button
              className="pointer-events-auto absolute bottom-4 right-4 z-20 flex items-center gap-2 rounded-full border border-gold/50 bg-[#0b1020]/90 py-1 pl-1 pr-4 shadow-[0_8px_26px_rgba(0,0,0,0.5)] backdrop-blur-md transition hover:border-gold"
              onClick={() => setCronistaOpen(true)}
              aria-label={chronicle.unread > 0 ? `Hablar con el Cronista (${chronicle.unread} sin leer)` : 'Hablar con el Cronista'}
              id="cronista-open"
            >
              <OwlPortrait size={48} talking={chronicle.busy} />
              <span className="font-display text-sm font-bold text-gold">Cronista</span>
              {chronicle.unread > 0 && (
                <span className="absolute -top-1 left-9 min-w-[20px] rounded-full bg-[#ff7a6b] px-1.5 text-center text-xs font-extrabold text-night">{chronicle.unread}</span>
              )}
            </button>
          )}

          {/* --- Fin del mundo --- */}
          {extinct && snapshot && (
            <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4">
              <div className="gpanel toast-in w-full max-w-md p-6 text-center">
                <div className="flex justify-center text-[#ff9b8e]">
                  <Icon name="skull" size={44} />
                </div>
                <h2 className="mt-2 font-display text-3xl font-bold text-gold">El silencio</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-[#e3dccb]">
                  Ha muerto el último habitante. Este mundo duró {Math.max(1, Math.round(snapshot.year))} {Math.round(snapshot.year) === 1 ? 'año' : 'años'} y llegó a ver {snapshot.population.maxGeneration + 1}{' '}
                  {snapshot.population.maxGeneration === 0 ? 'generación' : 'generaciones'}.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button className="gbtn gbtn-gold" onClick={onMenu}>
                    <Icon name="globe" size={16} /> Nuevo mundo
                  </button>
                  <button className="gbtn" onClick={askExtinction} disabled={chronicle.busy}>
                    <Icon name="chat" size={16} /> ¿Qué pasó?
                  </button>
                  <button className="gbtn" onClick={() => setDismissedEnd(snapshot.runId)}>
                    Seguir mirando
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <LabDrawer
        open={labOpen}
        onClose={() => setLabOpen(false)}
        snapshot={snapshot}
        events={events}
        seasonPeriod={seasonPeriod}
        onSelectAgent={(id) => onSelect(id)}
        onFocusEvent={(e) => {
          if (e.location) setFocus({ x: e.location.x, y: e.location.y, nonce: Date.now() });
          if (!isDesktop()) setLabOpen(false);
        }}
        onCompare={(context, label) => {
          setCompare({ context, label, nonce: Date.now() });
          setLabOpen(false);
          setCronistaOpen(true);
        }}
        agent={
          <AgentInspector data={inspection} selectedId={selectedId} follow={follow} onFollow={setFollow} onSelect={onSelect} seasonPeriod={seasonPeriod} carryCapacity={carryCapacity} />
        }
      />
      <AchievementsModal open={achOpen} onClose={() => setAchOpen(false)} unlocked={unlocked} seasonPeriod={seasonPeriod} />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
