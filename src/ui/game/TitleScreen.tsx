import { useMemo, useState } from 'react';
import { PRESETS } from '../../engine';
import { WORLDS } from './society';
import { Icon } from './Icons';

interface Props {
  initialPreset: string;
  initialSeed: number;
  canResume: boolean;
  onStart: (presetId: string, seed: number) => void;
  onResume: () => void;
}

/** Ilustración pequeña de cada tipo de mundo. */
function WorldArt({ id }: { id: string }) {
  const common = { width: '100%', height: '100%', viewBox: '0 0 160 80', preserveAspectRatio: 'xMidYMid slice' } as const;
  switch (id) {
    case 'hostil':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#3a1418" />
          <circle cx="120" cy="22" r="12" fill="#e5484d" opacity="0.8" />
          <path d="M0 62l30-14 26 10 34-18 30 12 40-10v38H0z" fill="#22100f" />
          <path d="M58 30l26 26M84 30L58 56" stroke="#f0d3c0" strokeWidth="4" strokeLinecap="round" />
          <path d="M54 52l8 8M88 52l-8 8" stroke="#a87b5c" strokeWidth="5" strokeLinecap="round" />
        </svg>
      );
    case 'escasez':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#5a3b22" />
          <circle cx="128" cy="18" r="11" fill="#ffcf6a" />
          <rect y="50" width="160" height="30" fill="#7a5532" />
          <path d="M20 58l14 6 10-4 18 8M80 54l12 10 22-6M120 60l18 8" stroke="#3d2614" strokeWidth="2" fill="none" />
          <path d="M70 50v-10M70 44c-6 0-8-4-8-8 5 0 8 3 8 8zM70 42c5 0 8-3 8-8-5 0-8 3-8 8z" stroke="#7fbf6a" strokeWidth="2" fill="#7fbf6a" />
        </svg>
      );
    case 'abundancia':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#6cc0e8" />
          <circle cx="30" cy="20" r="10" fill="#fff3b0" />
          <rect y="44" width="160" height="36" fill="#d9a441" />
          {Array.from({ length: 16 }, (_, i) => (
            <path key={i} d={`M${6 + i * 10} 80v-26M${6 + i * 10} 56l-4-6M${6 + i * 10} 60l4-6`} stroke="#8a5a14" strokeWidth="1.6" fill="none" />
          ))}
          <path d="M0 46c30-8 60-8 90-2s50 4 70 0v4H0z" fill="#5aa860" />
        </svg>
      );
    case 'volatil':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#2a3346" />
          <ellipse cx="80" cy="24" rx="44" ry="14" fill="#55607a" />
          <ellipse cx="62" cy="20" rx="20" ry="11" fill="#6a7592" />
          <path d="M86 34l-12 18h10l-8 18 22-26H86l8-10z" fill="#ffd34a" />
          <rect y="66" width="160" height="14" fill="#3d4a33" />
        </svg>
      );
    case 'excedente':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#2f2a46" />
          <rect y="60" width="160" height="20" fill="#4b3f2a" />
          <path d="M56 60V36l24-16 24 16v24z" fill="#a46b3d" />
          <path d="M52 38l28-20 28 20" stroke="#d99a5b" strokeWidth="3" fill="none" />
          <rect x="72" y="44" width="16" height="16" fill="#5a3a1f" />
          <ellipse cx="34" cy="60" rx="10" ry="12" fill="#d9b26b" />
          <ellipse cx="126" cy="60" rx="10" ry="12" fill="#d9b26b" />
        </svg>
      );
    case 'valles':
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#c98f4f" />
          <path d="M0 80V40l26-22 22 26 20-30 26 30 22-20 22 18 22-12v50z" fill="#8a5a33" />
          <ellipse cx="80" cy="70" rx="44" ry="12" fill="#4fa36a" />
          <circle cx="70" cy="68" r="2" fill="#fff6dc" />
          <circle cx="86" cy="70" r="2" fill="#fff6dc" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect width="160" height="80" fill="#7fc0e0" />
          <circle cx="126" cy="20" r="11" fill="#ffe28a" />
          <path d="M0 56c24-14 50-14 76-4s56 10 84-2v30H0z" fill="#5aa860" />
          <path d="M0 66c30-8 60-6 90 0s50 4 70-2v16H0z" fill="#3f8a4c" />
          <rect x="30" y="58" width="22" height="10" fill="#d9a441" />
        </svg>
      );
  }
}

