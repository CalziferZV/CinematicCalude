import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Fronteras de dependencias (el aislamiento no puede depender de la buena voluntad):
 *  - engine/     no importa nada fuera de engine/ (ni UI, ni red, ni telemetría)
 *  - telemetry/  solo importa engine/ y telemetry/
 *  - observer/   solo importa telemetry/types y observer/ (nunca engine, runtime ni ui)
 *  - server/     solo importa observer/types, observer/prompts, observer/offline y server/
 */
const ROOT = resolve(__dirname, '..');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const out: string[] = [];
  const re = /(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function check(layer: string, allowed: (target: string) => boolean, allowPackages: (pkg: string) => boolean = () => false): string[] {
  const bad: string[] = [];
  for (const file of files(join(ROOT, layer))) {
    for (const spec of importsOf(file)) {
      if (spec.startsWith('.')) {
        const target = relative(ROOT, resolve(dirname(file), spec)).replace(/\\/g, '/');
        if (!allowed(target)) bad.push(`${relative(ROOT, file)} → ${target}`);
      } else if (!allowPackages(spec)) {
        bad.push(`${relative(ROOT, file)} → paquete «${spec}»`);
      }
    }
  }
  return bad;
}

describe('arquitectura y aislamiento', () => {
  it('engine/ es autocontenido y sin dependencias externas', () => {
    expect(check('src/engine', (t) => t.startsWith('src/engine/'))).toEqual([]);
  });

  it('engine/ no usa azar, relojes ni APIs del navegador o de red', () => {
    const bad: string[] = [];
    for (const file of files(join(ROOT, 'src/engine'))) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      for (const forbidden of ['Math.random', 'Date.now', 'new Date', 'performance.now', 'fetch(', 'window.', 'document.', 'localStorage', 'setTimeout', 'setInterval', 'Math.exp(', 'Math.log(', 'Math.sin(', 'Math.cos(', 'Math.pow(']) {
        if (code.includes(forbidden)) bad.push(`${relative(ROOT, file)}: ${forbidden}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('telemetry/ solo depende del motor', () => {
    expect(check('src/telemetry', (t) => t.startsWith('src/telemetry/') || t === 'src/engine' || t.startsWith('src/engine/'))).toEqual([]);
  });

  it('observer/ solo ve los tipos de la telemetría', () => {
    expect(check('src/observer', (t) => t.startsWith('src/observer/') || t === 'src/telemetry/types')).toEqual([]);
  });

  it('server/ solo comparte tipos y el prompt del observador', () => {
    expect(
      check(
        'server',
        (t) => t.startsWith('server/') || t === 'src/observer/types' || t === 'src/observer/prompts/system' || t === 'src/observer/offline',
        (pkg) => pkg.startsWith('node:'),
      ),
    ).toEqual([]);
  });
});
