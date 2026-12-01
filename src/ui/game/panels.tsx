import type { Snapshot } from '../hooks/useSimulation';
import { ACHIEVEMENTS, dateOf, type Era, type Meter, type News } from './society';
import { Icon, type GameIcon } from './Icons';

const METER_ICON: Record<string, GameIcon> = {
  peace: 'shield',
  equality: 'scatter',
  trust: 'heart',
  unity: 'link',
  loyalty: 'flag',
  altruism: 'gift',
  abundance: 'spring',
};

export function meterColor(v: number): string {
  if (v >= 0.66) return '#7fd38a';
  if (v >= 0.4) return '#f4c35a';
  return '#ff7a6b';
}

/** Era actual y los seis indicadores de la sociedad. */
export function SocietyPanel({ era, meters, population, trend }: { era: Era | null; meters: Meter[]; population: number; trend: number }) {
  return (
    <div className="gpanel p-3.5">
      {era && (
        <div className="mb-3 border-b border-white/10 pb-3">
          <div className="text-xs font-semibold text-[#a89f8c]">Era actual</div>
          <div className="font-display text-lg font-bold leading-tight text-gold">{era.name}</div>
          <p className="mt-1 text-[13px] leading-snug text-[#d9d1bf]">{era.description}</p>
        </div>
      )}
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-bold text-[#efe8d8]">
          <Icon name="people" size={16} /> {population.toLocaleString('es-ES')} habitantes
        </span>
        {trend !== 0 && <span className={`text-xs font-bold ${trend > 0 ? 'text-[#7fd38a]' : 'text-[#ff7a6b]'}`}>{trend > 0 ? '▲ crece' : '▼ baja'}</span>}
      </div>
      <ul className="space-y-2.5">
        {meters.map((m) => (
          <li key={m.id} title={m.hint}>
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-1.5 font-bold text-[#efe8d8]">
                <span style={{ color: meterColor(m.value) }}>
                  <Icon name={METER_ICON[m.id]} size={15} />
                </span>
                {m.name}
              </span>
              <span className="font-semibold" style={{ color: meterColor(m.value) }}>
                {m.state}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.round(m.value * 100)}%`, background: meterColor(m.value) }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface Toast {
  id: string;
  kind: 'achievement' | 'news';
  title: string;
  text: string;
  icon: GameIcon;
  tone: 'good' | 'bad' | 'neutral';
  focus?: { x: number; y: number };
  agent?: number;
}

/** Avisos emergentes: logros desbloqueados y noticias del mundo. */
export function Toasts({ toasts, onClose, onFocus }: { toasts: Toast[]; onClose: (id: string) => void; onFocus: (t: Toast) => void }) {
  return (
    <div className="pointer-events-none flex w-[min(420px,calc(100vw-32px))] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border px-3.5 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md ${
            t.kind === 'achievement' ? 'border-gold/70 bg-[#2a2210]/90' : t.tone === 'bad' ? 'border-[#ff7a6b]/40 bg-[#1f0f12]/90' : 'border-white/15 bg-[#0b1020]/90'
          }`}
        >
          <span className={`mt-0.5 shrink-0 ${t.kind === 'achievement' ? 'text-gold' : t.tone === 'bad' ? 'text-[#ff9b8e]' : 'text-[#a6d8ff]'}`}>
            <Icon name={t.icon} size={22} />
          </span>
          <button className="min-w-0 flex-1 text-left" onClick={() => onFocus(t)} title={t.focus || t.agent !== undefined ? 'Ver en el mapa' : undefined}>
            <div className={`font-display text-sm font-bold ${t.kind === 'achievement' ? 'text-gold' : 'text-[#f6eedd]'}`}>{t.title}</div>
            <div className="text-[13px] leading-snug text-[#e3dccb]">{t.text}</div>
          </button>
          <button className="shrink-0 text-[#a89f8c] hover:text-white" onClick={() => onClose(t.id)} aria-label="Cerrar aviso">
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className={`gpanel max-h-[88vh] w-full overflow-y-auto p-5 font-game text-[#efe8d8] ${wide ? 'max-w-3xl' : 'max-w-xl'}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="font-display text-2xl font-bold text-gold">{title}</h2>
          <button className="gbtn" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function AchievementsModal({ open, onClose, unlocked, seasonPeriod }: { open: boolean; onClose: () => void; unlocked: Map<string, number>; seasonPeriod: number }) {
  return (
    <Modal open={open} onClose={onClose} title={`Logros · ${unlocked.size}/${ACHIEVEMENTS.length}`} wide>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {ACHIEVEMENTS.map((a) => {
          const tick = unlocked.get(a.id);
          const got = tick !== undefined;
          return (
            <div key={a.id} className={`flex items-start gap-3 rounded-xl border p-3 ${got ? 'border-gold/50 bg-gold/10' : 'border-white/10 bg-white/[0.03] opacity-60'}`}>
              <span className={`mt-0.5 shrink-0 ${got ? 'text-gold' : 'text-[#7d7668]'}`}>
                <Icon name={a.icon} size={24} />
              </span>
              <div className="min-w-0">
                <div className="font-display text-sm font-bold text-[#f6eedd]">{a.title}</div>
                <div className="text-[13px] leading-snug text-[#cfc6b2]">{a.description}</div>
                {got && <div className="mt-0.5 text-xs font-bold text-gold">Conseguido: {dateOf(tick, seasonPeriod)}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Cómo se juega">
      <div className="space-y-3 text-[15px] leading-relaxed text-[#e3dccb]">
        <p>
          POLIS-0 es un mundo que empieza <strong className="text-gold">desde cero</strong>: los habitantes no saben qué es un rey, una ley o un impuesto. Solo pueden recolectar, moverse,
          regalar comida, robarla, seguir a alguien e imitar su color. Todo lo demás, si aparece, lo inventan ellos.
        </p>
        <p>Tú no controlas a nadie: observas, como un dios que ha jurado no intervenir.</p>
        <ul className="space-y-1.5">
          <li>
            <strong className="text-[#f6eedd]">El mapa:</strong> dorado = trigo, verde = bosque, oscuro = tierra baldía. En invierno el mapa se cubre de escarcha.
          </li>
          <li>
            <strong className="text-[#f6eedd]">Los puntos</strong> son habitantes; su color es una «marca» que heredan o copian de otros. Las líneas finas unen a quien sigue con quien es seguido.
          </li>
          <li>
            <strong className="text-[#f6eedd]">Anillos y banderas:</strong> un anillo dorado señala a quien tiene seguidores; una bandera, a quien tiene cinco o más.
          </li>
          <li>
            <strong className="text-[#f6eedd]">Destellos:</strong> rojo = robo, verde = regalo, anillo blanco = varios defendiendo a uno.
          </li>
          <li>
            <strong className="text-[#f6eedd]">Zonas de color:</strong> territorios de grupos que se conocen y confían entre sí.
          </li>
        </ul>
        <p>Rueda o pellizco para acercarte, arrastra para moverte, doble clic para ver el mapa entero. Toca a un habitante para conocerlo.</p>
        <p className="text-[#a89f8c]">
          ¿Quieres los números de verdad? En el <strong>Laboratorio</strong> están todas las gráficas, la crónica completa y la comparación de mundos.
        </p>
      </div>
    </Modal>
  );
}

export function newsToast(n: News, seasonPeriod: number): Toast {
  return {
    id: n.id,
    kind: 'news',
    title: dateOf(n.tick, seasonPeriod),
    text: n.text,
    icon: n.icon,
    tone: n.tone,
    focus: n.focus,
    agent: n.agent,
  };
}

export type { Snapshot };
