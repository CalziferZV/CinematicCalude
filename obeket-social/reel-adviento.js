// Reel diario del calendario de adviento (1080 × 1920, 10 s): ?dia=N (y ?pieza=… para las variantes del
// día 9). Se ve el calendario con las ventanas anteriores ya abiertas, se abre la del día con luz y el
// premio se imprime delante. Textos y llamada a la acción según el tipo de día (premio, juego, puerta
// dorada o sorteo), sacados de CONFIG.adviento.
import { THREE, createStage, loadFont, nozzle, placeNozzle, setPrint, particles, starGlow, orbitCam, bed } from './print3d.js';
import { adventCalendar, makePiece } from './adviento.js';
import { createTimeline, clamp, EASE } from './timeline.js';
import { CONFIG } from './config.js';

export const DURATION = 10;
export const SIZE = () => [1080, 1920];

const { tw, show, apply } = createTimeline();
const lerp = (a, b, k) => a + (b - a) * k;
const A = CONFIG.adviento;
let S, CAL, NZ, SNOW, GLOW, PIECE, PED, DIM, DIA, SC, GOLD;

function cta(dia, key, estrellas, dorada) {
  const web = CONFIG.web, U = CONFIG.usuario, MIN = A.pedidoMinimo;
  // diseño exclusivo (llaveros): no es un regalo, se compra ese día con el nombre que quieras
  if (/^(llavero|ganador)-/.test(key)) return ['Ábrela hoy en', web, 'Diseña el tuyo con tu nombre', 'Diseño exclusivo · solo se puede pedir hoy'];
  if (dia === 5) return ['Vota hoy en', 'nuestras historias', '+2 estrellas por votar', 'El diseño ganador sale el día 9'];
  if (dia === 16) return ['Súbelo a tu historia', `y menciona a ${U}`, '+2 estrellas por compartirlo', `Ábrela hoy en ${web}`];
  if (dorada) return ['Puerta dorada:', 'solo los 3 primeros', 'Escríbenos por WhatsApp', `Con tu pedido desde ${MIN} · ${web}`];
  if (estrellas === 2) return ['Juega hoy en', web, '+2 estrellas hoy', 'Con estrellas ganas premios: 5, 10, 15 y 20 ⭐'];
  if (key === 'gordo') return ['Ábrela hoy en', web, 'Participa en el sorteo', 'Anunciamos el ganador en historias'];
  if (key === 'gran-sorteo') return ['Ábrela hoy en', web, 'Participa con 20 ⭐ o más', 'Anunciamos el ganador en historias'];
  return ['Ábrela hoy en', web, 'Pide tu premio por WhatsApp', `Con tu pedido desde ${MIN} · solo hoy`];
}

