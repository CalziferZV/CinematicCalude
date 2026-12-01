import type { MatterLedger, Shock, WorldConfig } from '../types';
import { Noise2D } from '../core/noise';
import { Rng } from '../core/rng';
import { TAU, clamp01, dexp, dsin } from '../core/dmath';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Cuadrícula de recursos en formato SoA (arrays paralelos).
 * Dos nutrientes, a y b, distribuidos en campos de ruido anticorrelados:
 * donde abunda uno escasea el otro, lo que crea ganancias reales de intercambio.
 */
export class ResourceGrid {
  readonly cols: number;
  readonly rows: number;
  readonly n: number;
  readonly cellSize: number;
  readonly stockA: Float64Array;
  readonly stockB: Float64Array;
  readonly capA: Float64Array;
  readonly capB: Float64Array;
  readonly baseCapA: Float64Array;
  readonly baseCapB: Float64Array;
  readonly regenA: Float64Array;
  readonly regenB: Float64Array;
  readonly shock: Float64Array;
  readonly depleted: Int32Array;
  /** factor estacional actual por fila (latitud) */
  readonly rowSeason: Float64Array;
  private readonly rowPhase: Float64Array;

  constructor(private readonly config: WorldConfig, rng: Rng) {
    const { width, height, cellSize } = config.world;
    const eco = config.ecology;
    this.cellSize = cellSize;
    this.cols = Math.ceil(width / cellSize);
    this.rows = Math.ceil(height / cellSize);
    this.n = this.cols * this.rows;
    const mk = () => new Float64Array(this.n);
    this.stockA = mk();
    this.stockB = mk();
    this.capA = mk();
    this.capB = mk();
    this.baseCapA = mk();
    this.baseCapB = mk();
    this.regenA = mk();
    this.regenB = mk();
    this.shock = mk();
    this.shock.fill(1);
    this.depleted = new Int32Array(this.n);
    this.rowSeason = new Float64Array(this.rows);
    this.rowPhase = new Float64Array(this.rows);

    const noiseA = new Noise2D(rng);
    const noiseB = new Noise2D(rng);
    const noiseR = new Noise2D(rng);
    for (let cy = 0; cy < this.rows; cy++) {
      this.rowPhase[cy] = TAU * eco.seasonPhaseGradient * (cy / Math.max(1, this.rows - 1));
      for (let cx = 0; cx < this.cols; cx++) {
        const i = cy * this.cols + cx;
        const x = (cx + 0.5) * cellSize;
        const y = (cy + 0.5) * cellSize;
        const u = x / eco.noiseScale;
        const v = y / eco.noiseScale;
        const fA0 = noiseA.fbm(u, v, eco.noiseOctaves);
        const fBraw = noiseB.fbm(u + 31.7, v + 11.3, eco.noiseOctaves);
        const fB0 = clamp01(0.5 + 0.85 * (0.5 - fA0) + 0.6 * (fBraw - 0.5));
        const richness = noiseR.fbm(u * 0.7 + 7.1, v * 0.7 + 3.3, eco.noiseOctaves);
        const land = smoothstep(eco.barrenThreshold - 0.05, eco.barrenThreshold + 0.05, richness);
        const fA = smoothstep(0.2, 0.8, fA0);
        const fB = smoothstep(0.2, 0.8, fB0);
        const landFactor = 0.04 + 0.96 * land;
        this.baseCapA[i] = eco.capacityMax * (0.12 + 0.88 * fA) * landFactor;
        this.baseCapB[i] = eco.capacityMax * (0.12 + 0.88 * fB) * landFactor;
        this.regenA[i] = eco.regenBase * (0.3 + 0.7 * fA) * landFactor;
        this.regenB[i] = eco.regenBase * (0.3 + 0.7 * fB) * landFactor;
        this.capA[i] = this.baseCapA[i];
        this.capB[i] = this.baseCapB[i];
        this.stockA[i] = this.capA[i] * 0.7;
        this.stockB[i] = this.capB[i] * 0.7;
      }
    }
  }

