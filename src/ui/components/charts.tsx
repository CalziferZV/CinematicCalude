import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Gráficos ligeros en SVG siguiendo una disciplina de visualización:
 * líneas de 2px, rejilla de línea fina, una sola escala vertical, leyenda
 * solo con 2+ series, etiquetas directas selectivas y cruceta con tooltip.
 */

// Paleta categórica (modo oscuro), validada contra la superficie de los paneles.
export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];
const INK_PRIMARY = '#e6ebf2';
const INK_SECONDARY = '#8796ab';
const GRID = '#222a36';
const BASELINE = '#3b475a';
const SURFACE = '#0f141c';

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(320);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(160, Math.floor(entry.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceStep(range: number, ticks: number): number {
  const raw = range / Math.max(1, ticks);
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const m = raw / pow;
  const k = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return k * pow;
}

export function formatNumber(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 10000) return `${(v / 1000).toFixed(a >= 100000 ? 0 : 1)}K`;
  return v.toLocaleString('es-ES', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export interface LineSeries {
  name: string;
  values: readonly number[];
  color?: string;
}

interface LineChartProps {
  title: string;
  subtitle?: string;
  xs: readonly number[]; // valores del eje x (años)
  series: LineSeries[];
  height?: number;
  digits?: number;
  yMin?: number;
  yMax?: number;
}

export function LineChart({ title, subtitle, xs, series, height = 120, digits = 0, yMin, yMax }: LineChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const multi = series.length >= 2;
  const padL = 36;
  const padR = multi ? 74 : 14;
  const padT = 8;
  const padB = 18;
  const n = xs.length;

  const { lo, hi, ticks } = useMemo(() => {
    let mn = Infinity;
    let mx = -Infinity;
    for (const s of series) for (const v of s.values) {
      if (!Number.isFinite(v)) continue;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (!Number.isFinite(mn)) {
      mn = 0;
      mx = 1;
    }
    if (yMin !== undefined) mn = Math.min(mn, yMin);
    if (yMax !== undefined) mx = Math.max(mx, yMax);
    if (mx - mn < 1e-9) mx = mn + 1;
    const step = niceStep(mx - mn, 3);
    const lo0 = Math.floor(mn / step) * step;
    const hi0 = Math.ceil(mx / step) * step;
    const t: number[] = [];
    for (let v = lo0; v <= hi0 + step * 0.5; v += step) t.push(v);
    return { lo: lo0, hi: hi0, ticks: t };
  }, [series, yMin, yMax]);

  const plotW = Math.max(10, width - padL - padR);
  const plotH = height - padT - padB;
  const x = (i: number) => padL + (n <= 1 ? plotW : (i / (n - 1)) * plotW);
  const y = (v: number) => padT + plotH - ((v - lo) / (hi - lo)) * plotH;
  const digitsTicks = hi - lo < 3 ? 2 : 0;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round(((px - padL) / plotW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  // Etiquetas X: 3 marcas (inicio, medio, fin)
  const xTicks = n > 1 ? [0, Math.floor((n - 1) / 2), n - 1] : n === 1 ? [0] : [];

  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink-100">{title}</span>
        {subtitle && <span className="text-[10px] text-ink-400">{subtitle}</span>}
      </figcaption>
      {multi && (
        <div className="mb-1 flex flex-wrap gap-3 text-[10px]" style={{ color: INK_SECONDARY }}>
          {series.map((s, k) => (
            <span key={s.name} className="flex items-center gap-1">
              <i className="inline-block h-[2px] w-3 rounded" style={{ background: s.color ?? SERIES[k] }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={height}
          className="block touch-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${title}: ${series.map((s) => `${s.name} ${formatNumber(s.values[s.values.length - 1] ?? NaN, digits)}`).join(', ')}`}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} stroke={t === lo ? BASELINE : GRID} strokeWidth={1} />
              <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={9} fill={INK_SECONDARY} className="num">
                {formatNumber(t, digitsTicks)}
              </text>
            </g>
          ))}
          {xTicks.map((i) => (
            <text key={i} x={x(i)} y={height - 4} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} fontSize={9} fill={INK_SECONDARY} className="num">
              año {xs[i]?.toFixed(1)}
            </text>
          ))}
          {series.map((s, k) => {
            const color = s.color ?? SERIES[k];
            let d = '';
            s.values.forEach((v, i) => {
              if (!Number.isFinite(v)) return;
              d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
            });
            const last = s.values.length - 1;
            const lv = s.values[last];
            return (
              <g key={s.name}>
                <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {Number.isFinite(lv) && last >= 0 && (
                  <>
                    <circle cx={x(last)} cy={y(lv)} r={4} fill={color} stroke={SURFACE} strokeWidth={2} />
                    {multi && (
                      <text x={x(last) + 8} y={y(lv) + 3} fontSize={9} fill={INK_PRIMARY}>
                        {s.name} {formatNumber(lv, digits)}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}
          {hover !== null && n > 0 && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke={INK_SECONDARY} strokeWidth={1} />}
        </svg>
        {hover !== null && n > 0 && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-md border border-ink-600 bg-ink-850/95 px-2 py-1 text-[10px] shadow-lg"
            style={{ left: Math.min(width - 130, Math.max(0, x(hover) + 8)) }}
          >
            <div className="num mb-0.5 text-ink-400">año {xs[hover]?.toFixed(2)}</div>
            {series.map((s, k) => (
              <div key={s.name} className="flex items-center gap-1.5">
                <i className="inline-block h-[2px] w-2.5 rounded" style={{ background: s.color ?? SERIES[k] }} />
                <span className="num font-semibold text-ink-100">{formatNumber(s.values[hover] ?? NaN, digits)}</span>
                <span className="text-ink-400">{s.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

interface StatTileProps {
  label: string;
  value: string;
  hint?: string;
  trend?: readonly number[];
}

/** Ficha de dato: etiqueta, valor y tendencia opcional (en tono de baja énfasis). */
export function StatTile({ label, value, hint, trend }: StatTileProps) {
  const pts = trend && trend.length > 1 ? trend.slice(-24) : null;
  let d = '';
  let lx = 0;
  let ly = 0;
  if (pts) {
    let mn = Infinity;
    let mx = -Infinity;
    for (const v of pts) {
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const span = mx - mn || 1;
    pts.forEach((v, i) => {
      const px = (i / (pts.length - 1)) * 56;
      const py = 18 - ((v - mn) / span) * 16;
      d += `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`;
      lx = px;
      ly = py;
    });
  }
  return (
    <div className="rounded-lg border border-ink-800 bg-ink-850/70 px-2.5 py-2" title={hint}>
      <div className="text-[10px] text-ink-400">{label}</div>
      <div className="mt-0.5 flex items-end justify-between gap-1">
        <span className="text-base font-semibold text-ink-100">{value}</span>
        {pts && (
          <svg width={60} height={20} className="shrink-0" aria-hidden>
            <path d={d} fill="none" stroke="#5b6a80" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={lx} cy={ly} r={2.5} fill={SERIES[0]} />
          </svg>
        )}
      </div>
    </div>
  );
}

interface SegmentPart {
  name: string;
  value: number;
}

/** Barra segmentada alta (una totalidad partida en partes), con leyenda en el mismo orden. */
export function SegmentedBar({ title, parts }: { title: string; parts: SegmentPart[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  let acc = 0;
  const gap = 2;
  const visible = parts.map((p, k) => ({ ...p, k, share: Math.max(0, p.value) / total })).filter((p) => p.share > 0);
  const usable = Math.max(10, width - gap * Math.max(0, visible.length - 1));
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-xs font-semibold text-ink-100">{title}</figcaption>
      <div ref={ref} className="relative">
        <svg width={width} height={28} className="block" role="img" aria-label={`${title}: ${visible.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(', ')}`}>
          {visible.map((p, i) => {
            const w = Math.max(1, p.share * usable);
            const x0 = acc;
            acc += w + gap;
            const label = `${Math.round(p.share * 100)}%`;
            const fits = w > label.length * 6.5 + 10;
            return (
              <g key={p.name} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                <rect x={x0} y={0} width={w} height={28} rx={4} fill={SERIES[p.k % SERIES.length]} opacity={hover === null || hover === i ? 1 : 0.55} />
                {fits && (
                  <text x={x0 + 6} y={18} fontSize={11} fontWeight={600} fill="#ffffff">
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && visible[hover] && (
          <div className="pointer-events-none absolute -top-7 left-0 rounded-md border border-ink-600 bg-ink-850/95 px-2 py-0.5 text-[10px]">
            <span className="num font-semibold text-ink-100">{(visible[hover].share * 100).toFixed(1)}%</span> <span className="text-ink-400">{visible[hover].name}</span>
          </div>
        )}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-ink-400">
        {parts.map((p, k) => (
          <span key={p.name} className="flex items-center gap-1">
            <i className="inline-block h-2 w-2 rounded-sm" style={{ background: SERIES[k % SERIES.length] }} />
            {p.name}
          </span>
        ))}
      </div>
    </figure>
  );
}