/** Fondo nocturno con un paisaje en píxeles y luces de habitantes. */
function NightScene() {
  const stars = useMemo(() => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 90 }, () => ({ x: rnd() * 1440, y: rnd() * 520, r: 0.6 + rnd() * 1.6, d: rnd() * 3 }));
  }, []);
  const ground = useMemo(() => {
    let seed = 777;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cells: { x: number; y: number; c: string }[] = [];
    const palette = ['#3f8a4c', '#4f9a58', '#5aa860', '#d9a441', '#c49036', '#2f6b3b'];
    for (let x = 0; x < 1440; x += 24) {
      const top = 690 + Math.round(Math.sin(x / 180) * 40 + Math.sin(x / 63) * 14);
      for (let y = top; y < 900; y += 24) cells.push({ x, y, c: palette[Math.floor(rnd() * palette.length)] });
    }
    return cells;
  }, []);
  const people = useMemo(() => {
    let seed = 4242;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const hues = ['#ffd27a', '#8fd3ff', '#ff9bb0', '#b6f08f', '#e0b3ff'];
    return Array.from({ length: 26 }, () => ({ x: 120 + rnd() * 1200, y: 700 + rnd() * 120, c: hues[Math.floor(rnd() * hues.length)] }));
  }, []);
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#070a18" />
          <stop offset="60%" stopColor="#14214a" />
          <stop offset="100%" stopColor="#2a4a6a" />
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1440" height="900" fill="url(#sky)" />
      <circle cx="1180" cy="150" r="46" fill="#f4e7c2" opacity="0.9" />
      <circle cx="1196" cy="140" r="40" fill="#14214a" opacity="0.35" />
      {stars.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#fff" className={i % 5 === 0 ? 'twinkle' : ''} style={{ animationDelay: `${s.d}s` }} opacity={0.7} />
      ))}
      {ground.map((g, i) => (
        <rect key={i} x={g.x} y={g.y} width="24" height="24" fill={g.c} />
      ))}
      <path d="M380 720 L520 760 L660 740 M660 740 L800 770" stroke="#f6eedd" strokeOpacity="0.35" strokeWidth="2" fill="none" />
      {people.map((p, i) => (
        <g key={i}>
          <circle cx={p.x} cy={p.y} r="16" fill="url(#glow)" opacity="0.25" />
          <circle cx={p.x} cy={p.y} r="5" fill={p.c} stroke="#0a0e1a" strokeWidth="2" />
        </g>
      ))}
      <rect y="0" width="1440" height="900" fill="#05070f" opacity="0.25" />
    </svg>
  );
}