  cellIndexAt(x: number, y: number): number {
    let cx = Math.floor(x / this.cellSize);
    let cy = Math.floor(y / this.cellSize);
    if (cx < 0) cx = 0;
    else if (cx >= this.cols) cx = this.cols - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.rows) cy = this.rows - 1;
    return cy * this.cols + cx;
  }

  /** Factor de crecimiento local (estación x sequía) que un agente puede percibir. */
  growthFactor(i: number): number {
    const cy = Math.floor(i / this.cols);
    return this.rowSeason[cy] * this.shock[i];
  }

  /** Deposita materia en una celda (muertes, desbordes). Puede superar la capacidad: se pudrirá. */
  deposit(i: number, a: number, b: number): void {
    this.stockA[i] += a;
    this.stockB[i] += b;
  }

  /** Avanza la ecología un tick. */
  step(tick: number, shocks: Shock[], rng: Rng, ledger: MatterLedger): void {
    const eco = this.config.ecology;
    const A = eco.seasonAmplitude;
    const base = (TAU * tick) / eco.seasonPeriod;
    for (let cy = 0; cy < this.rows; cy++) {
      const s = 1 + A * dsin(base + this.rowPhase[cy]);
      this.rowSeason[cy] = s < 0 ? 0 : s;
    }

    // Sequías: proceso de Poisson discreto
    if (rng.chance(eco.shockRate)) {
      const duration = Math.round(eco.shockDuration * rng.range(0.7, 1.3));
      shocks.push({
        cx: rng.range(0, this.config.world.width),
        cy: rng.range(0, this.config.world.height),
        radius: eco.shockRadius * rng.range(0.7, 1.3),
        severity: eco.shockSeverity * rng.range(0.6, 1.0),
        ticksLeft: duration,
        duration,
      });
    }
    this.shock.fill(1);
    for (let k = shocks.length - 1; k >= 0; k--) {
      const sh = shocks[k];
      const elapsed = sh.duration - sh.ticksLeft;
      const envelope = dsin((Math.PI * elapsed) / sh.duration);
      const sigma = sh.radius * 0.5;
      const inv2s2 = 1 / (2 * sigma * sigma);
      const x0 = Math.max(0, Math.floor((sh.cx - sh.radius) / this.cellSize));
      const x1 = Math.min(this.cols - 1, Math.floor((sh.cx + sh.radius) / this.cellSize));
      const y0 = Math.max(0, Math.floor((sh.cy - sh.radius) / this.cellSize));
      const y1 = Math.min(this.rows - 1, Math.floor((sh.cy + sh.radius) / this.cellSize));
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const dx = (cx + 0.5) * this.cellSize - sh.cx;
          const dy = (cy + 0.5) * this.cellSize - sh.cy;
          const d2 = dx * dx + dy * dy;
          if (d2 > sh.radius * sh.radius) continue;
          const i = cy * this.cols + cx;
          this.shock[i] *= 1 - sh.severity * envelope * dexp(-d2 * inv2s2);
        }
      }
      sh.ticksLeft--;
      if (sh.ticksLeft <= 0) shocks.splice(k, 1);
    }

    // Regeneración logística + rebrote + pudrición del excedente
    let regenerated = 0;
    let decayed = 0;
    for (let i = 0; i < this.n; i++) {
      const cy = (i / this.cols) | 0;
      const g = this.rowSeason[cy] * this.shock[i];
      // nutriente a
      let s = this.stockA[i];
      let cap = this.capA[i];
      if (s < cap) {
        const room = 1 - s / cap;
        const growth = (this.regenA[i] * g * s + eco.seedRegen * cap * g) * room;
        s += growth;
        regenerated += growth;
      } else if (s > cap) {
        const d = eco.groundDecay * (s - cap);
        s -= d;
        decayed += d;
      }
      this.stockA[i] = s;
      // nutriente b
      s = this.stockB[i];
      cap = this.capB[i];
      if (s < cap) {
        const room = 1 - s / cap;
        const growth = (this.regenB[i] * g * s + eco.seedRegen * cap * g) * room;
        s += growth;
        regenerated += growth;
      } else if (s > cap) {
        const d = eco.groundDecay * (s - cap);
        s -= d;
        decayed += d;
      }
      this.stockB[i] = s;

      // Degradación por sobreexplotación y recuperación lenta
      const totalCap = this.capA[i] + this.capB[i];
      if (totalCap <= 0) continue;
      const ratio = (this.stockA[i] + this.stockB[i]) / totalCap;
      if (ratio < eco.depletionThreshold) {
        this.depleted[i]++;
        if (this.depleted[i] > eco.depletionLag) {
          const f = 1 - eco.degradationRate;
          this.capA[i] = Math.max(this.baseCapA[i] * 0.2, this.capA[i] * f);
          this.capB[i] = Math.max(this.baseCapB[i] * 0.2, this.capB[i] * f);
        }
      } else {
        if (this.depleted[i] > 0) this.depleted[i] = Math.max(0, this.depleted[i] - 2);
        if (ratio > 0.5) {
          this.capA[i] += eco.recoveryRate * (this.baseCapA[i] - this.capA[i]);
          this.capB[i] += eco.recoveryRate * (this.baseCapB[i] - this.capB[i]);
        }
      }
    }
    ledger.regenerated += regenerated;
    ledger.groundDecayed += decayed;
  }

  totalStock(): number {
    let t = 0;
    for (let i = 0; i < this.n; i++) t += this.stockA[i] + this.stockB[i];
    return t;
  }
}
