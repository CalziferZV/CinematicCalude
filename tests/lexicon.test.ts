import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Prohibición de conceptos políticos en el motor: nada de reyes, leyes,
 * impuestos, votos, policía, líderes o gobiernos. Todo lo que se parezca a
 * eso tiene que emerger de primitivas físicas, económicas y cognitivas.
 */
const BANNED = [
  'king', 'queen', 'rey', 'reina', 'monarch', 'monarqu', 'democra', 'tyran', 'tiran', 'despot',
  'law', 'ley', 'leyes', 'legal', 'tax', 'impuesto', 'tribut', 'vote', 'voto', 'votar', 'elect',
  'police', 'policía', 'policia', 'leader', 'líder', 'lider', 'govern', 'gobiern',
  'nation', 'nación', 'nacion', 'tribe', 'tribu', 'clan', 'citizen', 'ciudadan',
  'ruler', 'soberan', 'sovereign', 'chief', 'jefe', 'jefatura', 'slave', 'esclav', 'army',
  'ejército', 'ejercito', 'war', 'guerra', 'crime', 'crimen', 'punish', 'castig', 'justice',
  'justicia', 'derecho', 'propiedad', 'elite', 'élite', 'noble', 'priest', 'sacerdot', 'god',
  'dios', 'religi', 'contract', 'contrato', 'kingdom', 'reino', 'imperio', 'empire', 'parliament',
  'senado', 'senate', 'república', 'republic', 'feudal', 'vasall', 'vassal', 'súbdito', 'subdito',
];
// Nota: «state/estado» y «class» no se prohíben: en programación son términos
// técnicos (estado de una red, palabra clave de TypeScript), no políticos.

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe('léxico del motor', () => {
  it('src/engine no contiene vocabulario político', () => {
    const violations: string[] = [];
    for (const file of files(join(__dirname, '..', 'src', 'engine'))) {
      const text = readFileSync(file, 'utf8');
      // Se separan palabras en camelCase y snake_case para cazar también identificadores
      const words = text
        .replace(/([a-záéíóúñ])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-záéíóúñü]+/)
        .filter(Boolean);
      for (const w of words) {
        for (const b of BANNED) {
          const hit = b.length <= 4 ? w === b || w === b + 's' : w.startsWith(b);
          if (hit) violations.push(`${file.split('src/engine/')[1]}: «${w}» (${b})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
