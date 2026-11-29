// Reel de presentación del calendario de adviento (1080 × 1920, 15 s): el calendario se imprime,
// las casillas se iluminan una a una, la 1 se entreabre con luz dentro y se anuncia la fecha.
// Con ?modo=post genera la imagen fija (1080 × 1350) del calendario para fijar en el perfil, y con
// ?modo=historia la historia «Mañana abrimos» (1080 × 1920) de la víspera, con la ventana 1 entreabierta.
import { THREE, createStage, loadFont, nozzle, placeNozzle, setPrint, particles, starGlow, orbitCam } from './print3d.js';
import { adventCalendar } from './adviento.js';
import { createTimeline, clamp, EASE } from './timeline.js';
import { CONFIG } from './config.js';

export const DURATION = 15;
let POST = false, HIST = false;
export const SIZE = (q) => { POST = q.get('modo') === 'post'; HIST = q.get('modo') === 'historia'; return POST ? [1080, 1350] : [1080, 1920]; };

const { tw, show, apply } = createTimeline();
const lerp = (a, b, k) => a + (b - a) * k;
const A = CONFIG.adviento;
let S, CAL, NZ, SNOW, GLOW1, DOORS;

export async function init(q, w, h) {
  document.getElementById('bgs').innerHTML = `
    <div class="bg bg-pine"></div>
    <div id="halo" class="abs glow goldg" style="left:${w / 2 - 520}px;top:${h * 0.55 - 520}px;width:1040px;height:1040px"></div>`;
  document.getElementById('fg').innerHTML = HIST ? `
    <div class="abs center kicker gold-k" style="top:270px">${A.titulo} · ${CONFIG.marca}</div>
    <div class="abs center h-xl white" style="top:325px">Mañana</div>
    <div class="abs center h-xl" style="top:455px"><span class="gold">abrimos</span></div>
    <div class="abs row" style="top:1400px;color:#f2c14e"><span class="pill" style="font-size:30px;padding:14px 28px"><i></i>Ventana 1 · ${A.inicio} · ${CONFIG.web}</span></div>
    <div class="abs" style="left:150px;right:150px;top:1500px;height:200px;border:4px dashed rgba(242,193,78,.55);border-radius:40px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:33px;font-weight:600;color:rgba(242,193,78,.9);padding:0 30px;line-height:1.35">Pon aquí el sticker de cuenta atrás<br>(1 de diciembre, 0:00)</div>` : POST ? `
    <div class="abs center kicker gold-k" style="top:70px">${CONFIG.marca} presenta</div>
    <div class="abs center h-l white" style="top:120px">${A.titulo}</div>
    <div class="abs row" style="top:1205px;color:#f2c14e"><span class="pill"><i></i>Del 1 al 24 de diciembre · ${CONFIG.web}</span></div>` : `
    <div id="a1" class="abs center h-l white" style="top:300px">Se acerca diciembre…</div>
    <div id="a2" class="abs center h-l" style="top:410px"><span class="gold">y algo se está imprimiendo</span></div>
    <div id="b0" class="abs center kicker gold-k" style="top:255px">${CONFIG.marca} presenta</div>
    <div id="b1" class="abs center h-xl white" style="top:310px">${A.titulo.split(' ').slice(0, 1).join(' ')}</div>
    <div id="b2" class="abs center h-xl" style="top:440px"><span class="gold">${A.titulo.split(' ').slice(1).join(' ')}</span></div>
    <div id="c1" class="abs center h-l white" style="top:240px">24 ventanas.</div>
    <div id="c2" class="abs center h-l" style="top:350px;font-size:74px"><span class="gold">Premios, juegos y sorteos.</span></div>
    <div id="d1" class="abs row" style="top:1440px;color:#f2c14e"><span class="pill" style="font-size:30px;padding:14px 28px"><i></i>Se abre el ${A.inicio} · ${CONFIG.web}</span></div>
    <div id="d2" class="abs center sub white" style="top:1545px;font-size:38px">Activa las notificaciones <span class="emoji">🔔</span> · ${CONFIG.usuario}</div>`;

  S = createStage(document.getElementById('gl'), w, h, 32);
  S.scene.environmentIntensity = 0.6;
  const font = await loadFont();
  CAL = adventCalendar(font); S.scene.add(CAL);
  DOORS = CAL.userData.doors;
  NZ = nozzle(); S.scene.add(NZ);
  SNOW = particles(500, { spread: [12, 14, 6], size: 0.06 }); SNOW.position.set(0, 4, -2.5); S.scene.add(SNOW);
  GLOW1 = starGlow(0xffd27a, 2.4); S.scene.add(GLOW1);
  const p1 = DOORS[1].pos; GLOW1.position.set(p1.x, p1.y, 0.15);
  if (POST || HIST) return;
  show('a1', 0.3, 4.6, { y: 26 }); show('a2', 1.6, 4.65, { y: 26 });
  show('b0', 5.0, 9.3, { y: 14 }); show('b1', 5.2, 9.35, { y: 30 }); show('b2', 5.6, 9.4, { y: 30 });
  show('c1', 9.6, null, { y: 26 }); show('c2', 10.0, null, { y: 26 });
  show('d1', 10.6, null, { y: 30, s: 0.9 }); show('d2', 11.0, null, { y: 16 });
}

