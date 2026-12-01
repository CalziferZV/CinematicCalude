import type { ReadonlyEvent, Snapshot } from '../hooks/useSimulation';
import { agentName } from './names';

/**
 * Traducción de la telemetría a lenguaje de juego: indicadores con nombre,
 * eras, logros y noticias legibles. Solo presentación: no cambia nada del
 * mundo ni de lo que ve el Cronista.
 */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export interface Meter {
  id: string;
  name: string;
  value: number; // 0..1, más es «mejor» en su eje
  state: string;
  left: string; // extremo bajo
  right: string; // extremo alto
  hint: string;
}

function pick(v: number, labels: [number, string][]): string {
  for (const [threshold, label] of labels) if (v >= threshold) return label;
  return labels[labels.length - 1][1];
}

export function societyMeters(s: Snapshot): Meter[] {
  const n = Math.max(1, s.population.alive);
  const takes = (s.conflict.takes * 10000) / (n * 30);
  const peace = 1 - clamp01(takes / 110);
  const equality = 1 - clamp01((s.economy.giniWealth - 0.05) / 0.4);
  const trust = clamp01(s.cognition.consentCoercionRatio);
  const unity = clamp01(0.45 * s.structure.bondedFraction + 0.55 * clamp01(s.structure.maxFollowers / 12));
  const hasBonds = s.structure.bonds > 0;
  const loyalty = hasBonds ? clamp01((s.structure.bondPersistence - 0.15) / 0.65) : 0;
  const altruism = clamp01((s.cognition.meanOtherRegard - 0.01) / 0.15);
  const abundance = clamp01((s.ecology.meanStockRatio - 0.1) / 0.55);
  return [
    {
      id: 'peace',
      name: 'Paz',
      value: peace,
      state: pick(peace, [[0.8, 'En paz'], [0.6, 'Tranquila'], [0.35, 'Tensa'], [0, 'Violenta']]),
      left: 'violencia',
      right: 'paz',
      hint: 'Cuántos robos por la fuerza hay. Más paz = menos robos.',
    },
    {
      id: 'equality',
      name: 'Igualdad',
      value: equality,
      state: pick(equality, [[0.75, 'Muy igualitaria'], [0.5, 'Igualitaria'], [0.25, 'Desigual'], [0, 'Muy desigual']]),
      left: 'desigual',
      right: 'igual',
      hint: 'Si la riqueza está repartida o la acaparan unos pocos.',
    },
    {
      id: 'trust',
      name: 'Confianza',
      value: trust,
      state: pick(trust, [[0.7, 'Confían'], [0.45, 'Mezcla'], [0.25, 'Recelo'], [0, 'Miedo']]),
      left: 'miedo',
      right: 'confianza',
      hint: 'Por qué siguen a otros: porque se fían de ellos o porque les temen.',
    },
    {
      id: 'unity',
      name: 'Unión',
      value: unity,
      state: pick(unity, [[0.75, 'Muy unida'], [0.5, 'Organizada'], [0.25, 'Grupos pequeños'], [0, 'Dispersa']]),
      left: 'dispersa',
      right: 'unida',
      hint: 'Cuántos siguen a alguien y lo grandes que son los grupos.',
    },
    {
      id: 'loyalty',
      name: 'Lealtad',
      value: loyalty,
      // Escala absoluta: con un 34 % de vínculos que duran 30 ticks (lo típico) ya son «cambiantes»
      state: hasBonds ? pick(loyalty, [[0.75, 'Muy leales'], [0.5, 'Bastante leales'], [0.25, 'Cambiantes'], [0, 'Volátiles']]) : 'Sin lazos',
      left: 'volátil',
      right: 'leal',
      hint: 'Cuántos siguen ahora al mismo líder que hace un momento. Si es baja, los seguidores cambian de líder sin parar.',
    },
    {
      id: 'altruism',
      name: 'Solidaridad',
      value: altruism,
      state: pick(altruism, [[0.7, 'Muy solidaria'], [0.4, 'Solidaria'], [0.15, 'Algo solidaria'], [0, 'Egoísta']]),
      left: 'egoísmo',
      right: 'solidaridad',
      hint: 'Un rasgo que se hereda: cuánto les importa el bienestar de los suyos. Empezó en casi cero; si sube, lo ha elegido la evolución.',
    },
    {
      id: 'abundance',
      name: 'Abundancia',
      value: abundance,
      state: pick(abundance, [[0.7, 'Abundancia'], [0.45, 'Buena'], [0.2, 'Justa'], [0, 'Escasez']]),
      left: 'escasez',
      right: 'abundancia',
      hint: 'Cuánta comida crece en el mundo ahora mismo.',
    },
  ];
}

