/**
 * Spatial hash uniforme reconstruido por counting sort.
 *
 * Con densidad acotada, una consulta de radio r <= cellSize examina 3x3
 * celdas: coste O(1) amortizado. El orden de los resultados depende solo
 * del orden de inserción, así que es determinista.
 */
export class SpatialHash {
  readonly cols: number;
  readonly rows: number;
  private cellStart: Int32Array;
  private cellCount: Int32Array;
  private items: Int32Array;
  private xs: Float64Array;
  private ys: Float64Array;
  private n = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly cellSize: number,
    capacity: number,
  ) {
    this.cols = Math.max(1, Math.ceil(width / cellSize));
    this.rows = Math.max(1, Math.ceil(height / cellSize));
    this.cellStart = new Int32Array(this.cols * this.rows + 1);
    this.cellCount = new Int32Array(this.cols * this.rows);
    this.items = new Int32Array(capacity);
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
  }

  private cellOf(x: number, y: number): number {
    let cx = Math.floor(x / this.cellSize);
    let cy = Math.floor(y / this.cellSize);
    if (cx < 0) cx = 0;
    else if (cx >= this.cols) cx = this.cols - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.rows) cy = this.rows - 1;
    return cy * this.cols + cx;
  }

  /** Reconstruye con las posiciones dadas (índices 0..n-1). */
  rebuild(n: number, getX: (i: number) => number, getY: (i: number) => number): void {
    if (n > this.items.length) {
      const cap = Math.max(n, this.items.length * 2);
      this.items = new Int32Array(cap);
      this.xs = new Float64Array(cap);
      this.ys = new Float64Array(cap);
    }
    this.n = n;
    this.cellCount.fill(0);
    const cellIdx = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const x = getX(i);
      const y = getY(i);
      this.xs[i] = x;
      this.ys[i] = y;
      const c = this.cellOf(x, y);
      cellIdx[i] = c;
      this.cellCount[c]++;
    }
    let acc = 0;
    for (let c = 0; c < this.cellCount.length; c++) {
      this.cellStart[c] = acc;
      acc += this.cellCount[c];
    }
    this.cellStart[this.cellCount.length] = acc;
    const fill = this.cellStart.slice(0, this.cellCount.length);
    for (let i = 0; i < n; i++) {
      const c = cellIdx[i];
      this.items[fill[c]++] = i;
    }
  }

  /**
   * Índices dentro del radio r de (x, y), excluyendo `exclude`.
   * Escribe en `out` y devuelve cuántos encontró.
   */
  query(x: number, y: number, r: number, exclude: number, out: number[]): number {
    out.length = 0;
    const r2 = r * r;
    const span = Math.ceil(r / this.cellSize);
    let cx0 = Math.floor(x / this.cellSize) - span;
    let cx1 = Math.floor(x / this.cellSize) + span;
    let cy0 = Math.floor(y / this.cellSize) - span;
    let cy1 = Math.floor(y / this.cellSize) + span;
    if (cx0 < 0) cx0 = 0;
    if (cy0 < 0) cy0 = 0;
    if (cx1 >= this.cols) cx1 = this.cols - 1;
    if (cy1 >= this.rows) cy1 = this.rows - 1;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * this.cols + cx;
        const end = this.cellStart[c + 1];
        for (let k = this.cellStart[c]; k < end; k++) {
          const i = this.items[k];
          if (i === exclude) continue;
          const dx = this.xs[i] - x;
          const dy = this.ys[i] - y;
          if (dx * dx + dy * dy <= r2) out.push(i);
        }
      }
    }
    return out.length;
  }

  size(): number {
    return this.n;
  }
}
