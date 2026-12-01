import type { AgentInspection } from '../../engine';
import { agentName } from '../../observer/names';

export { agentName };

/**
 * Nombres y carácter de los habitantes, solo para la interfaz de juego.
 * El motor no sabe nada de esto: los nombres salen del id y el carácter se
 * deduce de las propensiones que cada agente ha aprendido.
 */

export interface Character {
  title: string; // «Un alma generosa»
  traits: string[];
}

/** Carácter deducido de lo que el agente tiende a hacer (propensiones aprendidas). */
export function characterOf(a: AgentInspection): Character {
  const p = new Map(a.propensities.map((x) => [x.slot, x.p]));
  const social: [string, number][] = [
    ['TAKE', p.get('TAKE') ?? 0],
    ['TRANSFER', p.get('TRANSFER') ?? 0],
    ['ATTACH', p.get('ATTACH') ?? 0],
    ['EMIT', p.get('EMIT') ?? 0],
    ['NONE', p.get('NONE') ?? 0],
  ];
  social.sort((x, y) => y[1] - x[1]);
  const physical = (p.get('GATHER') ?? 0) >= (p.get('MOVE_RICHEST') ?? 0) + (p.get('MOVE_EXPLORE') ?? 0) ? 'GATHER' : 'MOVE';
  const top = social[0][0];
  const titles: Record<string, string> = {
    TAKE: 'Un alma saqueadora',
    TRANSFER: 'Un alma generosa',
    ATTACH: 'Un alma leal',
    EMIT: 'Un alma imitadora',
    NONE: physical === 'GATHER' ? 'Un alma trabajadora' : 'Un alma errante',
  };
  let title = titles[top];
  if (a.followers.length >= 5) title = 'Un alma con seguidores';
  const traits: string[] = [];
  if (physical === 'GATHER') traits.push('Recolecta casi siempre');
  else traits.push('Va de un sitio a otro buscando comida');
  if ((p.get('TAKE') ?? 0) > 0.06) traits.push('A veces roba a otros');
  if ((p.get('TRANSFER') ?? 0) > 0.06) traits.push('Comparte con quien lo necesita');
  if ((p.get('ATTACH') ?? 0) > 0.3) traits.push('Le gusta seguir a alguien');
  if ((p.get('EMIT') ?? 0) > 0.3) traits.push('Copia los colores de sus vecinos');
  if (a.helpReflex > 0.6) traits.push('Sale en defensa de sus amigos');
  if (a.helpReflex < 0.35) traits.push('No suele meterse en peleas ajenas');
  if (a.injury > 0.3) traits.push('Está malherido');
  return { title, traits: traits.slice(0, 4) };
}

export interface Relation {
  id: number;
  name: string;
  kind: 'familia' | 'amistad' | 'rencor' | 'recelo' | 'miedo' | 'conocido';
  label: string;
  strength: number;
  alive: boolean;
}

/** Relaciones legibles a partir de la memoria social del agente. */
export function relationsOf(a: AgentInspection): Relation[] {
  const out: Relation[] = [];
  for (const m of a.memory) {
    const isParent = m.other === a.parentId;
    let kind: Relation['kind'] = 'conocido';
    let label = 'Conocido';
    let strength = Math.abs(m.trust);
    if (m.fear > 0.25 && m.fear > m.trust) {
      kind = 'miedo';
      label = 'Le teme';
      strength = m.fear;
    } else if (m.trust <= -0.45) {
      kind = 'rencor';
      label = 'Le guarda rencor';
    } else if (m.trust < -0.15) {
      kind = 'recelo';
      label = 'Desconfía';
    } else if (isParent) {
      kind = 'familia';
      label = 'Su progenitor';
    } else if (m.trust > 0.25) {
      kind = 'amistad';
      label = m.trust > 0.6 ? 'Gran amistad' : 'Amistad';
    }
    out.push({ id: m.other, name: agentName(m.other), kind, label, strength, alive: m.alive });
  }
  const order = { familia: 0, amistad: 1, miedo: 2, rencor: 3, recelo: 4, conocido: 5 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || y.strength - x.strength).slice(0, 6);
}

/**
 * Lo que el jugador ve en la ficha, en texto, para preguntar al Cronista.
 * Es lo mismo que muestra la pantalla: no da al Cronista ningún acceso nuevo
 * al mundo, solo le cuenta lo que el jugador está mirando.
 */
export function describeForCronista(a: AgentInspection, seasonPeriod: number): string {
  const name = agentName(a.id);
  const ch = characterOf(a);
  const rels = relationsOf(a);
  const food = a.matter[0] + a.matter[1];
  const parts = [
    `${name} (#${a.id}): ${(a.age / seasonPeriod).toFixed(1)} años, generación ${a.generation}${a.parentId >= 0 ? `, descendiente de ${agentName(a.parentId)} (#${a.parentId})` : ', de los primeros habitantes'}.`,
    `Carácter: ${ch.title.toLowerCase()} (${ch.traits.join('; ').toLowerCase()}).`,
    `Energía ${Math.round(a.energy)}%, comida guardada ${food.toFixed(0)}, heridas ${Math.round(a.injury * 100)}%.`,
    a.bondTarget >= 0 ? `Sigue a ${agentName(a.bondTarget)} (#${a.bondTarget}).` : 'No sigue a nadie.',
    a.followers.length > 0 ? `Le siguen ${a.followers.length}: ${a.followers.slice(0, 6).map((f) => `${agentName(f)} (#${f})`).join(', ')}.` : 'Nadie le sigue.',
    `Ha regalado ${a.stats.given.toFixed(0)}, ha recibido ${(a.stats.received + a.stats.bondReceived).toFixed(0)}, le han robado ${a.stats.takenLoss.toFixed(0)}, ha robado ${a.stats.takenGain.toFixed(0)}; peleas ganadas ${a.stats.attacksWon} de ${a.stats.attacks}; ha defendido a otros ${a.stats.helped} veces.`,
  ];
  if (rels.length > 0) parts.push(`Relaciones: ${rels.map((r) => `${r.name} (#${r.id}): ${r.label.toLowerCase()}${r.alive ? '' : ', ya fallecido'}`).join('; ')}.`);
  return parts.join(' ');
}
