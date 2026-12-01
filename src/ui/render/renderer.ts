import {
  EVENT_STRIDE,
  EV_BIRTH,
  EV_DEATH,
  EV_DEFENSE,
  EV_TAKE_FAIL,
  EV_TAKE_WIN,
  EV_TRANSFER,
  FLAG_FIGHTING,
  FLAG_GIVING,
  FRAME_STRIDE,
  F_B,
  F_FLAGS,
  F_FOLLOWERS,
  F_G,
  F_ID,
  F_R,
  F_SIZE,
  F_X,
  F_Y,
  type FrameMessage,
} from '../../runtime/protocol';
import { COLORS, signalColor } from './palette';

export interface Layers {
  resources: boolean;
  bonds: boolean;
  events: boolean;
  hubs: boolean;
}

interface VisualEvent {
  kind: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  mag: number;
  born: number;
}

const EVENT_LIFE: Record<number, number> = {
  [EV_TRANSFER]: 550,
  [EV_TAKE_WIN]: 550,
  [EV_TAKE_FAIL]: 420,
  [EV_BIRTH]: 500,
  [EV_DEATH]: 800,
  [EV_DEFENSE]: 900,
};
const MAX_VISUAL_EVENTS = 600;
/** Como mucho tantos sucesos nuevos por frame: a alta velocidad se submuestrea. */
const MAX_NEW_PER_FRAME = 24;
const EVENT_PRIORITY: Record<number, number> = {
  [EV_DEFENSE]: 5,
  [EV_TAKE_WIN]: 4,
  [EV_TRANSFER]: 3,
  [EV_TAKE_FAIL]: 2,
  [EV_DEATH]: 1,
  [EV_BIRTH]: 0,
};

