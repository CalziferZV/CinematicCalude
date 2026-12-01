/**
 * Prueba de extremo a extremo de la interfaz (opcional, requiere Playwright).
 *
 *   npm run build && npm start          # en otra terminal
 *   node scripts/e2e.mjs [url]          # por defecto http://localhost:8787
 *
 * Comprueba que la simulación avanza, que el Cronista responde (aunque sea en
 * modo sin IA), que el inspector abre un agente y que no hay errores de página.
 */
import { createRequire } from 'node:module';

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
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exitCode = 1;
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const pop = async () => Number((await page.locator('header').innerText()).match(/POBLACIÓN\s*\n?\s*(\d+)/i)?.[1] ?? NaN);
  const year = async () => Number((await page.locator('header').innerText()).match(/año\s+([\d.]+)/)?.[1] ?? NaN);

  await page.getByRole('button', { name: '8×' }).click();
  const y0 = await year();
  await page.waitForTimeout(5000);
  const y1 = await year();
  if (!(y1 > y0)) fail(`el tiempo no avanza (${y0} → ${y1})`);
  else console.log(`✓ la simulación avanza (año ${y0} → ${y1}, población ${await pop()})`);

  // Cronista
  await page.getByRole('button', { name: '¿Qué está pasando ahora mismo en este universo?' }).click();
  await page.waitForFunction(() => document.querySelector('aside')?.innerText.includes('Población'), null, { timeout: 30000 }).catch(() => {});
  const chat = await page.locator('aside').innerText();
  if (!/Población|población/.test(chat)) fail('el Cronista no respondió');
  else console.log('✓ el Cronista responde');

  // Inspector: clic en puntos del lienzo hasta seleccionar un agente
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  let picked = false;
  for (let i = 0; i < 25 && !picked; i++) {
    const fx = 0.2 + 0.6 * ((i * 0.618) % 1);
    const fy = 0.25 + 0.5 * ((i * 0.381) % 1);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(400);
    picked = (await page.locator('aside').innerText()).includes('Agente #');
  }
  if (!picked) fail('no se pudo inspeccionar ningún agente');
  else console.log('✓ el inspector abre un agente');

  // Métricas
  await page.getByRole('tab', { name: 'Métricas' }).click();
  await page.waitForTimeout(500);
  if (!(await page.locator('aside svg').count())) fail('no hay gráficos de métricas');
  else console.log('✓ métricas con gráficos');

  if (errors.length) fail(`errores de página:\n  ${errors.join('\n  ')}`);
  else console.log('✓ sin errores de página');
} finally {
  await browser.close();
}
