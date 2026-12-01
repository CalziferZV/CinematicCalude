/**
 * Nombres de los habitantes, derivados de su id. Es pura presentación: el
 * motor no sabe nada de nombres. Vive aquí para que el Cronista y la interfaz
 * de juego llamen igual a cada agente.
 */
const START = ['Ka', 'To', 'Me', 'Ri', 'Sa', 'Lu', 'Na', 'Vo', 'Ze', 'Di', 'Ra', 'Mi', 'Ko', 'Te', 'Ya', 'Ul', 'An', 'Is', 'Or', 'El', 'Bo', 'Fe', 'Gu', 'Ha', 'Ju', 'Pi', 'Que', 'Su', 'Ti', 'Wa'];
const MIDDLE = ['la', 'ru', 'na', 'ko', 'ri', 'ma', 'to', 'sa', 'vi', 'do', 'ne', 'li', 'zu', 'ta', 'mo', 'ra', 'ke', 'ni', 'be', 'lo'];
const END = ['', '', 'n', 'r', 's', 'l', 'k', 'th', 'm', 'x'];

function hash(n: number): number {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Nombre estable y pronunciable a partir del id del agente. */
export function agentName(id: number): string {
  if (id < 0) return 'nadie';
  const h = hash(id + 7);
  const syllables = 1 + (h % 2);
  let name = START[h % START.length];
  for (let k = 0; k < syllables; k++) name += MIDDLE[(h >>> (5 + k * 5)) % MIDDLE.length];
  name += END[(h >>> 20) % END.length];
  return name;
}
