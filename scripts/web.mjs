/**
 * Prepara la versión web autocontenida para publicarla como página
 * (por ejemplo en claude.ai, que envuelve el contenido en su propio esqueleto).
 *
 *   npm run build:web    →  dist-web/index.html (contenido de la página)
 *                           dist-web/assets/index.js, dist-web/assets/sim.worker.js
 *                           dist-web/multiverso-referencia.json
 *
 * El HTML resultante es solo el contenido (título, metas, fuentes, estilos en
 * línea, raíz y script), con rutas relativas y sin esqueleto propio.
 */
import { readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-web';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const cssMatch = html.match(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/);
const css = cssMatch ? readFileSync(join(dir, cssMatch[1]), 'utf8') : '';
const scriptMatch = html.match(/<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/);
if (!scriptMatch) throw new Error('No encuentro el script principal en dist-web/index.html');
// Enlaces de Google Fonts (pueden ocupar varias líneas en el HTML de Vite)
const fonts = [...html.matchAll(/<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>/g)].map((m) => m[0].replace(/\s+/g, ' '));

const page = [
  '<title>POLIS-0</title>',
  '<meta name="description" content="Una civilización que empieza desde cero: tú solo miras, y un Cronista te cuenta lo que pasa.">',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  ...fonts,
  `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`,
  '<div id="root"></div>',
  `<script type="module" src="./${scriptMatch[1]}"></script>`,
  '',
].join('\n');
writeFileSync(join(dir, 'index.html'), page);
if (cssMatch && existsSync(join(dir, cssMatch[1]))) rmSync(join(dir, cssMatch[1]));

const files = readdirSync(join(dir, 'assets')).map((f) => `assets/${f}`);
if (existsSync(join(dir, 'multiverso-referencia.json'))) files.push('multiverso-referencia.json');
console.log(`Página web lista en ${dir}/index.html (${(page.length / 1024).toFixed(0)} KB)`);
console.log('Archivos de apoyo:\n  ' + files.join('\n  '));