export interface Era {
  name: string;
  description: string;
}

/** La «era» del mundo: una etiqueta narrativa para la situación actual. */
export function eraOf(s: Snapshot, events: readonly ReadonlyEvent[]): Era {
  const n = Math.max(1, s.population.alive);
  const takes = (s.conflict.takes * 10000) / (n * 30);
  const recentHunger = events.some((e) => (e.kind === 'FAMINE' || e.kind === 'POPULATION_CRASH') && s.tick - e.tick < 900);
  const st = s.structure;
  if (s.population.alive === 0) return { name: 'El silencio', description: 'No queda nadie con vida.' };
  if (s.year < 0.4) return { name: 'El despertar', description: 'Los primeros habitantes recorren un mundo vacío. Nadie conoce a nadie.' };
  if (recentHunger) return { name: 'Tiempos de hambre', description: 'La comida no llega para todos y muchos mueren.' };
  if (takes > 70) return { name: 'Era de los saqueos', description: 'Robar es frecuente: la fuerza manda más que el trabajo.' };
  if (st.maxFollowers >= 9 && s.cognition.consentCoercionRatio < 0.4) return { name: 'Era del miedo', description: 'Hay figuras con muchos seguidores, pero muchos las siguen por temor.' };
  if (st.maxFollowers >= 9) return { name: 'Era de los grandes líderes', description: 'Algunas figuras reúnen a muchos seguidores a su alrededor.' };
  if (st.maxFollowers >= 6) return { name: 'Era de los líderes', description: 'Empiezan a destacar figuras a las que otros siguen.' };
  if (st.clusterCount >= 20 && s.cognition.meanTrust > 0.02) return { name: 'Era de las bandas', description: 'Pequeños grupos que se conocen y se defienden entre sí.' };
  return { name: 'Era de la dispersión', description: 'Cada cual va a lo suyo; los lazos son débiles.' };
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: IconName;
}

export type IconName = 'gift' | 'fist' | 'link' | 'shield' | 'star' | 'crown' | 'baton' | 'pyramid' | 'scatter' | 'heart' | 'people' | 'hourglass' | 'skull' | 'swords' | 'palette' | 'tree';

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_gift', title: 'Primer regalo', description: 'Alguien comparte comida por primera vez.', icon: 'gift' },
  { id: 'first_take', title: 'Primer robo', description: 'Alguien toma por la fuerza lo que no es suyo.', icon: 'fist' },
  { id: 'first_bond', title: 'Primer seguidor', description: 'Alguien decide seguir a otro.', icon: 'link' },
  { id: 'defense', title: 'Todos a una', description: 'Tres o más vecinos defienden juntos a uno de los suyos.', icon: 'shield' },
  { id: 'leader', title: 'Nace un líder', description: 'Alguien reúne a cinco seguidores.', icon: 'star' },
  { id: 'big_leader', title: 'Gran líder', description: 'Alguien llega a diez seguidores a la vez.', icon: 'crown' },
  { id: 'succession', title: 'El relevo', description: 'Muere un líder y sus seguidores pasan a seguir a otro.', icon: 'baton' },
  { id: 'pyramid', title: 'Pirámide', description: 'Una jerarquía de tres niveles: seguidores de seguidores de alguien.', icon: 'pyramid' },
  { id: 'revolt', title: 'Desbandada', description: 'Un líder pierde de golpe a la mitad de sus seguidores.', icon: 'scatter' },
  { id: 'altruism', title: 'Corazones generosos', description: 'La solidaridad heredada se multiplica por cinco.', icon: 'heart' },
  { id: 'thousand', title: 'Mil almas', description: 'El mundo llega a mil habitantes.', icon: 'people' },
  { id: 'decade', title: 'Una década', description: 'El mundo cumple diez años.', icon: 'hourglass' },
  { id: 'famine', title: 'Hambruna', description: 'Muchos mueren de hambre a la vez.', icon: 'skull' },
  { id: 'clash', title: 'Choque de grupos', description: 'Dos grupos se roban una y otra vez.', icon: 'swords' },
  { id: 'fashion', title: 'La moda', description: 'Casi todos acaban luciendo colores parecidos.', icon: 'palette' },
  { id: 'generations', title: 'Diez generaciones', description: 'Viven ya los tataranietos de los tataranietos.', icon: 'tree' },
];

