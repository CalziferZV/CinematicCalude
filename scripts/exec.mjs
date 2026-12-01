/**
 * Ejecuta un script TypeScript empaquetándolo antes con esbuild.
 * Empaquetado, el motor corre igual de rápido que en el navegador
 * (sin los getters de módulo que introduce la transpilación al vuelo).
 * Uso: node scripts/exec.mjs scripts/run.ts --seed 3
 */
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = process.argv[2];
if (!entry) {
  console.error('uso: node scripts/exec.mjs <script.ts> [args]');
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 'polis0-'));
const outfile = join(dir, basename(entry).replace(/\.ts$/, '.mjs'));
await build({
  entryPoints: [resolve(entry)],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile,
  packages: 'external',
  sourcemap: 'inline',
  logLevel: 'warning',
});
await import(pathToFileURL(outfile).href);
