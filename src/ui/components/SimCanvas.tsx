import { useEffect, useRef, useState } from 'react';
import type { SimulationBridge } from '../../runtime/bridge';
import type { ReadyMessage } from '../../runtime/protocol';
import { Renderer, type Layers } from '../render/renderer';

interface Props {
  bridge: SimulationBridge;
  ready: ReadyMessage | null;
  selectedId: number | null;
  relations: { other: number; trust: number; fear: number }[];
  onSelect: (id: number | null) => void;
  focus: { x: number; y: number; nonce: number } | null;
  follow: boolean;
}

const LAYER_LABELS: Record<keyof Layers, string> = {
  resources: 'Terreno',
  bonds: 'Vínculos',
  events: 'Sucesos',
  hubs: 'Nodos',
};

/** Lienzo de la simulación: el render corre en requestAnimationFrame, fuera de React. */
export function SimCanvas({ bridge, ready, selectedId, relations, onSelect, focus, follow }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const [layers, setLayers] = useState<Layers>({ resources: true, bonds: true, events: true, hubs: true });
  const [hover, setHover] = useState<string>('');

  useEffect(() => {
    const canvas = canvasRef.current!;
    const renderer = new Renderer(canvas);
    rendererRef.current = renderer;
    let raf = 0;
    let pending: Parameters<Renderer['setFrame']>[0] | null = null;
    const off = bridge.onFrame((f) => {
      pending = f;
    });
    const loop = () => {
      if (pending) {
        renderer.setFrame(pending);
        pending = null;
        bridge.ackFrame();
      }
      renderer.draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => {
      const el = wrapRef.current;
      if (el) renderer.resize(el.clientWidth, el.clientHeight);
    });
    ro.observe(wrapRef.current!);
    return () => {
      cancelAnimationFrame(raf);
      off();
      ro.disconnect();
    };
  }, [bridge]);

  useEffect(() => {
    if (!ready || !rendererRef.current) return;
    rendererRef.current.configure(ready.config.world.width, ready.config.world.height, ready.cols, ready.rows);
  }, [ready]);

  useEffect(() => {
    if (rendererRef.current) rendererRef.current.layers = layers;
  }, [layers]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.selectedId = selectedId;
    r.relations = relations;
    r.followId = follow ? selectedId : null;
  }, [selectedId, relations, follow]);

  useEffect(() => {
    if (focus && rendererRef.current) rendererRef.current.centerOn(focus.x, focus.y, Math.max(2.5, rendererRef.current.zoom));
  }, [focus]);

  // Interacción: rueda = zoom, arrastre = desplazar, clic = seleccionar
  useEffect(() => {
    const canvas = canvasRef.current!;
    let dragging = false;
    let moved = 0;
    let lx = 0;
    let ly = 0;
    const local = (e: MouseEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top] as const;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = local(e);
      rendererRef.current?.zoomAt(x, y, Math.exp(-e.deltaY * 0.0015));
    };
    const onDown = (e: MouseEvent) => {
      dragging = true;
      moved = 0;
      [lx, ly] = local(e);
    };
    const onMove = (e: MouseEvent) => {
      const [x, y] = local(e);
      if (dragging) {
        moved += Math.abs(x - lx) + Math.abs(y - ly);
        rendererRef.current?.pan(x - lx, y - ly);
        lx = x;
        ly = y;
      } else if (rendererRef.current) {
        const [wx, wy] = rendererRef.current.screenToWorld(x, y);
        setHover(`(${Math.round(wx)}, ${Math.round(wy)})`);
      }
    };
    const onUp = (e: MouseEvent) => {
      if (dragging && moved < 4 && rendererRef.current) {
        const [x, y] = local(e);
        onSelect(rendererRef.current.pick(x, y));
      }
      dragging = false;
    };
    const onDbl = () => rendererRef.current?.resetView();
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('dblclick', onDbl);
    // Táctil básico: arrastre con un dedo
    let tx = 0;
    let ty = 0;
    let tMoved = 0;
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      tx = t.clientX;
      ty = t.clientY;
      tMoved = 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      tMoved += Math.abs(t.clientX - tx) + Math.abs(t.clientY - ty);
      rendererRef.current?.pan(t.clientX - tx, t.clientY - ty);
      tx = t.clientX;
      ty = t.clientY;
      e.preventDefault();
    };
    const onTouchEnd = () => {
      if (tMoved < 6 && rendererRef.current) {
        const rect = canvas.getBoundingClientRect();
        onSelect(rendererRef.current.pick(tx - rect.left, ty - rect.top, 18));
      }
    };
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('dblclick', onDbl);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [onSelect]);

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-xl border border-ink-700/70 bg-ink-950">
      <canvas ref={canvasRef} className="block cursor-crosshair touch-none" />
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
        <div className="pointer-events-auto flex flex-wrap gap-1 rounded-lg border border-ink-700/70 bg-ink-900/85 p-1 backdrop-blur">
          {(Object.keys(LAYER_LABELS) as (keyof Layers)[]).map((k) => (
            <button
              key={k}
              onClick={() => setLayers((l) => ({ ...l, [k]: !l[k] }))}
              className={`chip transition ${layers[k] ? 'bg-ink-700 text-ink-100' : 'text-ink-400 hover:text-ink-200'}`}
            >
              {LAYER_LABELS[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-ink-700/70 bg-ink-900/85 px-2.5 py-1.5 text-[11px] text-ink-300 backdrop-blur">
        <span className="flex items-center gap-1">
          <i className="inline-block h-2 w-2 rounded-full" style={{ background: '#f2a65a' }} /> nutriente a
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-2 w-2 rounded-full" style={{ background: '#4fc3c8' }} /> nutriente b
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-0.5 w-3" style={{ background: '#e5484d' }} /> toma
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-0.5 w-3" style={{ background: '#7fc97f' }} /> regalo
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-2 w-2 rounded-full border border-ink-100" /> defensa / nodo
        </span>
        <span className="hidden text-ink-500 sm:inline">color del punto = señal · rueda: zoom · arrastre: mover · doble clic: encuadrar</span>
      </div>
      {hover && <div className="pointer-events-none absolute bottom-3 right-3 num text-[10px] text-ink-500">{hover}</div>}
    </div>
  );
}
