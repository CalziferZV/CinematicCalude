import type { Chronicle } from './chronicle';
import type { ReadonlySnapshot } from './types';
import { agentName } from './names';

/** Sustituye «#123» por «Nombre (#123)» para que el Cronista hable de personas con nombre. */
const withNames = (text: string) => text.replace(/#(\d+)/g, (_, id: string) => `${agentName(Number(id))} (#${id})`);

const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const pct = (x: number) => `${Math.round(x * 100)}%`;

function seasonName(phase: number): string {
  // la fase 0 corresponde a crecimiento medio ascendente (seno = 0)
  if (phase < 0.25) return 'primavera (crecimiento en aumento)';
  if (phase < 0.5) return 'verano (máximo crecimiento)';
  if (phase < 0.75) return 'otoño (crecimiento en descenso)';
  return 'invierno (mínimo crecimiento)';
}

function trend(values: number[]): string {
  if (values.length < 4) return 'sin datos suficientes';
  const k = Math.max(1, Math.floor(values.length / 4));
  const a = values.slice(0, k).reduce((s, v) => s + v, 0) / k;
  const b = values.slice(-k).reduce((s, v) => s + v, 0) / k;
  const rel = (b - a) / (Math.abs(a) + 1e-6);
  if (Math.abs(rel) < 0.1) return `estable (~${f(b)})`;
  return `${rel > 0 ? 'al alza' : 'a la baja'} (${f(a)} → ${f(b)})`;
}

/**
 * Convierte el último snapshot y la crónica en un texto compacto para el
 * Cronista. Es todo lo que el modelo sabe del mundo: datos, nunca acceso.
 */
export function buildContext(s: ReadonlySnapshot, chronicle: Chronicle, maxChars = 14000): string {
  const L: string[] = [];
  const st = s.structure;
  const ec = s.economy;
  const co = s.cognition;
  L.push(`## Estado actual — universo "${s.runId}" (semilla ${s.seed}, configuración ${s.configHash})`);
  L.push(`Tick ${s.tick} · año ${f(s.year, 1)} · ${seasonName(s.seasonPhase)} · factor de crecimiento vegetal medio ${f(s.seasonFactor)}`);
  L.push(
    `Población ${s.population.alive} (generación máx. ${s.population.maxGeneration}, media ${f(s.population.meanGeneration, 1)}, edad media ${Math.round(s.population.meanAge)} ticks). ` +
      `En la última ventana: ${s.population.births} nacimientos; muertes por inanición ${s.population.deathsStarvation}, por lesiones ${s.population.deathsContest}, por edad ${s.population.deathsAge}.`,
  );
  L.push(
    `Economía: energía media ${f(ec.meanEnergy, 0)}/100, bienestar medio ${f(ec.meanWealth, 0)}, Gini del bienestar ${f(ec.giniWealth)}, el 10% más rico tiene el ${pct(ec.top10Share)}. ` +
      `Materia cargada total ${f(ec.totalCarried, 0)}, stock vegetal ${f(ec.totalStock, 0)} (${pct(s.ecology.meanStockRatio)} de la capacidad). ` +
      `Especialización recolectora ${f(ec.specializationIndex)}. Transferencias voluntarias en la ventana: ${ec.transfers} (volumen ${f(ec.transferVolume, 1)}), reciprocidad ${f(ec.reciprocity)}. Flujos de vínculo: ${f(ec.bondFlowVolume, 1)}.`,
  );
  L.push(
    `Conflicto: ${s.conflict.takes} apropiaciones por la fuerza (éxito ${pct(s.conflict.takeSuccessRate)}, botín ${f(s.conflict.takeVolume, 1)}, destruido ${f(s.conflict.deadweightLost, 1)}); ` +
      `episodios con ayuda ${s.conflict.helpEvents} (media ${f(s.conflict.meanHelpers, 1)} ayudantes); defensas colectivas (≥3) ${s.conflict.collectiveDefenses}.`,
  );
  L.push(
    `Estructura: ${pct(st.bondedFraction)} de los agentes sigue a alguien (vínculos mutuos ${pct(st.mutualBondFraction)}; con confianza negativa hacia el seguido ${pct(st.distrustBondFraction)}; con más miedo que confianza ${pct(st.fearBondFraction)}); ${st.hubCount} nodos con ≥3 seguidores, máximo ${st.maxFollowers}; ` +
      `profundidad jerárquica máxima ${st.maxDepth} (niveles con ramificación); centralización de grado ${f(st.degreeCentralization, 3)}; jerarquía de flujo ${f(st.flowHierarchy)}; rotación de nodos ${st.hubTurnover}; persistencia de los vínculos ${pct(st.bondPersistence)} (seguidores que siguen al mismo nodo que en la medición anterior, ~30 ticks antes: mide la lealtad). ` +
      `Comunidades (≥4 miembros) ${st.clusterCount}, la mayor reúne el ${pct(st.largestClusterShare)}; modularidad ${f(st.modularity)}.`,
  );
  L.push(
    `Cognición: confianza media ${f(co.meanTrust)}, miedo medio ${f(co.meanFear)}, ratio consentimiento/coerción en vínculos ${f(co.consentCoercionRatio)} (1 = solo confianza, 0 = solo miedo); ` +
      `diversidad de políticas ${f(co.policyDiversity)}; reflejo de ayuda medio ${f(co.meanHelpReflex)}; consideración por otros (gen ρ) media ${f(co.meanOtherRegard, 3)} (partió de ~0.01); imitaciones ${co.imitations}.`,
  );
  const shares = Object.entries(co.actionShare)
    .map(([k, v]) => `${k} ${pct(v)}`)
    .join(', ');
  L.push(`Acciones (proporción dentro de su cabeza física/social): ${shares}.`);
  L.push(`Señales: entropía ${f(s.signals.entropy)}; modos dominantes: ${s.signals.modes.map((m) => `rgb(${m.centroid.map((c) => Math.round(c * 255)).join(',')}) ${pct(m.share)}`).join('; ') || 'ninguno'}.`);
  L.push(`Ecología: ${pct(s.ecology.degradedFraction)} de la tierra degradada; sequías activas ${s.ecology.activeShocks}.`);

  if (st.hubs.length > 0) {
    L.push('');
    L.push('### Nodos con más seguidores');
    for (const h of st.hubs.slice(0, 8)) {
      L.push(
        `- #${h.id}: ${h.followers} seguidores directos (red ${h.subtreeSize}, ${h.depth} niveles), lleva ${h.tenure} ticks como nodo, edad ${h.age}, gen. ${h.generation}; ` +
          `recibe ${f(h.inflowRate)}/tick y regala ${f(h.outflowRate)}/tick (redistribución ${f(h.redistributionRatio)}); confianza de sus seguidores ${f(h.trustIn)}, miedo ${f(h.fearIn)}; ${h.kinFollowers} seguidores son hijos suyos.`,
      );
    }
  }
  if (st.clusters.length > 0) {
    L.push('');
    L.push('### Comunidades más grandes (grafo de confianza y vínculos)');
    for (const c of st.clusters.slice(0, 8)) {
      L.push(
        `- C${c.id}: ${c.size} miembros en (${Math.round(c.centroid[0])}, ${Math.round(c.centroid[1])}) radio ${Math.round(c.spatialRadius)}; confianza interna ${f(c.internalTrust)}; ` +
          `bienestar medio ${f(c.meanWealth, 0)} (Gini ${f(c.giniWealth)}); ${c.hubId !== null ? `nodo principal #${c.hubId}` : 'sin nodo destacado'}; señal media rgb(${c.meanSignal.map((v) => Math.round(v * 255)).join(',')}).`,
      );
    }
  }

  const series = s.series;
  if (series.length > 3) {
    L.push('');
    L.push(`### Tendencias (${series.length} puntos desde el tick ${series[0].tick})`);
    L.push(`Población: ${trend(series.map((p) => p.population))}. Gini: ${trend(series.map((p) => p.giniWealth))}. Máx. seguidores: ${trend(series.map((p) => p.maxFollowers))}.`);
    L.push(`Apropiaciones/100 agentes/100 ticks: ${trend(series.map((p) => p.takesPerCapita))}. Transferencias: ${trend(series.map((p) => p.transfersPerCapita))}. Vinculados: ${trend(series.map((p) => p.bondedFraction))}.`);
    L.push(`Consentimiento: ${trend(series.map((p) => p.consent))}. Comunidades: ${trend(series.map((p) => p.clusters))}. Stock vegetal: ${trend(series.map((p) => p.stockRatio))}.`);
    L.push(`Persistencia de los vínculos (lealtad): ${trend(series.map((p) => p.bondPersistence))}.`);
  }

  if (chronicle.recent.length > 0) {
    L.push('');
    L.push('### Hitos recientes (del más antiguo al más reciente)');
    for (const e of chronicle.recent.slice(-25)) L.push(`- [año ${f(e.tick / (s.tick / Math.max(1e-9, s.year)), 1)}] ${e.kind}: ${e.description}`);
  }

  if (chronicle.chapters.length > 0) {
    L.push('');
    L.push('### Crónica por capítulos');
    for (const c of chronicle.chapters.slice(-14)) {
      L.push(
        `- Años ${c.fromYear}–${c.toYear}: población ${c.population[0]}→${c.population[1]}, Gini ${f(c.giniWealth)}, máx. seguidores ${c.maxFollowers}, centralización ${f(c.centralization, 3)}, ` +
          `consentimiento ${f(c.consent)}, apropiaciones ${f(c.takesPerCapita)}, transferencias ${f(c.transfersPerCapita)}, comunidades ${f(c.clusters, 0)}, ρ ${f(c.otherRegard, 3)}, reflejo de ayuda ${f(c.helpReflex)}.` +
          (c.events.length ? ` Hitos: ${c.events.join(' | ')}` : ''),
      );
    }
  }
  let out = withNames(L.join('\n'));
  if (out.length > maxChars) out = out.slice(0, maxChars) + '\n[…recortado]';
  return out;
}

/** Contexto para comparar universos a partir de un informe del modo multiverso. */
export function buildComparisonContext(report: unknown, maxChars = 16000): string {
  let text: string;
  try {
    text = JSON.stringify(report, null, 1);
  } catch {
    text = String(report);
  }
  if (text.length > maxChars) text = text.slice(0, maxChars) + '\n[…recortado]';
  return `## Informe del modo multiverso (ejecuciones sin interfaz)\n${text}`;
}
