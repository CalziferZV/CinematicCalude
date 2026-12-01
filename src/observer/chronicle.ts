import type { EmergentEvent } from '../telemetry/types';
import type { ReadonlySnapshot } from './types';

export interface ChronicleChapter {
  fromYear: number;
  toYear: number;
  population: [number, number];
  giniWealth: number;
  maxFollowers: number;
  centralization: number;
  consent: number;
  takesPerCapita: number;
  transfersPerCapita: number;
  clusters: number;
  otherRegard: number;
  helpReflex: number;
  events: string[];
}

const CHAPTER_YEARS = 2;
const MAX_CHAPTERS = 40;
const MAX_RECENT = 60;

/**
 * Memoria propia del Cronista: resume la historia en capítulos de dos años
 * a partir de los snapshots recibidos. Vive solo en la capa del observador
 * y nunca vuelve al motor.
 */
export class Chronicle {
  chapters: ChronicleChapter[] = [];
  recent: EmergentEvent[] = [];
  private current: { start: number; popStart: number; samples: ReadonlySnapshot[]; events: EmergentEvent[] } | null = null;
  private runId = '';

  reset(): void {
    this.chapters = [];
    this.recent = [];
    this.current = null;
  }

  ingest(s: ReadonlySnapshot): void {
    if (s.runId !== this.runId) {
      this.reset();
      this.runId = s.runId;
    }
    for (const e of s.events) {
      this.recent.push(e as EmergentEvent);
      if (this.recent.length > MAX_RECENT) this.recent.shift();
    }
    if (!this.current) this.current = { start: Math.floor(s.year), popStart: s.population.alive, samples: [], events: [] };
    this.current.samples.push(s);
    for (const e of s.events) if (e.severity >= 0.5) this.current.events.push(e as EmergentEvent);
    if (s.year - this.current.start >= CHAPTER_YEARS) this.closeChapter(s);
  }

  private closeChapter(end: ReadonlySnapshot): void {
    const c = this.current!;
    const n = c.samples.length;
    const avg = (f: (x: ReadonlySnapshot) => number) => c.samples.reduce((a, x) => a + f(x), 0) / Math.max(1, n);
    const byKind = new Map<string, EmergentEvent[]>();
    for (const e of c.events) {
      const arr = byKind.get(e.kind) ?? [];
      arr.push(e);
      byKind.set(e.kind, arr);
    }
    const events: string[] = [];
    for (const [kind, arr] of byKind) {
      const top = [...arr].sort((a, b) => b.severity - a.severity)[0];
      events.push(arr.length > 1 ? `${kind} ×${arr.length} (p. ej.: ${top.description})` : top.description);
    }
    this.chapters.push({
      fromYear: c.start,
      toYear: Math.floor(end.year),
      population: [c.popStart, end.population.alive],
      giniWealth: avg((x) => x.economy.giniWealth),
      maxFollowers: Math.max(...c.samples.map((x) => x.structure.maxFollowers)),
      centralization: avg((x) => x.structure.degreeCentralization),
      consent: avg((x) => x.cognition.consentCoercionRatio),
      takesPerCapita: avg((x) => (x.conflict.takes * 10000) / Math.max(1, x.population.alive * 30)),
      transfersPerCapita: avg((x) => (x.economy.transfers * 10000) / Math.max(1, x.population.alive * 30)),
      clusters: avg((x) => x.structure.clusterCount),
      otherRegard: end.cognition.meanOtherRegard,
      helpReflex: end.cognition.meanHelpReflex,
      events: events.slice(0, 8),
    });
    if (this.chapters.length > MAX_CHAPTERS) {
      // Funde los dos capítulos más antiguos para conservar memoria lejana con menos detalle
      const [a, b] = this.chapters.splice(0, 2);
      this.chapters.unshift({
        ...b,
        fromYear: a.fromYear,
        population: [a.population[0], b.population[1]],
        events: [...a.events.slice(0, 3), ...b.events.slice(0, 3)],
      });
    }
    this.current = { start: Math.floor(end.year), popStart: end.population.alive, samples: [], events: [] };
  }
}