export function TitleScreen({ initialPreset, initialSeed, canResume, onStart, onResume }: Props) {
  const [presetId, setPresetId] = useState(initialPreset);
  const [seed, setSeed] = useState(String(initialSeed));

  return (
    <div className="relative h-full overflow-y-auto bg-night font-game text-[#efe8d8]">
      <div className="fixed inset-0">
        <NightScene />
      </div>
      <div className="gutter-x relative mx-auto flex min-h-full max-w-6xl flex-col py-8 sm:py-12">
        <header className="mb-8 text-center sm:mb-10">
          <h1 className="font-display text-5xl font-extrabold tracking-[0.08em] text-gold drop-shadow-[0_4px_18px_rgba(244,195,90,0.35)] sm:text-7xl">POLIS-0</h1>
          <p className="mx-auto mt-3 max-w-xl text-base text-[#d9d1bf] sm:text-lg">
            Una civilización que empieza desde cero. Nadie les dice cómo vivir: tú solo miras qué hacen.
          </p>
        </header>

        <section className="gpanel p-4 sm:p-6">
          <h2 className="mb-4 font-display text-xl font-bold text-[#f6eedd] sm:text-2xl">Elige un mundo</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PRESETS.map((p) => {
              const w = WORLDS[p.id] ?? { tagline: p.description, mood: '' };
              const selected = p.id === presetId;
              return (
                <button
                  key={p.id}
                  onClick={() => setPresetId(p.id)}
                  className={`group flex overflow-hidden rounded-xl border text-left transition sm:block ${selected ? 'border-gold bg-gold/10 shadow-[0_0_0_3px_rgba(244,195,90,0.25)]' : 'border-white/10 bg-white/[0.04] hover:border-white/30'}`}
                  aria-pressed={selected}
                >
                  <div className="w-24 shrink-0 overflow-hidden sm:h-20 sm:w-full">
                    <WorldArt id={p.id} />
                  </div>
                  <div className="min-w-0 flex-1 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-base font-bold text-[#f6eedd]">{p.name}</span>
                      {w.mood && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-[#e8dcc0]">{w.mood}</span>}
                    </div>
                    <p className="mt-1 text-[13px] leading-snug text-[#cfc6b2]">{w.tagline}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="sticky bottom-0 -mx-4 -mb-4 mt-5 flex flex-row flex-wrap items-end gap-3 rounded-b-2xl border-t border-white/10 bg-[#0b1020]/95 px-4 pb-4 pt-3 backdrop-blur-md sm:static sm:mx-0 sm:mb-0 sm:flex-nowrap sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <label className="flex flex-col gap-1 text-sm font-semibold text-[#d9d1bf]">
              Código del mundo
              <span className="flex gap-2">
                <input
                  id="world-code"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))}
                  inputMode="numeric"
                  className="w-28 rounded-xl border border-white/15 bg-black/30 px-3 py-2.5 text-base font-bold sm:w-40 text-[#f6eedd] focus:border-gold focus:outline-none"
                />
                <button className="gbtn" title="Código al azar" aria-label="Código al azar" onClick={() => setSeed(String(Math.floor(Math.random() * 1e6)))}>
                  <Icon name="dice" />
                </button>
              </span>
              <span className="hidden text-xs font-normal text-[#a89f8c] sm:inline">El mismo código da siempre el mismo mundo.</span>
            </label>
            <div className="flex flex-1 flex-wrap justify-end gap-3">
              {canResume && (
                <button className="gbtn px-5 py-3 text-base" onClick={onResume}>
                  Volver al mundo actual
                </button>
              )}
              <button className="gbtn gbtn-gold px-6 py-3 text-lg sm:px-8" onClick={() => onStart(presetId, Number(seed) || 1)}>
                <Icon name="play" /> Comenzar
              </button>
            </div>
          </div>
        </section>

        <section className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { icon: 'globe' as const, title: 'No controlas a nadie', text: 'Los habitantes nacen sin leyes ni jefes. Aprenden, se alían, se roban y se defienden por su cuenta.' },
            { icon: 'target' as const, title: 'Toca a cualquiera', text: 'Cada punto es alguien con nombre, familia, amistades y rencores. Tócalo para conocerlo.' },
            { icon: 'chat' as const, title: 'Pregunta al Cronista', text: 'Un búho sabio observa contigo y te cuenta qué está pasando. Solo mira: no puede tocar el mundo.' },
          ].map((c) => (
            <div key={c.title} className="gpanel flex gap-3 p-4">
              <span className="mt-0.5 shrink-0 text-gold">
                <Icon name={c.icon} size={22} />
              </span>
              <div>
                <h3 className="font-display text-base font-bold text-[#f6eedd]">{c.title}</h3>
                <p className="mt-1 text-sm leading-snug text-[#cfc6b2]">{c.text}</p>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
