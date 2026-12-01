import { useEffect, useRef } from 'react';
import type { SimulationBridge } from '../../runtime/bridge';
import type { ReadyMessage } from '../../runtime/protocol';
import { Renderer, type Layers, type Territory } from '../render/renderer';

interface Props {
  bridge: SimulationBridge;
  ready: ReadyMessage | null;
  selectedId: number | null;
  relations: { other: number; trust: number; fear: number }[];
  onSelect: (id: number | null) => void;
  focus: { x: number; y: number; nonce: number } | null;
  follow: boolean;
  layers: Layers;
  territories: Territory[];
  seasonPhase: number;
}

/** Mapa del juego a pantalla completa. El render corre en requestAnimationFrame, fuera de React. */
export function GameCanvas({ bridge, ready, selectedId, relations, onSelect, focus, follow, layers, territories, seasonPhase }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);

  useEffect(() => {
    const renderer = new Renderer(canvasRef.current!);
    rendererRef.current = renderer;
    if (bridge.ready) renderer.configure(bridge.ready.config.world.width, bridge.ready.config.world.height, bridge.ready.cols, bridge.ready.rows);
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
    if (ready && rendererRef.current) rendererRef.current.configure(ready.config.world.width, ready.config.world.height, ready.cols, ready.rows);
  }, [ready]);

  useEffect(() => {
    if (rendererRef.current) rendererRef.current.layers = layers;
  }, [layers]);

  useEffect(() => {
    rendererRef.current?.setTerritories(territories);
  }, [territories]);

  useEffect(() => {
    rendererRef.current?.setSeason(seasonPhase);
  }, [seasonPhase]);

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

  // Rueda = zoom, arrastre = mover, clic/toque = seleccionar, doble clic = encuadrar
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
      if (!dragging) return;
      const [x, y] = local(e);
      moved += Math.abs(x - lx) + Math.abs(y - ly);
      rendererRef.current?.pan(x - lx, y - ly);
      lx = x;
      ly = y;
    };
    const onUp = (e: MouseEvent) => {
      if (dragging && moved < 4 && rendererRef.current) {
        const [x, y] = local(e);
        onSelect(rendererRef.current.pick(x, y, 14));
      }
      dragging = false;
    };
    const onDbl = () => rendererRef.current?.resetView();
    let tx = 0;
    let ty = 0;
    let tMoved = 0;
    let pinch = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        return;
      }
      tx = e.touches[0].clientX;
      ty = e.touches[0].clientY;
      tMoved = 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const r = rendererRef.current;
      if (!r) return;
      if (e.touches.length === 2) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        const rect = canvas.getBoundingClientRect();
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
        if (pinch > 0) r.zoomAt(cx, cy, d / pinch);
        pinch = d;
        tMoved = 99;
        return;
      }
      const t = e.touches[0];
      tMoved += Math.abs(t.clientX - tx) + Math.abs(t.clientY - ty);
      r.pan(t.clientX - tx, t.clientY - ty);
      tx = t.clientX;
      ty = t.clientY;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = 0;
      if (e.touches.length === 0 && tMoved < 6 && rendererRef.current) {
        const rect = canvas.getBoundingClientRect();
        onSelect(rendererRef.current.pick(tx - rect.left, ty - rect.top, 22));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('dblclick', onDbl);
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
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden bg-night">
      <canvas ref={canvasRef} className="block cursor-pointer touch-none" />
    </div>
  );
}