/**
 * Renderizador 2D. Lee frames del worker (posiciones y señales), nunca el
 * estado del motor. La cámara admite zoom con la rueda y arrastre.
 */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private resCanvas: HTMLCanvasElement;
  private resCtx: CanvasRenderingContext2D;
  private resImage: ImageData | null = null;
  private frame: FrameMessage | null = null;
  private events: VisualEvent[] = [];
  private cols = 1;
  private rows = 1;
  worldW = 480;
  worldH = 320;
  zoom = 1;
  panX = 0;
  panY = 0;
  selectedId: number | null = null;
  relations: { other: number; trust: number; fear: number }[] = [];
  followId: number | null = null;
  layers: Layers = { resources: true, bonds: true, events: true, hubs: true };
  private dpr = 1;
  private cssW = 1;
  private cssH = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resCanvas = document.createElement('canvas');
    this.resCtx = this.resCanvas.getContext('2d')!;
  }

  configure(worldW: number, worldH: number, cols: number, rows: number): void {
    this.worldW = worldW;
    this.worldH = worldH;
    this.cols = cols;
    this.rows = rows;
    this.resCanvas.width = cols;
    this.resCanvas.height = rows;
    this.resImage = this.resCtx.createImageData(cols, rows);
    this.events = [];
    this.frame = null;
    this.resetView();
  }

  resetView(): void {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.followId = null;
  }

  resize(cssW: number, cssH: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
  }

  private baseScale(): number {
    return Math.min(this.cssW / this.worldW, this.cssH / this.worldH);
  }

  private scale(): number {
    return this.baseScale() * this.zoom;
  }

  worldToScreen(x: number, y: number): [number, number] {
    const s = this.scale();
    const ox = this.cssW / 2 - (this.worldW / 2) * s + this.panX;
    const oy = this.cssH / 2 - (this.worldH / 2) * s + this.panY;
    return [ox + x * s, oy + y * s];
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    const s = this.scale();
    const ox = this.cssW / 2 - (this.worldW / 2) * s + this.panX;
    const oy = this.cssH / 2 - (this.worldH / 2) * s + this.panY;
    return [(sx - ox) / s, (sy - oy) / s];
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.zoom = Math.max(0.6, Math.min(14, this.zoom * factor));
    const [nx, ny] = this.worldToScreen(wx, wy);
    this.panX += sx - nx;
    this.panY += sy - ny;
  }

  pan(dx: number, dy: number): void {
    this.panX += dx;
    this.panY += dy;
    this.followId = null;
  }

  centerOn(x: number, y: number, zoom?: number): void {
    if (zoom) this.zoom = zoom;
    const s = this.scale();
    this.panX = (this.worldW / 2 - x) * s;
    this.panY = (this.worldH / 2 - y) * s;
  }

  /** Id del agente más cercano al punto de pantalla (o null). */
  pick(sx: number, sy: number, maxPx = 12): number | null {
    const f = this.frame;
    if (!f) return null;
    let best: number | null = null;
    let bestD = maxPx * maxPx;
    for (let i = 0; i < f.count; i++) {
      const o = i * FRAME_STRIDE;
      const [px, py] = this.worldToScreen(f.agents[o + F_X], f.agents[o + F_Y]);
      const d = (px - sx) * (px - sx) + (py - sy) * (py - sy);
      if (d < bestD) {
        bestD = d;
        best = f.agents[o + F_ID];
      }
    }
    return best;
  }

  setFrame(frame: FrameMessage): void {
    this.frame = frame;
    if (frame.resources && this.resImage) this.paintResources(frame.resources, frame.shock);
    const now = performance.now();
    const incoming: VisualEvent[] = [];
    for (let i = 0; i < frame.eventCount; i++) {
      const o = i * EVENT_STRIDE;
      incoming.push({
        kind: frame.events[o],
        x1: frame.events[o + 1],
        y1: frame.events[o + 2],
        x2: frame.events[o + 3],
        y2: frame.events[o + 4],
        mag: frame.events[o + 5],
        born: now,
      });
    }
    // Submuestreo estable: prioriza defensas y tomas logradas, y reparte el resto
    let chosen = incoming;
    if (incoming.length > MAX_NEW_PER_FRAME) {
      const sorted = incoming.map((e, i) => ({ e, i })).sort((a, b) => (EVENT_PRIORITY[b.e.kind] ?? 0) - (EVENT_PRIORITY[a.e.kind] ?? 0) || a.i - b.i);
      chosen = sorted.slice(0, MAX_NEW_PER_FRAME).map((x) => x.e);
    }
    for (const e of chosen) {
      if (this.events.length >= MAX_VISUAL_EVENTS) this.events.shift();
      this.events.push(e);
    }
  }

  private paintResources(res: Uint8Array, shock?: Uint8Array): void {
    const img = this.resImage!;
    const d = img.data;
    const [gr, gg, gb] = COLORS.ground;
    const [ar, ag, ab] = COLORS.nutrientA;
    const [br, bg, bb] = COLORS.nutrientB;
    const [dr, dg, db] = COLORS.drought;
    const n = this.cols * this.rows;
    for (let i = 0; i < n; i++) {
      const a = res[i * 2] / 255;
      const b = res[i * 2 + 1] / 255;
      const s = shock ? shock[i] / 255 : 0;
      const ka = 0.42 * Math.sqrt(a);
      const kb = 0.42 * Math.sqrt(b);
      let r = gr + ar * ka + br * kb;
      let g = gg + ag * ka + bg * kb;
      let bl = gb + ab * ka + bb * kb;
      if (s > 0.02) {
        r = r * (1 - 0.5 * s) + dr * 0.5 * s;
        g = g * (1 - 0.5 * s) + dg * 0.5 * s;
        bl = bl * (1 - 0.5 * s) + db * 0.5 * s;
      }
      const o = i * 4;
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = bl;
      d[o + 3] = 255;
    }
    this.resCtx.putImageData(img, 0, 0);
  }

  draw(): void {
    const ctx = this.ctx;
    const f = this.frame;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    const s = this.scale();
    const [ox, oy] = this.worldToScreen(0, 0);

    // Seguir al agente seleccionado
    if (f && this.followId !== null) {
      for (let i = 0; i < f.count; i++) {
        const o = i * FRAME_STRIDE;
        if (f.agents[o + F_ID] === this.followId) {
          this.centerOn(f.agents[o + F_X], f.agents[o + F_Y]);
          break;
        }
      }
    }

    // Terreno
    if (this.layers.resources) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.resCanvas, ox, oy, this.worldW * s, this.worldH * s);
    } else {
      ctx.fillStyle = 'rgb(11,15,21)';
      ctx.fillRect(ox, oy, this.worldW * s, this.worldH * s);
    }
    ctx.strokeStyle = 'rgba(91,106,128,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, this.worldW * s, this.worldH * s);
    if (!f) return;

    const toS = (x: number, y: number): [number, number] => [ox + x * s, oy + y * s];

    // Vínculos
    if (this.layers.bonds && f.bondCount > 0) {
      ctx.strokeStyle = COLORS.bond;
      ctx.lineWidth = Math.max(0.5, Math.min(1.4, s * 0.3));
      ctx.beginPath();
      for (let k = 0; k < f.bondCount; k++) {
        const o = k * 4;
        const [x1, y1] = toS(f.bonds[o], f.bonds[o + 1]);
        const [x2, y2] = toS(f.bonds[o + 2], f.bonds[o + 3]);
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }

    // Relaciones del agente seleccionado
    let selX = 0;
    let selY = 0;
    let selFound = false;
    const posById = new Map<number, [number, number]>();
    if (this.selectedId !== null) {
      for (let i = 0; i < f.count; i++) {
        const o = i * FRAME_STRIDE;
        posById.set(f.agents[o + F_ID], [f.agents[o + F_X], f.agents[o + F_Y]]);
      }
      const p = posById.get(this.selectedId);
      if (p) {
        selFound = true;
        [selX, selY] = toS(p[0], p[1]);
        for (const r of this.relations) {
          const q = posById.get(r.other);
          if (!q) continue;
          const [qx, qy] = toS(q[0], q[1]);
          const fearful = r.fear > Math.max(0, r.trust);
          const w = fearful ? r.fear : Math.abs(r.trust);
          if (w < 0.08) continue;
          ctx.strokeStyle = fearful ? `rgba(229,72,77,${0.25 + 0.6 * w})` : r.trust >= 0 ? `rgba(127,201,127,${0.25 + 0.6 * w})` : `rgba(245,158,11,${0.25 + 0.6 * w})`;
          ctx.lineWidth = 1 + 1.5 * w;
          ctx.beginPath();
          ctx.moveTo(selX, selY);
          ctx.lineTo(qx, qy);
          ctx.stroke();
        }
      }
    }

    // Agentes
    const radiusScale = Math.max(0.8, Math.min(3.2, Math.sqrt(s) * 0.9));
    for (let i = 0; i < f.count; i++) {
      const o = i * FRAME_STRIDE;
      const [x, y] = toS(f.agents[o + F_X], f.agents[o + F_Y]);
      if (x < -10 || y < -10 || x > this.cssW + 10 || y > this.cssH + 10) continue;
      const r = (0.9 + 1.4 * Math.min(1.4, f.agents[o + F_SIZE])) * radiusScale;
      const flags = f.agents[o + F_FLAGS];
      ctx.fillStyle = signalColor(f.agents[o + F_R], f.agents[o + F_G], f.agents[o + F_B]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (flags & FLAG_FIGHTING) {
        ctx.strokeStyle = 'rgba(229,72,77,0.9)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (flags & FLAG_GIVING) {
        ctx.strokeStyle = 'rgba(127,201,127,0.9)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const followers = f.agents[o + F_FOLLOWERS];
      if (this.layers.hubs && followers >= 3) {
        ctx.strokeStyle = COLORS.hubRing;
        ctx.lineWidth = followers >= 8 ? 2 : 1.2;
        ctx.beginPath();
        ctx.arc(x, y, r + 1.5 + Math.sqrt(followers) * 1.3 * radiusScale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Sucesos animados
    if (this.layers.events) {
      const now = performance.now();
      let keep = 0;
      for (let k = 0; k < this.events.length; k++) {
        const e = this.events[k];
        const life = EVENT_LIFE[e.kind] ?? 600;
        const t = (now - e.born) / life;
        if (t >= 1) continue;
        this.events[keep++] = e;
        const a = 1 - t;
        const [x1, y1] = toS(e.x1, e.y1);
        const [x2, y2] = toS(e.x2, e.y2);
        switch (e.kind) {
          case EV_TRANSFER:
            ctx.strokeStyle = `rgba(127,201,127,${0.8 * a})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            break;
          case EV_TAKE_WIN:
          case EV_TAKE_FAIL: {
            const col = e.kind === EV_TAKE_WIN ? '229,72,77' : '245,158,11';
            ctx.strokeStyle = `rgba(${col},${0.95 * a})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            if (e.kind === EV_TAKE_WIN) {
              ctx.beginPath();
              ctx.arc(x2, y2, (2 + 4 * t) * radiusScale * 0.7, 0, Math.PI * 2);
              ctx.stroke();
            }
            break;
          }
          case EV_DEFENSE:
            ctx.strokeStyle = `rgba(244,244,245,${0.8 * a})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(x1, y1, (6 + 18 * t) * radiusScale * 0.7, 0, Math.PI * 2);
            ctx.stroke();
            break;
          case EV_BIRTH:
            ctx.fillStyle = `rgba(221,228,238,${0.6 * a})`;
            ctx.beginPath();
            ctx.arc(x1, y1, (1 + 4 * t) * radiusScale * 0.6, 0, Math.PI * 2);
            ctx.fill();
            break;
          case EV_DEATH: {
            const d = 3 * radiusScale * 0.7;
            ctx.strokeStyle = `rgba(135,150,171,${0.7 * a})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x1 - d, y1 - d);
            ctx.lineTo(x1 + d, y1 + d);
            ctx.moveTo(x1 + d, y1 - d);
            ctx.lineTo(x1 - d, y1 + d);
            ctx.stroke();
            break;
          }
          default:
            break;
        }
      }
      this.events.length = keep;
    }

    // Selección
    if (selFound) {
      ctx.strokeStyle = COLORS.selected;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(selX, selY, 7 * radiusScale, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