export async function init(q) {
  DIA = Math.max(1, Math.min(24, +(q.get('dia') || 1)));
  let [key, titulo, detalle, estrellas, dorada] = A.dias[DIA - 1];
  if (DIA === 9 && q.get('pieza')) { key = q.get('pieza'); titulo = `Llavero ${A.dia9[key] || ''}`.trim(); detalle = 'El diseño que elegisteis: solo se puede pedir hoy'; }
  GOLD = !!dorada;
  const [c1, c2, btn, small] = cta(DIA, key, estrellas, dorada);
  const kicker = `${GOLD ? 'Puerta dorada · ' : ''}Ventana ${DIA}`;
  const badge = estrellas === 2 ? 'Juego · +2 ⭐' : '+1 ⭐';
  const next = DIA < 24 ? `Mañana, la ventana ${DIA + 1} · ${CONFIG.usuario}` : `¡Feliz Navidad! · ${CONFIG.usuario}`;
  document.getElementById('bgs').innerHTML = `
    <div class="bg bg-pine"></div>
    <div id="halo" class="abs glow goldg" style="left:20px;top:820px;width:1040px;height:1040px"></div>`;
  document.getElementById('fg').innerHTML = `
    <style>.col{position:absolute;left:60px;right:60px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px}
    .badge{display:inline-flex;padding:10px 26px;border-radius:999px;background:rgba(242,193,78,.16);border:2px solid rgba(242,193,78,.6);color:#f2c14e;font-size:32px;font-weight:800;letter-spacing:.02em;font-family:Inter,'Noto Color Emoji',sans-serif}
    .gold-door{background:linear-gradient(180deg,#ffe7a3,#e0a93a);color:#3a2400;border:none}</style>
    <div id="flash" class="abs" style="inset:0;background:#fff8e6"></div>
    <div id="a" class="col" style="top:255px">
      <div class="kicker gold-k">${A.titulo} · ${CONFIG.marca}</div>
      <div class="h-xxl white">Día <span class="gold">${DIA}</span></div>
      ${GOLD ? '<div class="badge gold-door">Puerta dorada</div>' : ''}
    </div>
    <div id="b" class="col" style="top:250px">
      <div class="kicker gold-k">${kicker}</div>
      <div class="h-l white" style="font-size:${titulo.length > 22 ? 82 : 96}px">${titulo}</div>
      <div class="sub white" style="font-size:42px">${detalle}</div>
      <div class="badge">${badge}</div>
    </div>
    <div id="c" class="col" style="top:250px">
      <div class="h-l white">${c1}</div>
      <div class="h-l"><span class="gold">${c2}</span></div>
    </div>
    <div id="c2" class="abs row" style="top:1430px"><span class="btn goldb" style="font-family:Inter,'Noto Color Emoji',sans-serif">${btn}</span></div>
    <div id="c3" class="col" style="top:1572px;gap:8px">
      <div class="sub white" style="font-size:34px;font-family:Inter,'Noto Color Emoji',sans-serif">${small}</div>
      <div class="sub white" style="font-size:30px;opacity:.75">${next}</div>
    </div>
    ${key === 'capas' ? '<div id="cnt" class="abs row" style="top:1545px"><span class="badge" style="font-family:\'JetBrains Mono\',monospace;font-size:36px">CAPAS: ???</span></div>' : ''}`;

  S = createStage(document.getElementById('gl'), 1080, 1920, 32);
  S.scene.environmentIntensity = 0.65;
  const font = await loadFont();
  CAL = adventCalendar(font); S.scene.add(CAL); setPrint(CAL, 1);
  for (let n = 1; n < DIA; n++) CAL.userData.open(n, 1);
  NZ = nozzle(); S.scene.add(NZ);
  SNOW = particles(450, { spread: [12, 14, 6], size: 0.06, seed: 11 + DIA }); SNOW.position.set(0, 4, -2.5); S.scene.add(SNOW);
  GLOW = starGlow(GOLD ? 0xffe08a : 0xffd27a, GOLD ? 2.2 : 1.5); S.scene.add(GLOW);
  const d = CAL.userData.doors[DIA].pos; GLOW.position.set(d.x, d.y, 0.2);
  // escenario del premio: delante del calendario, sobre una pequeña cama
  DIM = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x04140e, transparent: true, opacity: 0, depthWrite: false }));
  DIM.position.set(0, 3, 2.0); S.scene.add(DIM);
  PED = bed(2.2, 2.2, CONFIG.marca); PED.position.set(0, -0.027, 4.2); S.scene.add(PED);
  PIECE = makePiece(key);
  const box = new THREE.Box3().setFromObject(PIECE), sz = box.getSize(new THREE.Vector3());
  SC = Math.min(1.2 / sz.y, 1.32 / Math.max(sz.x, sz.z));
  PIECE.scale.setScalar(SC); PIECE.position.set(-(box.min.x + box.max.x) / 2 * SC, -box.min.y * SC, 4.2 - (box.min.z + box.max.z) / 2 * SC);
  S.scene.add(PIECE);

  tw('flash', 0, 0.01, { o: 0 }, { o: 0 }); tw('flash', 2.75, 0.08, { o: 0 }, { o: 0.85 }); tw('flash', 2.83, 0.4, { o: 0.85 }, { o: 0 }, 'out');
  show('a', 0.15, 1.95, { y: 26 });
  show('b', 3.0, 7.45, { y: 26 });
  show('c', 7.65, null, { y: 26 }); show('c2', 8.0, null, { y: 30, s: 0.9 }); show('c3', 8.3, null, { y: 16 });
  if (key === 'capas') show('cnt', 3.2, 7.4, { y: 16 });
}

export function renderAt(t) {
  apply(t);
  SNOW.userData.update(t, 0.35);
  const cam = S.camera, H = CAL.userData.H, d = CAL.userData.doors[DIA].pos;
  const stage = t >= 2.8;                                   // a partir del destello: el premio
  // ventana del día: brilla, se abre con luz
  const door = CAL.userData.doors[DIA];
  const pulse = t < 1.6 ? (GOLD ? 0.6 : 0.35) + 0.25 * Math.sin(t * 7) : 0;
  door.mats[0].emissive.setHex(GOLD ? 0xffd27a : 0xffb35c); door.mats[0].emissiveIntensity = pulse;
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
    PIECE.rotation.y = p < 1 ? 0 : Math.sin((t - 5.6) * 0.9) * 0.45;   // se balancea de frente (los nombres se leen)
    const k = EASE.io(clamp((t - 2.8) / 7));
    const up = EASE.io(clamp((t - 7.3) / 0.7));
    orbitCam(cam, [0, 0.62, 4.2], lerp(5.8, 5.3, k) + up * 0.6, lerp(0.34, 0.2, k), lerp(-0.3, 0.3, k), lerp(0.3, -0.08, up));
  }
  S.render();
}
