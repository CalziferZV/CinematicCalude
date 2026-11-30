const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const run = async (b, label, url, viaCalendar) => {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.open = () => null; });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'load' });
  if (viaCalendar) {
    await p.waitForFunction(() => document.querySelectorAll('.aw').length === 24); await p.waitForTimeout(400);
    const w = p.locator('.aw[data-day="16"]'); await w.scrollIntoViewIfNeeded(); await w.click({ force: true });
    await p.waitForFunction(() => document.querySelector('#advDlg').open, null, { timeout: 8000 });
    await p.click('#advDlg .adv-dlg__body button');
  }
  await p.waitForFunction(() => document.querySelector('#printer')?.open, null, { timeout: 20000 });
  await p.waitForTimeout(800);
  await p.locator('#prName').pressSequentially('LEO', { delay: 90 });
  await p.waitForTimeout(600);
  const state = await p.evaluate(() => ({ kc: document.querySelector('#kcText').value, svgText: [...document.querySelectorAll('.cfg__stage svg text')].map((t) => t.textContent).join('|') }));
  await p.locator('#printer [data-step="ask"] [type=submit]').click();
  await p.waitForFunction(() => [...document.querySelectorAll('#printer button')].some((x) => /Compárt/i.test(x.textContent) && x.offsetParent), null, { timeout: 45000 });
  await p.waitForTimeout(500);
  const printed = await p.evaluate(() => [...document.querySelectorAll('#printer svg text')].map((t) => t.textContent.trim()).filter(Boolean).join('|'));
  console.log(`${label}: configurador «${state.kc}» (svg: ${state.svgText}) → llavero impreso: ${printed}`);
  await ctx.close();
};
(async () => {
  const b = await chromium.launch();
  await run(b, 'local · #imprime', 'http://127.0.0.1:8765/#imprime', false);
  await run(b, 'local · día 16 del calendario', 'http://127.0.0.1:8765/?fecha=2026-12-16#adviento', true);
  await b.close();
})();