export function renderAt(t) {
  apply(t);
  SNOW.userData.update(t, 0.35);
  const cam = S.camera;
  const H = CAL.userData.H;
  if (POST) {
    setPrint(CAL, 1); NZ.visible = false; NZ.userData.trail.visible = false; GLOW1.userData.set(0);
    DOORS.forEach((d, n) => d && d.mats[0].emissive.setHex(0x000000));
    orbitCam(cam, [0, H * 0.5, 0], 21, 0.04, 0, -0.02);
    S.render(); return;
  }
  if (HIST) {
    setPrint(CAL, 1); NZ.visible = false; NZ.userData.trail.visible = false;
    DOORS.forEach((d, n) => d && d.mats[0].emissive.setHex(0x000000));
    DOORS[1].mats[0].emissive.setHex(0xffb35c); DOORS[1].mats[0].emissiveIntensity = 0.45;
    CAL.userData.open(1, 0.36); GLOW1.userData.set(0.95, 0.4);
    orbitCam(cam, [0, H * 0.5 + 0.36, 0], 34.6, 0.03, 0, 0.0);
    S.render(); return;
  }
  // 1) el calendario se imprime de abajo arriba (0.4 – 5.0)
  const p = clamp((t - 0.4) / 4.6);
  const { cut, box } = setPrint(CAL, p >= 1 ? 1 : Math.max(0.003, p), 1);
  placeNozzle(NZ, cut, box, t * 1.3, { speed: 3.2, size: 0.85, show: p > 0 && p < 1 ? 1 : 0, piece: CAL });
  // 2) ola de luz por las casillas, en orden 1 → 24 (5.4 – 8.4)
  DOORS.forEach((d, n) => {
    if (!d) return;
    const k = clamp(1 - Math.abs(t - (5.4 + n * 0.12)) / 0.35);
    d.mats[0].emissive.setHex(0xffb35c); d.mats[0].emissiveIntensity = 0.55 * k * k;
  });
  // 3) la casilla 1 se entreabre con luz dentro (8.6 – 15)
  const o = t < 8.6 ? 0 : t < 9.4 ? EASE.out((t - 8.6) / 0.8) * 0.36 : 0.36 + Math.sin((t - 9.4) * 2.2) * 0.04;
  CAL.userData.open(1, o);
  GLOW1.userData.set(clamp((t - 8.7) / 0.8) * (0.8 + 0.2 * Math.sin(t * 3)), t * 0.2);
  // cámara: tres cuartos siguiendo la impresión → de frente, con el calendario entero bajo el título
  const k1 = EASE.io(clamp((t - 4.0) / 2.0)), k2 = EASE.io(clamp((t - 9.2) / 1.6));
  const cy0 = Math.max(1.6, Math.min(cut, H) * 0.8);
  orbitCam(cam, [0, lerp(cy0, H * 0.5, k1), 0], lerp(13.5, lerp(27, 25.5, k2), k1), lerp(0.22, 0.03, k1), lerp(0.55, 0, k1), lerp(0.1, lerp(0.16, 0.0, k2), k1));
  S.render();
}
