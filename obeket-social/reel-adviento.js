// Reel diario del calendario de adviento (1080 × 1920, 10 s): ?dia=N. Se ve el calendario con las
// casillas anteriores ya abiertas, se abre la del día con luz, y la pieza del día se imprime delante.
import { THREE, createStage, loadFont, nozzle, placeNozzle, setPrint, particles, starGlow, orbitCam, bed } from './print3d.js';
import { adventCalendar, makePiece } from './adviento.js';
import { createTimeline, clamp, EASE } from './timeline.js';
import { CONFIG } from './config.js';

export const DURATION = 10;
export const SIZE = () => [1080, 1920];

const { tw, show, bg, apply } = createTimeline();
const lerp = (a, b, k) => a + (b - a) * k;
const A = CONFIG.adviento;
let S, CAL, NZ, SNOW, GLOW, PIECE, PED, DIM, DIA, SC;

export async function init(q) {
  DIA = Math.max(1, Math.min(24, +(q.get('dia') || 1)));
  const [key, nombre] = A.dias[DIA - 1];
  const next = DIA < 24 ? `Mañana, la casilla ${DIA + 1} <span class="emoji">🎁</span>` : `¡Feliz Navidad! <span class="emoji">🎄</span>`;
  document.getElementById('bgs').innerHTML = `
    <div class="bg bg-pine"></div>
    <div id="halo" class="abs glow goldg" style="left:20px;top:820px;width:1040px;height:1040px"></div>`;
  document.getElementById('fg').innerHTML = `
    <div id="flash" class="abs" style="inset:0;background:#fff8e6"></div>
    <div id="a0" class="abs center kicker gold-k" style="top:255px">${A.titulo} · ${CONFIG.marca}</div>
    <div id="a1" class="abs center h-xxl white" style="top:310px">Día <span class="gold">${DIA}</span></div>
    <div id="b0" class="abs center kicker gold-k" style="top:255px">Casilla ${DIA}</div>
    <div id="b1" class="abs center h-l white" style="top:310px;padding:0 60px">${nombre}</div>
    <div id="b2" class="abs center sub white" style="top:${nombre.length > 20 ? 520 : 425}px">impreso en 3D, capa a capa</div>
    <div id="c1" class="abs center h-l white" style="top:310px">${next}</div>
    <div id="c2" class="abs row" style="top:1440px"><span class="btn goldb">${A.cta}</span></div>
    <div id="c3" class="abs center sub white" style="top:1590px;font-size:34px">${A.titulo} · ${CONFIG.usuario}</div>`;

  S = createStage(document.getElementById('gl'), 1080, 1920, 32);
  S.scene.environmentIntensity = 0.65;
  const font = await loadFont();
  CAL = adventCalendar(font); S.scene.add(CAL); setPrint(CAL, 1);
  for (let n = 1; n < DIA; n++) CAL.userData.open(n, 1);
  NZ = nozzle(); S.scene.add(NZ);
  SNOW = particles(450, { spread: [12, 14, 6], size: 0.06, seed: 11 + DIA }); SNOW.position.set(0, 4, -2.5); S.scene.add(SNOW);
  GLOW = starGlow(0xffd27a, 1.5); S.scene.add(GLOW);
  const d = CAL.userData.doors[DIA].pos; GLOW.position.set(d.x, d.y, 0.2);
  // escenario de la pieza: delante del calendario, sobre una pequeña cama
  DIM = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x04140e, transparent: true, opacity: 0, depthWrite: false }));
  DIM.position.set(0, 3, 2.0); S.scene.add(DIM);
  PED = bed(2.2, 2.2, CONFIG.marca); PED.position.set(0, -0.027, 4.2); S.scene.add(PED);
  PIECE = makePiece(key);
  const box = new THREE.Box3().setFromObject(PIECE), sz = box.getSize(new THREE.Vector3());
  SC = Math.min(1.28 / sz.y, 1.5 / Math.max(sz.x, sz.z));
  PIECE.scale.setScalar(SC); PIECE.position.set(-(box.min.x + box.max.x) / 2 * SC, -box.min.y * SC, 4.2 - (box.min.z + box.max.z) / 2 * SC);
  S.scene.add(PIECE);

  tw('flash', 0, 0.01, { o: 0 }, { o: 0 }); tw('flash', 2.75, 0.08, { o: 0 }, { o: 0.85 }); tw('flash', 2.83, 0.4, { o: 0.85 }, { o: 0 }, 'out');
  show('a0', 0.15, 1.9, { y: 14 }); show('a1', 0.3, 1.95, { y: 30, s: 1.08 });
  show('b0', 3.0, 7.4, { y: 14 }); show('b1', 3.15, 7.45, { y: 26 }); show('b2', 3.5, 7.5, { y: 16 });
  show('c1', 7.65, null, { y: 26 }); show('c2', 8.0, null, { y: 30, s: 0.9 }); show('c3', 8.3, null, { y: 16 });
}

export function renderAt(t) {
  apply(t);
  SNOW.userData.update(t, 0.35);
  const cam = S.camera, H = CAL.userData.H, d = CAL.userData.doors[DIA].pos;
  const stage = t >= 2.8;                                   // a partir del destello: la pieza
  // casilla del día: brilla, se abre con luz
  const door = CAL.userData.doors[DIA];
  const pulse = t < 1.6 ? 0.35 + 0.25 * Math.sin(t * 7) : 0;
  door.mats[0].emissive.setHex(0xffb35c); door.mats[0].emissiveIntensity = pulse;
  CAL.userData.open(DIA, EASE.out(clamp((t - 1.7) / 0.9)));
  GLOW.userData.set(clamp((t - 1.8) / 0.5) * (stage ? 0 : 1), t * 0.25);
  DIM.material.opacity = stage ? 0.84 : 0;
  PED.visible = PIECE.visible = stage; NZ.visible = false; NZ.userData.trail.visible = false;
  if (!stage) {
    const k = EASE.io(clamp((t - 0.9) / 1.8));
    orbitCam(cam, [lerp(0, d.x, k), lerp(H * 0.5, d.y, k), 0], lerp(25, 6.8, k), 0.04, 0, lerp(0.14, 0.0, k));
  } else {
    const p = clamp((t - 3.0) / 2.6);
    const { cut, box } = setPrint(PIECE, p >= 1 ? 1 : Math.max(0.004, p), 1);
    if (p < 1) placeNozzle(NZ, cut, box, t * 1.5, { speed: 3.2, size: 0.42, piece: PIECE });
    if (PIECE.userData.flame) PIECE.userData.flame.forEach((f) => { if (f.userData.set) f.userData.set(p >= 1 ? 0.8 + 0.2 * Math.sin(t * 9) : 0); else f.visible = p >= 1; });
    PIECE.rotation.y = p < 1 ? 0 : (t - 5.6) * 0.8;
    const k = EASE.io(clamp((t - 2.8) / 7));
    const up = EASE.io(clamp((t - 7.3) / 0.7));
    orbitCam(cam, [0, 0.62, 4.2], lerp(5.8, 5.3, k) + up * 0.6, lerp(0.34, 0.2, k), lerp(-0.3, 0.3, k), lerp(0.3, -0.08, up));
  }
  S.render();
}
