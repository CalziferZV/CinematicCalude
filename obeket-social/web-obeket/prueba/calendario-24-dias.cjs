// Prueba del calendario de adviento de obeket.com en local: juega los 24 días y casos límite.
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:8765';
const OUT = __dirname + '/shots';
const D = { // lo que debe haber detrás de cada ventana (según DAYS de main.js)
  1: ['premio', 'scratch', 'Rasca y gana'], 2: ['diseno', 'design', 'Llavero Reno'], 3: ['dorada', 'wa', 'Puerta dorada', 'bola de Navidad con nombre y llavero a juego'],
  4: ['premio', 'wa', 'Multicolor gratis'], 5: ['juego', 'ig', 'Vota el próximo diseño'], 6: ['diseno', 'design', 'Llavero Copo de nieve'],
  7: ['premio', 'wa', 'Etiqueta de regalo 3D'], 8: ['premio', 'wa', 'Pack familia'], 9: ['diseno', 'design', 'El diseño ganador'],
  10: ['juego', 'quiz', '¿Cuántas capas?', null, [1]], 11: ['premio', 'wa', 'Pase prioritario'], 12: ['dorada', 'wa', 'Puerta dorada', 'pack de 4 bolas con los nombres de mi familia'],
  13: ['comodin', 'comodin', 'Comodín'], 14: ['diseno', 'design', 'Llavero Gorro de Papá Noel'], 15: ['premio', 'wa', 'Tamaño XL'],
  16: ['juego', 'printer', 'Comparte tu llavero'], 17: ['diseno', 'design', 'Llavero Muñeco de nieve'], 18: ['dorada', 'wa', 'Puerta dorada', 'llavero XL multicolor y bola de Navidad con nombre'],
  19: ['premio', 'wa', '2×1 en llaveros'], 20: ['juego', 'quiz', 'Trivial de Obeket', null, [1, 0, 0]], 21: ['premio', 'wa', 'Envoltorio de regalo'],
  22: ['especial', 'wa', 'El Gordo de Obeket'], 23: ['diseno', 'design', 'Llavero Árbol de Navidad'], 24: ['final', 'final', 'Gran sorteo de Navidad'],
};
const STARS = (d) => ([5, 10, 13, 16, 20].includes(d) ? 2 : 1);
const pad = (n) => String(n).padStart(2, '0');
const issues = [];
const bad = (m) => { issues.push(m); console.log('  ✗ ' + m); };
const ok = (c, m) => { if (!c) bad(m); return c; };

async function newPage(ctx, errs) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`JS: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`consola: ${m.text()}`); });
  p.on('response', (r) => { if (r.url().startsWith(BASE) && r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
  return p;
}
const opened = (p) => p.evaluate(() => window.__opened.slice());
const lastMsg = async (p) => { const o = await opened(p); const u = o[o.length - 1] || ''; const m = /[?&]text=([^&]*)/.exec(u); return { url: u, text: m ? decodeURIComponent(m[1]) : '' }; };
const dlgOpen = (p) => p.waitForFunction(() => document.querySelector('#advDlg').open, null, { timeout: 8000 });
const dlgInfo = (p) => p.evaluate(() => {
  const q = (s) => document.querySelector(s)?.textContent.trim() || '';
  const all = (s) => [...document.querySelectorAll(s)].map((n) => n.textContent.trim());
  return { kicker: q('[data-dlg-kicker]'), title: q('[data-dlg-title]'), text: q('.adv-dlg__text'), stars: q('.adv-dlg__stars'), missed: q('.adv-dlg__missed'),
    notes: all('.adv-dlg__note'), code: q('.adv-dlg__code code'), buttons: all('#advDlg .adv-dlg__body button'), goals: all('.adv-dlg__goal-t') };
});
const closeDlg = async (p) => { await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('#advDlg').open, null, { timeout: 5000 }).catch(() => {}); };
const goDay = async (p, iso) => {
  await p.goto(`${BASE}/?fecha=${iso}#adviento`, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelectorAll('.aw').length === 24 && document.querySelector('[data-adv-status]').textContent.trim() !== '', null, { timeout: 15000 });
  await p.waitForTimeout(300);
};
const states = (p) => p.$$eval('.aw', (bs) => Object.fromEntries(bs.map((b) => [b.dataset.day, b.classList.contains('is-today') ? 'hoy' : b.classList.contains('is-missed') ? 'perdida' : b.classList.contains('is-open') ? 'abierta' : b.classList.contains('is-locked') ? 'cerrada' : '?'])));
const stars = (p) => p.$eval('[data-adv-stars]', (n) => +n.textContent);
const clickWin = async (p, d) => { const w = p.locator(`.aw[data-day="${d}"]`); await w.scrollIntoViewIfNeeded(); await w.click({ timeout: 5000, force: true }); };