const EVENT_ACHIEVEMENT: Partial<Record<string, string>> = {
  FIRST_TRANSFER: 'first_gift',
  FIRST_TAKE: 'first_take',
  FIRST_BOND: 'first_bond',
  COLLECTIVE_DEFENSE: 'defense',
  HUB_EMERGED: 'leader',
  HUB_SUCCESSION: 'succession',
  MASS_DETACHMENT: 'revolt',
  FAMINE: 'famine',
  INTERGROUP_CONFLICT: 'clash',
  SIGNAL_CONVERGENCE: 'fashion',
};

/** Logros que se cumplen con este snapshot (incluidos los ya cumplidos). */
export function achievementsMet(s: Snapshot, events: readonly ReadonlyEvent[]): Set<string> {
  const met = new Set<string>();
  for (const e of events) {
    const id = EVENT_ACHIEVEMENT[e.kind];
    if (id) met.add(id);
    if (e.kind === 'DEPTH_INCREASED' && (e.metrics.depth ?? 0) >= 3) met.add('pyramid');
  }
  if (s.structure.maxFollowers >= 5) met.add('leader');
  if (s.structure.maxFollowers >= 10) met.add('big_leader');
  if (s.year >= 0.5 && s.structure.maxDepth >= 3) met.add('pyramid');
  if (s.cognition.meanOtherRegard >= 0.05) met.add('altruism');
  if (s.population.alive >= 1000) met.add('thousand');
  if (s.year >= 10) met.add('decade');
  if (s.population.maxGeneration >= 10) met.add('generations');
  return met;
}

export interface News {
  id: string;
  tick: number;
  tone: 'good' | 'bad' | 'neutral';
  icon: IconName;
  text: string;
  focus?: { x: number; y: number };
  agent?: number;
}

