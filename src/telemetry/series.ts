import type { SeriesPoint } from './types';

/**
 * Serie temporal con capacidad fija: cuando se llena, se queda con uno de
 * cada dos puntos y duplica el intervalo de muestreo. Así cubre toda la
 * historia del universo con resolución decreciente hacia el pasado.
 */
export class SeriesBuffer {
  private points: SeriesPoint[] = [];
  private stride = 1;
  private counter = 0;

  constructor(private readonly capacity: number) {}

  push(p: SeriesPoint): void {
    this.counter++;
    if (this.counter % this.stride !== 0) return;
    this.points.push(p);
    if (this.points.length > this.capacity) {
      this.points = this.points.filter((_, i) => i % 2 === 1);
      this.stride *= 2;
    }
  }

  snapshot(): SeriesPoint[] {
    return this.points.map((p) => ({ ...p }));
  }
}
