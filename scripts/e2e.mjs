/**
 * Prueba de extremo a extremo de la interfaz de juego (opcional, requiere Playwright).
 *
 *   npm run build && npm start          # en otra terminal
 *   node scripts/e2e.mjs [url]          # por defecto http://localhost:8787
 *
 * Recorre la partida como lo haría un jugador: menú → mundo → el tiempo
 * avanza → el Cronista responde (aunque sea sin IA) → ficha de un habitante →
 * logros → Laboratorio → volver al menú y a la partida. Repite lo básico en
 * tamaño móvil. Con E2E_SHOTS=<carpeta> guarda capturas.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Playwright puede estar instalado globalmente: require() usa también las rutas globales
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Este script necesita Playwright: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const url = process.argv[2] ?? 'http://localhost:8787/';
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exitCode = 1;
};
const ok = (msg) => console.log(`✓ ${msg}`);

const browser = await chromium.launch();
const errors = [];

async function snap(page, name) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
}

async function startWorld(page) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'POLIS-0' }).waitFor({ timeout: 15000 });
  await snap(page, `${page.viewportSize().width}-menu`);
  await page.getByRole('button', { name: /Comenzar/ }).click();
  await page.locator('#hud-year').waitFor({ timeout: 15000 });
}

const year = async (page) => Number((await page.locator('#hud-year').innerText()).match(/(\d+)/)?.[1] ?? NaN);

/** Clic en puntos de la zona central del mapa hasta que se abra una ficha. */
async function pickSomeone(page) {
  const box = await page.locator('canvas').boundingBox();
  for (let i = 0; i < 40; i++) {
    const fx = 0.32 + 0.3 * ((i * 0.618) % 1);
    const fy = 0.3 + 0.45 * ((i * 0.381) % 1);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(350);
    if (await page.locator('[data-panel="ficha"]').count()) return true;
  }
  return false;
}

try {
  // --- Escritorio ---
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await startWorld(page);
  ok('menú principal y comienzo de partida');

  await page.getByRole('button', { name: '16×' }).click();
  const y0 = await year(page);
  await page.waitForFunction((y) => Number(document.querySelector('#hud-year')?.textContent?.match(/(\d+)/)?.[1]) > y, y0, { timeout: 45000 }).catch(() => {});
  const y1 = await year(page);
  if (!(y1 > y0)) fail(`el tiempo no avanza (año ${y0} → ${y1})`);
  else ok(`el tiempo avanza (año ${y0} → ${y1}, ${await page.locator('#hud-population').innerText()} habitantes)`);

  // Cronista
  const dock = page.locator('[data-panel="cronista"]');
  await dock.getByRole('button', { name: '¿Qué está pasando ahora mismo?' }).click();
  await page
    .waitForFunction(() => {
      const t = document.querySelector('[data-panel="cronista"]')?.textContent ?? '';
      return t.includes('¿Qué está pasando ahora mismo?') && !t.includes('está pensando') && t.length > 400;
    }, null, { timeout: 60000 })
    .catch(() => {});
  if (!(await dock.innerText()).match(/año|habitantes|Población|población/i)) fail('el Cronista no respondió');
  else ok('el Cronista responde');

  // Ficha de un habitante
  if (!(await pickSomeone(page))) fail('no se pudo abrir la ficha de ningún habitante');
  else {
    const card = await page.locator('[data-panel="ficha"]').innerText();
    if (!/Energía/.test(card) || !/generación/.test(card)) fail('la ficha no muestra los datos del habitante');
    else ok(`ficha de habitante: ${card.split('\n')[0]}`);
    await snap(page, '1366-partida');
  }

  // Logros
  await page.getByRole('button', { name: /^Logros/ }).click();
  await page.getByRole('heading', { name: /Logros · \d+\/\d+/ }).waitFor({ timeout: 5000 });
  ok(`logros: ${await page.getByRole('heading', { name: /Logros/ }).innerText()}`);
  await page.keyboard.press('Escape');

  // Laboratorio
  await page.getByRole('button', { name: 'Laboratorio' }).click();
  await page.waitForTimeout(600);
  if (!(await page.locator('aside[aria-label="Laboratorio"] svg').count())) fail('el Laboratorio no muestra gráficas');
  else ok('Laboratorio con gráficas');
  await page.getByRole('tab', { name: 'Crónica completa' }).click();
  await page.getByRole('tab', { name: 'Habitante' }).click();
  await snap(page, '1366-laboratorio');
  await page.keyboard.press('Escape');

  // Pausa con la barra espaciadora
  await page.locator('canvas').hover();
  await page.keyboard.press('Space');
  await page.getByText('EN PAUSA').waitFor({ timeout: 5000 }).catch(() => {});
  if (!(await page.getByText('EN PAUSA').count())) fail('la barra espaciadora no pausa');
  else ok('pausa con la barra espaciadora');
  await page.keyboard.press('Space');

  // Menú y vuelta a la partida
  await page.getByRole('button', { name: 'POLIS-0' }).click();
  await page.getByRole('button', { name: 'Volver al mundo actual' }).click();
  await page.locator('#hud-year').waitFor({ timeout: 5000 });
  ok('menú y vuelta a la partida');
  await page.close();

  // --- Móvil ---
  const mobile = await browser.newPage({ viewport: { width: 400, height: 820 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  mobile.on('pageerror', (e) => errors.push(e.message));
  mobile.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await startWorld(mobile);
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 1) fail(`en móvil la página se desborda en horizontal (${overflow}px)`);
  await mobile.locator('#cronista-open').tap();
  await mobile.locator('[data-panel="cronista"]').waitFor({ timeout: 5000 });
  ok('móvil: partida y Cronista desplegable');
  await snap(mobile, '400-cronista');
  await mobile.getByRole('button', { name: 'Plegar el Cronista' }).tap();
  await snap(mobile, '400-partida');
  await mobile.close();

  if (errors.length) fail(`errores de página:\n  ${errors.join('\n  ')}`);
  else ok('sin errores de página');
} finally {
  await browser.close();
}