/** Noticia legible para un hito (o null si no merece aviso). */
export function newsOf(e: ReadonlyEvent): News | null {
  const m = e.metrics;
  const a0 = e.actors[0];
  const a1 = e.actors[1];
  const base = { id: e.id, tick: e.tick, focus: e.location, agent: a0 };
  switch (e.kind) {
    case 'HUB_EMERGED':
      return { ...base, icon: 'star', tone: 'neutral', text: `${agentName(a0)} ya tiene ${m.followers ?? 5} seguidores.` };
    case 'HUB_COLLAPSED':
      return m.cause === 1
        ? { ...base, icon: 'skull', tone: 'bad', text: `Ha muerto ${agentName(a0)}, que llegó a tener ${m.peak ?? '?'} seguidores.` }
        : { ...base, icon: 'scatter', tone: 'neutral', text: `${agentName(a0)} se ha quedado sin seguidores.` };
    case 'MASS_DETACHMENT':
      return { ...base, icon: 'scatter', tone: 'bad', text: `¡Desbandada! ${m.lost ?? 'Muchos'} seguidores abandonan a ${agentName(a0)}.` };
    case 'HUB_SUCCESSION':
      return { ...base, icon: 'baton', tone: 'neutral', text: `${agentName(a0)} toma el relevo de ${agentName(a1)}${m.kin ? ', que era su progenitor' : ''}.` };
    case 'COLLECTIVE_DEFENSE':
      return { ...base, icon: 'shield', tone: m.repelled ? 'good' : 'bad', text: `${m.defenders ?? 3} vecinos salen a defender a ${agentName(a0)}${m.repelled ? ' y frenan el ataque.' : ', pero el ataque triunfa.'}` };
    case 'INTERGROUP_CONFLICT':
      return { ...base, icon: 'swords', tone: 'bad', text: `Dos grupos se enfrentan: ${m.takes ?? 'varios'} robos entre ellos.` };
    case 'FAMINE':
      return { ...base, icon: 'skull', tone: 'bad', text: `Hambruna: ${m.deaths ?? 'muchos'} habitantes mueren de hambre.` };
    case 'POPULATION_CRASH':
      return { ...base, icon: 'skull', tone: 'bad', text: `La población se desploma: de ${m.from} a ${m.to}.` };
    case 'CLUSTER_MERGE':
      return { ...base, icon: 'link', tone: 'good', text: `Varios grupos se funden en uno de ${m.size} habitantes.` };
    case 'CLUSTER_SPLIT':
      return { ...base, icon: 'scatter', tone: 'neutral', text: `Un grupo de ${m.size} habitantes se divide.` };
    case 'DEPTH_INCREASED':
      return { ...base, icon: 'pyramid', tone: 'neutral', text: `Surge una jerarquía de ${m.depth} niveles: hay seguidores de seguidores.` };
    case 'REDISTRIBUTION_PULSE':
      return { ...base, icon: 'gift', tone: 'good', text: `${agentName(a0)} reparte entre los suyos buena parte de lo que recibe.` };
    case 'SIGNAL_CONVERGENCE':
      return { ...base, icon: 'palette', tone: 'neutral', text: 'Una moda se extiende: casi todos lucen colores parecidos.' };
    case 'ECO_DEGRADATION':
      return { ...base, icon: 'tree', tone: 'bad', text: 'La tierra se agota en muchas zonas por sobreexplotación.' };
    case 'STAGNATION':
      return { ...base, icon: 'hourglass', tone: 'neutral', text: 'El mundo parece haberse estancado: nada cambia desde hace tiempo.' };
    case 'EXTINCTION':
      return { ...base, icon: 'skull', tone: 'bad', text: 'Ha muerto el último habitante. El mundo queda en silencio.' };
    default:
      return null;
  }
}

/** Datos amigables de cada tipo de mundo (presentación de los entornos del motor). */
export const WORLDS: Record<string, { tagline: string; mood: string }> = {
  templado: { tagline: 'Estaciones suaves y peleas costosas. El mundo de referencia.', mood: 'Equilibrado' },
  hostil: { tagline: 'Robar es fácil y rentable. ¿Se organizarán para defenderse?', mood: 'Peligroso' },
  escasez: { tagline: 'Tierra pobre e inviernos duros. Cada bocado cuenta.', mood: 'Duro' },
  abundancia: { tagline: 'Tierra fértil y clima amable. Sobra comida.', mood: 'Fácil' },
  volatil: { tagline: 'Sequías repentinas arrasan regiones enteras.', mood: 'Caótico' },
  excedente: { tagline: 'Se puede guardar mucha comida, y la riqueza da fuerza.', mood: 'Codicioso' },
  valles: { tagline: 'Islas fértiles rodeadas de desierto: no hay adónde huir.', mood: 'Encerrado' },
};

export function seasonOf(phase: number): { name: string; icon: 'spring' | 'summer' | 'autumn' | 'winter' } {
  if (phase < 0.25) return { name: 'Primavera', icon: 'spring' };
  if (phase < 0.5) return { name: 'Verano', icon: 'summer' };
  if (phase < 0.75) return { name: 'Otoño', icon: 'autumn' };
  return { name: 'Invierno', icon: 'winter' };
}

/** Fecha de juego: «Año 3, otoño». */
export function dateOf(tick: number, seasonPeriod: number): string {
  const y = tick / Math.max(1, seasonPeriod);
  return `Año ${Math.floor(y) + 1}, ${seasonOf(y - Math.floor(y)).name.toLowerCase()}`;
}