(async () => {
  const b = await chromium.launch();
  const mk = () => b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const init = () => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; };
  const report = [];

  /* ===== A) Un cliente que entra los 24 días ===== */
  console.log('== A) Los 24 días seguidos ==');
  const ctxA = await mk(); await ctxA.addInitScript(init);
  let expStars = 0, id = '';
  for (let d = 1; d <= 24; d++) {
    const [t, act, title, prize, quizOk] = D[d];
    const errs = []; const p = await newPage(ctxA, errs);
    await goDay(p, `2026-12-${pad(d)}`);
    const st = await states(p);
    for (let x = 1; x <= 24; x++) { const e = x < d ? 'abierta' : x === d ? 'hoy' : 'cerrada'; ok(st[x] === e, `día ${d}: la ventana ${x} está «${st[x]}» y debería estar «${e}»`); }
    await clickWin(p, d); await dlgOpen(p);
    const info = await dlgInfo(p);
    expStars += STARS(d);
    const r = { d, t, title: info.title, kicker: info.kicker, acc: '', wa: '' };
    ok(info.title === title, `día ${d}: título «${info.title}» y debería ser «${title}»`);
    ok(info.kicker.startsWith(`Día ${d} ·`), `día ${d}: kicker «${info.kicker}»`);
    ok(info.stars.includes(`+${STARS(d)} `), `día ${d}: estrellas «${info.stars}» (esperado +${STARS(d)})`);
    ok((await stars(p)) === expStars, `día ${d}: contador ${await stars(p)} (esperado ${expStars})`);
    await p.locator('.adv-dlg__panel').screenshot({ path: `${OUT}/dia-${pad(d)}.png`, timeout: 5000 }).catch(() => p.screenshot({ path: `${OUT}/dia-${pad(d)}.png` }));
    if (act === 'wa' || act === 'scratch') {
      if (act === 'scratch') {
        const cv = p.locator('.adv-scratch canvas'); const bb = await cv.boundingBox();
        for (let y = bb.y + 8; y < bb.y + bb.height; y += 22) { await p.mouse.move(bb.x + 4, y); await p.mouse.down(); await p.mouse.move(bb.x + bb.width - 4, y, { steps: 8 }); await p.mouse.up(); }
        await p.waitForTimeout(300);
        const done = await p.$eval('.adv-scratch', (n) => n.classList.contains('is-done'));
        if (!done) await p.click('.adv-scratch__skip');
        const v = await p.$eval('.adv-scratch__val', (n) => parseInt(n.textContent, 10));
        r.acc = `rascado con el dedo: ${done ? 'sí' : 'no (botón)'} · ${v} %`;
        ok([5, 10, 15, 20].includes(v), `día 1: descuento raro ${v}`);
        const note = (await dlgInfo(p)).notes.join(' ');
        ok(/desde 15 €/.test(note) && /no del envío/.test(note), `día 1: falta la norma de 15 € / envío en «${note}»`);
      }
      await p.click('#advDlg .btn--wa-dark');
      const m = await lastMsg(p); r.wa = m.text;
      ok(m.url.startsWith('https://wa.me/34611531541'), `día ${d}: el botón no abre el WhatsApp de Obeket (${m.url})`);
      const code = (await dlgInfo(p)).code; if (!id) id = code.split('-').pop();
      ok(code && m.text.includes(code), `día ${d}: el mensaje no lleva el código ${code}`);
      if (act === 'wa' && t !== 'especial') ok(code === `OBK-${pad(d)}-${id}`, `día ${d}: código ${code} con formato raro`);
      if (prize) ok(m.text.includes(prize), `día ${d}: el mensaje no nombra el premio «${prize}»`);
      if (t === 'premio' && act === 'wa') ok(m.text.includes(title), `día ${d}: el mensaje no nombra «${title}»`);
      if (t === 'premio' || t === 'dorada') ok(info.notes.some((n) => /desde 15 €/.test(n)) || act === 'scratch', `día ${d}: falta la nota del pedido desde 15 €`);
      if (t === 'especial') ok(/El Gordo/.test(m.text), `día 22: mensaje del Gordo raro`);
      r.acc = r.acc || `WhatsApp ✓`;
    }
    if (act === 'ig') { await p.click('#advDlg .adv-dlg__body button'); const o = await opened(p); ok(/instagram\.com\/obeket\.co/.test(o[o.length - 1] || ''), `día 5: el botón no abre el Instagram`); r.acc = `abre ${o[o.length - 1]}`; }
    if (act === 'quiz') {
      for (let i = 0; i < quizOk.length; i++) {
        await p.locator('.adv-quiz__opts button').nth(quizOk[i]).click();
        const fb = await p.$eval('.adv-quiz__fb', (n) => n.textContent);
        ok(fb.startsWith('¡Correcto!'), `día ${d}: la respuesta buena de la pregunta ${i + 1} no cuenta como correcta`);
        await p.click('.adv-quiz__next');
      }
      const end = await p.$eval('.adv-quiz__end', (n) => n.textContent);
      ok(end.includes(`Has acertado ${quizOk.length} de ${quizOk.length}`), `día ${d}: final del juego «${end}»`); r.acc = end;
    }
    if (act === 'comodin') { r.acc = info.notes.join(' '); ok(/No te has perdido ninguna/.test(r.acc), `día 13: «${r.acc}»`); }
    if (act === 'final') {
      ok(info.code === `OBK-24-S${expStars}-${id}`, `día 24: código ${info.code} (esperado OBK-24-S${expStars}-${id})`);
      await p.click('#advDlg .btn--wa-dark'); const m = await lastMsg(p); r.wa = m.text;
      ok(m.text.includes(`Tengo ${expStars} estrellas`), `día 24: mensaje «${m.text}»`); r.acc = `sorteo con ${expStars} estrellas`;
    }
    // metas de estrellas que se desbloquean ese día
    const goals = info.goals;
    for (const g of [5, 10, 15, 20]) {
      const crossed = expStars - STARS(d) < g && g <= expStars;
      ok(crossed === goals.some((x) => new RegExp(`(^|[^0-9])${g} estrellas`).test(x)), `día ${d}: meta de ${g} estrellas ${crossed ? 'no sale' : 'sale sin tocar'}`);
      if (crossed && g < 20) {
        const box = p.locator('.adv-dlg__goal', { hasText: new RegExp(`(^|[^0-9])${g} estrellas`) });
        const txt = await box.textContent();
        ok(/desde 15 €/.test(txt) && /no se suman/.test(txt), `día ${d}: la meta de ${g} no avisa de 15 € / no se suman`);
        await box.locator('button').click(); const m = await lastMsg(p);
        ok(m.text.includes(`OBK-E${g}-${id}`), `día ${d}: el mensaje de la meta ${g} no lleva OBK-E${g}`);
        r.acc += ` · meta ${g} ⭐ ✓`;
      } else if (crossed) r.acc += ' · ya entra en el sorteo ✓';
    }
    if (act === 'design') {
      await p.click('#advDlg .adv-dlg__body button');
      await p.waitForFunction(() => !document.querySelector('#advDlg').open && location.hash === '#crea', null, { timeout: 8000 });
      await p.waitForTimeout(500);
      await p.fill('#kcText', 'MARTA');
      await p.locator('#cfgForm [type=submit]').click();
      const m = await lastMsg(p); r.wa = m.text;
      ok(m.text.includes(`(diseño exclusivo del calendario de adviento, día ${d})`), `día ${d}: el configurador no carga el diseño exclusivo del día`);
      ok(m.text.includes('«MARTA»'), `día ${d}: el pedido no lleva el nombre`);
      const model = (/• Modelo: ([^\n]*)/.exec(m.text) || [])[1];
      await p.locator('.cfg__stage').screenshot({ path: `${OUT}/crea-${pad(d)}.png`, timeout: 5000 }).catch(() => p.screenshot({ path: `${OUT}/crea-${pad(d)}.png` }));
      r.acc = `configurador: ${model}`;
    }
    if (act === 'printer') {
      await p.click('#advDlg .adv-dlg__body button');
      await p.waitForFunction(() => document.querySelector('#printer').open, null, { timeout: 8000 });
      await p.fill('#prName', 'LEO'); await p.press('#prName', 'Enter');
      const ok2 = await p.waitForFunction(() => /Compárt/i.test(document.querySelector('#printer').textContent) && [...document.querySelectorAll('#printer button')].some((x) => /Compárt/i.test(x.textContent) && x.offsetParent), null, { timeout: 30000 }).then(() => true).catch(() => false);
      ok(ok2, 'día 16: la impresora no llega al botón «Compártelo»');
      await p.locator('#printer .printer__panel').screenshot({ path: `${OUT}/impresora-16.png`, timeout: 5000 }).catch(() => p.screenshot({ path: `${OUT}/impresora-16.png` }));
      r.acc = ok2 ? 'imprime «LEO» y ofrece «Compártelo» ✓' : 'impresora sin terminar';
    }
    if (errs.length) bad(`día ${d}: errores ${errs.join(' | ')}`);
    report.push(r);
    console.log(`día ${pad(d)} ${r.kicker} · ${r.title} → ${r.acc}`);
    await p.close();
  }
  await ctxA.close();

  /* ===== B) Casos límite: antes de abrir, ventanas perdidas, comodín, sorteo sin estrellas, fin ===== */
  console.log('== B) Casos límite ==');
  const ctxB = await mk(); await ctxB.addInitScript(init);
  const errsB = []; const p = await newPage(ctxB, errsB);
  await goDay(p, '2026-11-30');
  let s = await states(p); const status = await p.$eval('[data-adv-status]', (n) => n.textContent.trim());
  ok(Object.values(s).every((x) => x === 'cerrada'), '30 nov: hay ventanas que no están cerradas');
  ok(status === 'Mañana se abre la primera ventana', `30 nov: estado «${status}»`);
  await clickWin(p, 1); await p.waitForTimeout(300);
  const toast1 = await p.$eval('[data-adv-toast]', (n) => n.textContent.trim());
  ok(/se abre el 1 de diciembre/.test(toast1), `30 nov: aviso «${toast1}»`);
  console.log(`30 nov · ${status} · al tocar la 1: «${toast1}»`);
  await goDay(p, '2026-12-03');
  s = await states(p);
  ok(s[1] === 'perdida' && s[2] === 'perdida' && s[3] === 'hoy' && s[4] === 'cerrada', `3 dic: estados ${s[1]}/${s[2]}/${s[3]}/${s[4]}`);
  await clickWin(p, 1); await dlgOpen(p); let i = await dlgInfo(p);
  ok(i.missed === 'Te lo perdiste' && !i.buttons.some((x) => /WhatsApp/.test(x)), '3 dic: la ventana 1 perdida deja reclamar o no avisa');
  await p.locator('.adv-dlg__panel').screenshot({ path: `${OUT}/perdida-01.png` });
  console.log(`3 dic · ventana 1 perdida: «${i.missed}» · ${i.notes.join(' ')}`);
  await closeDlg(p);
  await clickWin(p, 4); await p.waitForTimeout(300);
  console.log(`3 dic · al tocar la 4: «${await p.$eval('[data-adv-toast]', (n) => n.textContent.trim())}»`);
  await clickWin(p, 3); await dlgOpen(p); await closeDlg(p);
  await goDay(p, '2026-12-13');
  await clickWin(p, 13); await dlgOpen(p); i = await dlgInfo(p);
  ok(i.notes.some((n) => n === 'Has recuperado la estrella del día 1.'), `13 dic: comodín «${i.notes.join(' ')}»`);
  console.log(`13 dic · comodín: «${i.notes.join(' ')}» · estrellas ${await stars(p)}`);
  await closeDlg(p);
  await goDay(p, '2026-12-24');
  await clickWin(p, 24); await dlgOpen(p); i = await dlgInfo(p);
  const n24 = await stars(p);
  ok(i.notes.some((n) => n.includes(`Tienes ${n24} estrellas: te faltan ${20 - n24}`)) && !i.code, `24 dic con pocas estrellas: «${i.notes.join(' ')}»`);
  await p.locator('.adv-dlg__panel').screenshot({ path: `${OUT}/sorteo-sin-estrellas.png` });
  console.log(`24 dic · ${n24} estrellas: «${i.notes.join(' ')}»`);
  await closeDlg(p);
  await goDay(p, '2026-12-26');
  s = await states(p); const st26 = await p.$eval('[data-adv-status]', (n) => n.textContent.trim());
  ok(st26.startsWith('El calendario ha terminado'), `26 dic: estado «${st26}»`);
  ok(s[3] === 'abierta' && s[13] === 'abierta' && s[24] === 'abierta' && s[1] === 'perdida' && s[23] === 'perdida', '26 dic: estados finales raros');
  await clickWin(p, 3); await dlgOpen(p); i = await dlgInfo(p);
  ok(i.notes.some((n) => n.startsWith('Esta ventana era del 3 de diciembre.')) && !i.buttons.some((x) => /WhatsApp/.test(x)), `26 dic: ventana 3 «${i.notes.join(' ')}»`);
  console.log(`26 dic · ${st26} · ventana 3: «${i.notes.join(' ')}»`);
  await closeDlg(p);
  // panel de estrellas y normas
  const side = await p.evaluate(() => ({ goals: [...document.querySelectorAll('[data-adv-goals] li')].map((l) => l.textContent.trim()), note: document.querySelector('.adv-stars__note').textContent.trim(), rules: document.querySelectorAll('.adv-rules li').length }));
  console.log(`panel: ${side.goals.join(' | ')} · normas: ${side.rules} · «${side.note}»`);
  if (errsB.length) bad(`casos límite: errores ${errsB.join(' | ')}`);
  await b.close();
  require('fs').writeFileSync(__dirname + '/report.json', JSON.stringify({ report, issues }, null, 1));
  console.log(`\n${issues.length ? issues.length + ' PROBLEMAS' : 'TODO CORRECTO'}`);
})().catch((e) => { console.error('FALLO DEL TEST:', e); process.exit(1); });
