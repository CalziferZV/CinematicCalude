// Calendario de adviento de OBEKET en 3D (24 casillas que se abren) y las piezas de cada día.
import { THREE, printMaterial, piece, bauble, star, tree, gift, vase, crown, nameTag, starGlow, getFont } from './print3d.js';
import { CONFIG } from './config.js';

// ── Piezas nuevas ─────────────────────────────────────────────────────────────────────────
export function snowflake(color = 0xeef6ff) {
  const mat = printMaterial(color, { rough: 0.35, cap: true, infill: 0.05 });
  const meshes = [];
  const bar = (len, w, x, y, rot) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.1), mat); m.position.set(x, y, 0); m.rotation.z = rot; meshes.push(m); };
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3, ca = Math.cos(a + Math.PI / 2), sa = Math.sin(a + Math.PI / 2);
    bar(0.8, 0.09, ca * 0.4, sa * 0.4, a);
    for (const [d, l] of [[0.42, 0.26], [0.62, 0.18]]) for (const sgn of [1, -1]) {
      const bx = ca * d, by = sa * d, ang = a + sgn * 0.75;
      bar(l, 0.07, bx + Math.cos(ang + Math.PI / 2) * l * 0.45, by + Math.sin(ang + Math.PI / 2) * l * 0.45, ang);
    }
  }
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 6), mat); hex.rotation.x = Math.PI / 2; meshes.push(hex);
  const g = piece(meshes, 1.7); g.children.forEach((m) => (m.position.y += 0.85));
  return g;
}

export function bell(color = 0xe0b04a) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const k = i / 40, y = 1.0 - k * 1.0;
    const r = 0.1 + 0.32 * Math.pow(k, 1.6) + 0.12 * Math.pow(k, 8);
    pts.push(new THREE.Vector2(r, y));
  }
  pts.unshift(new THREE.Vector2(0.0001, 1.0));
  const geo = new THREE.LatheGeometry(pts, 160); geo.translate(0, 0.08, 0);
  const mat = printMaterial(color, { rough: 0.28, metal: 0.85 });
  const body = new THREE.Mesh(geo, mat);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.035, 12, 80), printMaterial(color, { rough: 0.28, metal: 0.85, cap: true }));
  lip.rotation.x = Math.PI / 2; lip.position.y = 0.09;
  const clap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), printMaterial(0xb8862e, { rough: 0.3, metal: 0.8, cap: true })); clap.position.y = 0.05;
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 12, 40), printMaterial(color, { rough: 0.28, metal: 0.85, cap: true })); loop.position.y = 1.15;
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 12, 40), printMaterial(0xc8102e, { rough: 0.4, cap: true })); bow.position.set(0, 1.02, 0.02); bow.scale.set(1.4, 0.7, 1);
  return piece([body, lip, clap, loop, bow], 1.25);
}

export function candyCane() {
  const path = new THREE.CurvePath();
  path.add(new THREE.LineCurve3(new THREE.Vector3(0.18, 0, 0), new THREE.Vector3(0.18, 1.1, 0)));
  const arc = new THREE.EllipseCurve(0, 1.1, 0.18, 0.18, 0, Math.PI, false);
  path.add(new THREE.CatmullRomCurve3(arc.getPoints(24).map((p) => new THREE.Vector3(p.x, p.y, 0))));
  path.add(new THREE.LineCurve3(new THREE.Vector3(-0.18, 1.1, 0), new THREE.Vector3(-0.18, 0.92, 0)));
  const meshes = [], n = 22;
  for (let i = 0; i < n; i++) {
    const pts = []; for (let j = 0; j <= 6; j++) pts.push(path.getPointAt(Math.min(1, (i + j / 6) / n)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.075, 16, false), printMaterial(i % 2 ? 0xffffff : 0xd0142f, { rough: 0.3, cap: true }));
    meshes.push(m);
  }
  return piece(meshes, 1.36);
}

export function heart(color = 0xd0142f) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.bezierCurveTo(-0.15, 0.25, -0.75, 0.55, -0.62, 0.98); s.bezierCurveTo(-0.5, 1.32, -0.08, 1.3, 0, 1.0);
  s.bezierCurveTo(0.08, 1.3, 0.5, 1.32, 0.62, 0.98); s.bezierCurveTo(0.75, 0.55, 0.15, 0.25, 0, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 5, curveSegments: 32 });
  geo.translate(0, 0.08, -0.09);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.025, 12, 32), printMaterial(0xe8b54a, { rough: 0.3, metal: 0.8, cap: true })); loop.position.set(0, 1.22, 0);
  return piece([new THREE.Mesh(geo, printMaterial(color, { rough: 0.35, cap: true })), loop], 1.32);
}

export function gingerbread() {
  const s = new THREE.Shape();
  s.moveTo(-0.12, 0); s.lineTo(-0.36, 0); s.quadraticCurveTo(-0.46, 0.02, -0.4, 0.14); s.lineTo(-0.2, 0.6);
  s.lineTo(-0.5, 0.66); s.quadraticCurveTo(-0.64, 0.72, -0.56, 0.84); s.lineTo(-0.22, 0.9);
  s.absarc(0, 1.14, 0.27, Math.PI * 1.15, Math.PI * -0.15, true);
  s.lineTo(0.56, 0.84); s.quadraticCurveTo(0.64, 0.72, 0.5, 0.66); s.lineTo(0.2, 0.6);
  s.lineTo(0.4, 0.14); s.quadraticCurveTo(0.46, 0.02, 0.36, 0); s.lineTo(0.12, 0); s.lineTo(0, 0.24); s.lineTo(-0.12, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3, curveSegments: 24 });
  geo.translate(0, 0.05, -0.07);
  const icing = printMaterial(0xffffff, { rough: 0.4, cap: true });
  const dots = [[0, 0.72], [0, 0.56], [0, 0.4], [-0.09, 1.2], [0.09, 1.2]].map(([x, y]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), icing); m.position.set(x, y + 0.05, 0.13); return m; });
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.018, 8, 24, Math.PI), icing); smile.rotation.z = Math.PI; smile.position.set(0, 1.12, 0.13);
  return piece([new THREE.Mesh(geo, printMaterial(0xb8692e, { rough: 0.55, cap: true })), ...dots, smile], 1.48);
}

export function stocking(color = 0xd0142f) {
  const s = new THREE.Shape();
  s.moveTo(-0.22, 1.05); s.lineTo(0.22, 1.05); s.lineTo(0.22, 0.42); s.quadraticCurveTo(0.24, 0.3, 0.42, 0.24);
  s.quadraticCurveTo(0.66, 0.16, 0.6, 0.04); s.quadraticCurveTo(0.54, -0.04, 0.3, 0.0); s.lineTo(-0.08, 0.06);
  s.quadraticCurveTo(-0.24, 0.1, -0.22, 0.32); s.lineTo(-0.22, 1.05);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4, curveSegments: 24 });
  geo.translate(-0.12, 0.08, -0.1);
  const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.36), printMaterial(0xffffff, { rough: 0.6, cap: true })); cuff.position.set(-0.12, 1.2, 0);
  return piece([new THREE.Mesh(geo, printMaterial(color, { rough: 0.45, cap: true })), cuff], 1.32);
}

export function snowman() {
  const w = printMaterial(0xf7f7f4, { rough: 0.55, cap: true });
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.4, 40, 28), w); b1.position.y = 0.4;
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.29, 40, 28), w); b2.position.y = 0.98;
  const b3 = new THREE.Mesh(new THREE.SphereGeometry(0.21, 40, 28), w); b3.position.y = 1.4;
  const hatM = printMaterial(0x1d1d1f, { rough: 0.5, cap: true });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 40), hatM); brim.position.y = 1.58;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 40), hatM); top.position.y = 1.71;
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 12, 40), printMaterial(0xd0142f, { rough: 0.5, cap: true })); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.22;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 16), printMaterial(0xff7a1a, { rough: 0.5, cap: true })); nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.4, 0.27);
  const eyes = [-0.07, 0.07].map((x) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), hatM); m.position.set(x, 1.47, 0.19); return m; });
  return piece([b1, b2, b3, brim, top, scarf, nose, ...eyes], 1.84);
}

export function house(wall = 0xf5f1e8, roof = 0xc8102e) {
  const wm = printMaterial(wall, { rough: 0.55, cap: true }), rm = printMaterial(roof, { rough: 0.45, cap: true });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.7), wm); body.position.y = 0.35;
  const tri = new THREE.Shape(); tri.moveTo(-0.55, 0); tri.lineTo(0.55, 0); tri.lineTo(0, 0.5); tri.lineTo(-0.55, 0);
  const rg = new THREE.ExtrudeGeometry(tri, { depth: 0.8, bevelEnabled: false }); rg.translate(0, 0.7, -0.4);
  const roofM = new THREE.Mesh(rg, rm);
  const snow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.84), printMaterial(0xffffff, { rough: 0.6, cap: true })); snow.position.set(0, 1.2, 0);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.04), printMaterial(0x7a3b12, { rough: 0.6, cap: true })); door.position.set(0, 0.16, 0.36);
  const win = [-0.28, 0.28].map((x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.04), printMaterial(0xffd27a, { rough: 0.3, cap: true })); m.position.set(x, 0.42, 0.36); return m; });
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.12), rm); chim.position.set(0.25, 1.06, -0.1);
  return piece([body, roofM, snow, door, ...win, chim], 1.25);
}

export function candle() {
  const pts = [new THREE.Vector2(0.0001, 0), new THREE.Vector2(0.42, 0), new THREE.Vector2(0.46, 0.06), new THREE.Vector2(0.4, 0.12), new THREE.Vector2(0.3, 0.16), new THREE.Vector2(0.3, 0.3), new THREE.Vector2(0.36, 0.36), new THREE.Vector2(0.2, 0.36)];
  const holderG = new THREE.LatheGeometry(pts, 120);
  const pos = holderG.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const th = Math.atan2(v.z, v.x); const k = 1 + 0.06 * Math.cos(8 * th) * Math.min(1, v.y * 6); pos.setXYZ(i, v.x * k, v.y, v.z * k); }
  holderG.computeVertexNormals();
  const holder = new THREE.Mesh(holderG, printMaterial(0x1f7a4d, { rough: 0.4, cap: true }));
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.7, 40), printMaterial(0xfbf3e4, { rough: 0.6, cap: true })); wax.position.y = 0.36 + 0.35;
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.06, 8), printMaterial(0x222222, { cap: true })); wick.position.y = 1.09;
  const g = piece([holder, wax, wick], 1.12);
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }));
  flame.scale.set(1, 2, 1); flame.position.y = 1.18; g.add(flame);
  const glow = starGlow(0xffb35c, 0.6); glow.position.y = 1.18; g.add(glow); g.userData.flame = [flame, glow];
  return g;
}

function family() {
  const g = new THREE.Group();
  const n = CONFIG.nombres;
  const tags = [[n[0], 0x1f7a4d, 0xf2c14e, -0.55, 0.5], [n[1], 0xc8102e, 0xf5f1e8, 0.5, 0.15], [n[2], 0xf5f1e8, 0xc8102e, -0.2, -0.25]];
  const mats = [];
  for (const [name, pl, le, x, y] of tags) { const t = nameTag(name, { plate: pl, letters: le }); t.scale.setScalar(0.5); t.position.set(x, y + 0.25, 0); g.add(t); mats.push(...t.userData.mats); }
  g.userData.h = 1.4; g.userData.mats = mats;
  return g;
}

// ── Premios del calendario ────────────────────────────────────────────────────────────────
const ex = (shape, depth = 0.12, bevel = 0.025) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 28 });
  g.translate(0, 0, -depth / 2); return g;
};
const M = (c, o = {}) => printMaterial(c, { rough: 0.42, cap: true, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const circle = (r) => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2, false); return s; };
const rrect = (w, h, r) => { const s = new THREE.Shape(); s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return s; };
function textMesh(txt, size, color, depth = 0.05) {
  const g = new THREE.ExtrudeGeometry(getFont().generateShapes(txt, size), { depth, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 });
  g.computeBoundingBox(); const b = g.boundingBox; g.translate(-(b.max.x + b.min.x) / 2, -(b.max.y + b.min.y) / 2, 0);
  return new THREE.Mesh(g, M(color, { rough: 0.35 }));
}
// anilla de llavero arriba
const ring = (y, color = 0xd9dde3) => { const t = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 14, 40), M(color, { metal: 0.9, rough: 0.25 })); t.position.set(0, y, 0); return t; };
// junta piezas en un único grupo imprimible (con su altura y materiales)
function combo(items) {
  const g = new THREE.Group(); const mats = [];
  for (const [p, x = 0, y = 0, z = 0, sc = 1, ry = 0] of items) { p.position.set(x, y, z); p.scale.setScalar(sc); p.rotation.y = ry; g.add(p); p.traverse((o) => { if (o.material?.userData?.u) mats.push(o.material); }); }
  g.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(g);
  g.children.forEach((c) => (c.position.y -= box.min.y));
  g.userData.h = box.max.y - box.min.y; g.userData.mats = [...new Set(mats)];
  return g;
}
const asPiece = (meshes) => { const g = new THREE.Group(); meshes.forEach((m) => g.add(m)); return combo([[g]]); };

function keyReno(name) {
  const brown = 0x8b5a2b, light = 0xe6cfa0;
  const head = new THREE.Shape(); head.absellipse(0, 0, 0.36, 0.42, 0, Math.PI * 2, false);
  const parts = [mesh(ex(head), M(brown), 0, 0.62, 0)];
  const snout = new THREE.Shape(); snout.absellipse(0, 0, 0.24, 0.17, 0, Math.PI * 2, false);
  parts.push(mesh(ex(snout, 0.14), M(light), 0, 0.36, 0.03));
  parts.push(mesh(new THREE.SphereGeometry(0.085, 20, 14), M(0xd0142f, { rough: 0.25 }), 0, 0.42, 0.12));
  for (const sx of [-1, 1]) {
    parts.push(mesh(new THREE.SphereGeometry(0.045, 14, 10), M(0x1d1d1f), sx * 0.13, 0.7, 0.07));
    const ear = new THREE.Shape(); ear.absellipse(0, 0, 0.09, 0.18, 0, Math.PI * 2, false);
    const e = mesh(ex(ear, 0.08), M(brown), sx * 0.4, 0.9, -0.01); e.rotation.z = sx * -0.9; parts.push(e);
    // asta con ramas
    const bar = (len, x, y, rot) => { const m = mesh(new THREE.BoxGeometry(0.07, len, 0.08), M(light), x, y, -0.01); m.rotation.z = rot; parts.push(m); };
    bar(0.55, sx * 0.24, 1.22, sx * -0.35); bar(0.28, sx * 0.4, 1.3, sx * -1.1); bar(0.24, sx * 0.3, 1.45, sx * 0.5); bar(0.22, sx * 0.17, 1.12, sx * 0.9);
  }
  const plate = mesh(ex(rrect(0.95, 0.3, 0.1), 0.1), M(0xf5f1e8), 0, 0.02, 0);
  const t = textMesh(name, 0.16, 0xd0142f); t.position.set(0, 0.02, 0.06);
  parts.push(plate, t, ring(1.62));
  return asPiece(parts);
}
function keyCopo() { const f = snowflake(0xeef6ff); const r = ring(1.82); f.add(r); f.userData.mats.push(r.material); return combo([[f]]); }
function keyGorro() {
  const hat = new THREE.Shape(); hat.moveTo(-0.45, 0.1); hat.quadraticCurveTo(-0.3, 0.8, 0.18, 1.0); hat.quadraticCurveTo(0.5, 1.05, 0.55, 0.78); hat.quadraticCurveTo(0.35, 0.82, 0.25, 0.65); hat.quadraticCurveTo(0.35, 0.4, 0.45, 0.1); hat.lineTo(-0.45, 0.1);
  return asPiece([mesh(ex(hat), M(0xd0142f)), mesh(ex(rrect(1.05, 0.24, 0.1), 0.16), M(0xffffff, { rough: 0.6 }), 0, 0.1, 0.01), mesh(new THREE.SphereGeometry(0.12, 24, 16), M(0xffffff, { rough: 0.6 }), 0.56, 0.74, 0), ring(1.0)]);
}
function keyMuneco() {
  const w = M(0xf7f7f4, { rough: 0.55 }), k = M(0x1d1d1f);
  const parts = [mesh(ex(circle(0.32)), w, 0, 0.32, 0), mesh(ex(circle(0.23)), w, 0, 0.82, 0)];
  parts.push(mesh(ex(rrect(0.5, 0.06, 0.02), 0.13), k, 0, 1.04, 0.01), mesh(ex(rrect(0.3, 0.26, 0.03), 0.13), k, 0, 1.18, 0.01));
  parts.push(mesh(ex(rrect(0.5, 0.09, 0.03), 0.15), M(0xd0142f), 0, 0.62, 0.02));
  const nose = new THREE.Shape(); nose.moveTo(0, 0.03); nose.lineTo(0.16, 0); nose.lineTo(0, -0.03); nose.lineTo(0, 0.03);
  parts.push(mesh(ex(nose, 0.05, 0.01), M(0xff7a1a), 0.02, 0.8, 0.08));
  for (const [x, y] of [[-0.08, 0.88], [0.08, 0.88], [0, 0.4], [0, 0.26]]) parts.push(mesh(new THREE.SphereGeometry(0.03, 10, 8), k, x, y, 0.08));
  parts.push(ring(1.42));
  return asPiece(parts);
}
function keyArbol() {
  const t = new THREE.Shape(); t.moveTo(-0.5, 0.15); t.lineTo(-0.2, 0.42); t.lineTo(-0.38, 0.42); t.lineTo(-0.12, 0.7); t.lineTo(-0.26, 0.7); t.lineTo(0, 1.0);
  t.lineTo(0.26, 0.7); t.lineTo(0.12, 0.7); t.lineTo(0.38, 0.42); t.lineTo(0.2, 0.42); t.lineTo(0.5, 0.15); t.lineTo(-0.5, 0.15);
  const st = star(0xf2c14e, { metal: 0.7 }).children[0]; st.scale.setScalar(0.17); st.position.set(0, 0.95, 0);
  const parts = [mesh(ex(t), M(0x1f8a52)), mesh(ex(rrect(0.16, 0.18, 0.03)), M(0x7a4a22), 0, 0.08, 0), st, ring(1.36)];
  for (const [x, y, c] of [[-0.18, 0.3, 0xd0142f], [0.15, 0.55, 0xf2c14e], [-0.06, 0.78, 0xd0142f], [0.22, 0.28, 0xeef6ff]]) parts.push(mesh(new THREE.SphereGeometry(0.04, 12, 10), M(c, { rough: 0.25 }), x, y, 0.08));
  return asPiece(parts);
}
function keyEstrella() { const s = star(0xe8b54a, { metal: 0.5 }); const r = ring(1.62, 0xe8b54a); s.add(r); s.userData.mats.push(r.material); return combo([[s]]); }
function keyCampana() {
  const b = new THREE.Shape(); b.moveTo(-0.5, 0.1); b.quadraticCurveTo(-0.38, 0.2, -0.34, 0.5); b.quadraticCurveTo(-0.3, 0.95, 0, 1.0); b.quadraticCurveTo(0.3, 0.95, 0.34, 0.5); b.quadraticCurveTo(0.38, 0.2, 0.5, 0.1); b.lineTo(-0.5, 0.1);
  return asPiece([mesh(ex(b), M(0xe0b04a, { metal: 0.6, rough: 0.3 })), mesh(ex(circle(0.09)), M(0xb8862e, { metal: 0.6 }), 0, 0.06, 0.01), mesh(ex(rrect(0.6, 0.12, 0.04), 0.14), M(0xd0142f), 0, 0.9, 0.01), ring(1.12, 0xe0b04a)]);
}
function keyCalcetin() { const s = stocking(); const r = ring(1.46); s.add(r); s.userData.mats.push(r.material); return combo([[s]]); }
function multiTag(text, colors, plate = 0xffffff) {
  const font = getFont(); const parts = []; let x = 0; const size = 0.38, letters = [];
  [...text].forEach((ch, i) => {
    const g = new THREE.ExtrudeGeometry(font.generateShapes(ch, size), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2, curveSegments: 10 });
    g.computeBoundingBox(); const w = g.boundingBox.max.x - g.boundingBox.min.x;
    const m = new THREE.Mesh(g, M(colors[i % colors.length], { rough: 0.35 })); m.position.set(x - g.boundingBox.min.x, 0.2, 0.06); letters.push(m); x += w + 0.05;
  });
  letters.forEach((m) => (m.position.x -= x / 2));
  const W = x + 0.45, H = 0.85;
  parts.push(mesh(ex(rrect(W, H, 0.16), 0.08), M(plate), 0, 0.43, 0), ...letters.map((m) => { m.position.y += 0.08; return m; }), ring(0.98));
  return asPiece(parts);
}
function giftTag(name) {
  const s = new THREE.Shape(); s.moveTo(-0.55, 0); s.lineTo(-0.85, 0.3); s.lineTo(-0.55, 0.6); s.lineTo(0.75, 0.6); s.lineTo(0.75, 0); s.lineTo(-0.55, 0);
  const hole = new THREE.Path(); hole.absarc(-0.62, 0.3, 0.06, 0, Math.PI * 2, true); s.holes.push(hole);
  const t1 = textMesh('PARA', 0.1, 0x1f7a4d); t1.position.set(0.1, 0.45, 0.06);
  const t2 = textMesh(name, 0.2, 0xd0142f); t2.position.set(0.1, 0.22, 0.06);
  return asPiece([mesh(ex(s, 0.08), M(0xf5f1e8)), t1, t2]);
}
function figurine() {
  const base = mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.18, 48), M(0x1d1d1f, { rough: 0.4 }), 0, 0.09, 0);
  const plate = mesh(ex(rrect(0.5, 0.1, 0.03), 0.04), M(0xe8b54a, { metal: 0.8 }), 0, 0.09, 0.47);
  const g = gingerbread(); g.traverse((o) => { if (o.material?.userData?.u) { o.material.color.set(0xe8b54a); o.material.metalness = 0.75; o.material.roughness = 0.3; } });
  return combo([[asPiece([base, plate]), 0, 0, 0], [g, 0, 0.18, 0, 0.75]]);
}
const balls = (cols, names) => cols.map((c, i) => [bauble(c), (i - (cols.length - 1) / 2) * 1.35, 0, (i % 2) * -0.3, 1]);

// constructor de la pieza de cada día (clave de CONFIG.adviento.dias)
export function makePiece(key) {
  const n = CONFIG.nombres;
  const m = {
    rasca: () => nameTag('5-20%', { plate: 0xe8b54a, letters: 0xc8102e }),
    'llavero-reno': () => keyReno(n[0]),
    'dorada-bola-llavero': () => combo([[bauble(0xe8b54a), -0.55, 0, 0], [nameTag(n[0], { plate: 0xe8b54a, letters: 0xc8102e }), 0.85, 0, 0.45, 0.55, -0.25]]),
    multicolor: () => multiTag('NOEL', [0xd0142f, 0x1f8a52, 0xf2c14e, 0x1e88e5]),
    votacion: () => combo([[keyEstrella(), -1.25, 0, 0, 0.85], [keyCampana(), 0, 0, 0.2, 1.05], [keyCalcetin(), 1.2, 0, 0, 0.95]]),
    'ganador-estrella': () => keyEstrella(), 'ganador-campana': () => keyCampana(), 'ganador-calcetin': () => keyCalcetin(),
    'llavero-copo': () => keyCopo(),
    etiqueta: () => combo([[gift(0xc8102e, 0xf2c14e), -0.3, 0, -0.4, 0.8, 0.5], [giftTag(n[2]), 0.45, 0, 0.55, 0.85, -0.2]]),
    pack4: () => combo(balls([0xc8102e, 0x1f8a52, 0xe8b54a, 0xf5f1e8])),
    capas: () => nameTag(n[1], { plate: 0x1e88e5, letters: 0xffffff }),
    pase: () => multiTag('PASE', [0x1d1d1f], 0xe8b54a),
    'dorada-pack4': () => combo(balls([0xe8b54a, 0xc8102e, 0xe8b54a, 0x1f8a52])),
    comodin: () => combo([[star(0xf2c14e, { metal: 0.85 }), -0.6, 0, 0, 1, 0.2], [star(0xd9dde3, { metal: 0.85 }), 0.75, 0, -0.4, 0.75, -0.3]]),
    'llavero-gorro': () => keyGorro(),
    xl: () => combo([[bauble(0x1f8a52), -0.95, 0, 0.3, 0.55], [bauble(0x1f8a52), 0.45, 0, 0, 1.15]]),
    comparte: () => nameTag(n[0], { plate: 0xd0142f, letters: 0xffffff }),
    'llavero-muneco': () => keyMuneco(),
    'dorada-xl-bola': () => combo([[multiTag('XL', [0xd0142f, 0x1f8a52], 0xe8b54a), -0.55, 0, 0, 1.0], [bauble(0xe8b54a), 0.85, 0, -0.2, 0.75]]),
    '2x1': () => combo([[nameTag(n[0], { plate: 0x1f7a4d, letters: 0xf2c14e }), -0.55, 0.3, 0, 0.6, 0.2], [nameTag(n[2], { plate: 0xc8102e, letters: 0xf5f1e8 }), 0.6, 0, 0.4, 0.6, -0.2]]),
    trivial: () => { const q = textMesh('?', 1.2, 0xff6a13, 0.3); q.geometry.computeBoundingBox(); return asPiece([q]); },
    envoltorio: () => gift(0x1f8a52, 0xd0142f),
    gordo: () => combo([...balls([0xc8102e, 0x1f8a52, 0xe8b54a, 0xf5f1e8]), [nameTag(n[0], { plate: 0xe8b54a, letters: 0xc8102e }), -0.8, 0, 1.0, 0.45, 0.2], [nameTag(n[2], { plate: 0xc8102e, letters: 0xf5f1e8 }), 0.9, 0, 1.0, 0.45, -0.2]]),
    'llavero-arbol': () => keyArbol(),
    'gran-sorteo': () => figurine(),
    // piezas sueltas (versión anterior)
    bola: () => bauble(0xc8102e), estrella: () => star(0xe8b54a, { metal: 0.6 }), regalo: () => gift(0xc8102e, 0xf2c14e),
  }[key];
  return m ? m() : bauble(0xc8102e);
}

// ── Calendario: marco con tejado y estrella + 24 puertas numeradas (4 × 6) ────────────────
const DOOR_COLORS = [0xc8102e, 0x1f7a4d, 0xf5f1e8, 0xe8b54a];
export function adventCalendar(font) {
  const g = new THREE.Group();
  const W = 4.1, H = 6.1, roofH = 1.1, D = 0.32;
  const sh = new THREE.Shape();
  sh.moveTo(-W / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(W / 2, H); sh.lineTo(0, H + roofH); sh.lineTo(-W / 2, H); sh.lineTo(-W / 2, 0);
  const frameG = new THREE.ExtrudeGeometry(sh, { depth: D, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3 });
  frameG.translate(0, 0, -D);
  const frameM = printMaterial(0x15402c, { rough: 0.5, cap: true });
  const frame = new THREE.Mesh(frameG, frameM); g.add(frame);
  // tejado con borde dorado y estrella
  const top = star(0xf2c14e, { metal: 0.9 }); top.scale.setScalar(0.38); top.position.set(0, H + roofH - 0.05, -0.05); g.add(top);
  // rótulo en el tejado
  const title = new THREE.Mesh(new THREE.ExtrudeGeometry(font.generateShapes('ADVIENTO', 0.2), { depth: 0.04, bevelEnabled: false, curveSegments: 6 }), printMaterial(0xf2c14e, { metal: 0.6, rough: 0.35, cap: true }));
  title.geometry.computeBoundingBox(); const tb = title.geometry.boundingBox; title.position.set(-(tb.max.x - tb.min.x) / 2, H + 0.32, 0.06); g.add(title);
  const doors = [];
  const cols = 4, rows = 6, dw = 0.86, gap = 0.1, x0 = -((cols * dw + (cols - 1) * gap) / 2) + dw / 2, y0 = 0.35 + dw / 2;
  // orden mezclado, como en los calendarios de verdad
  const order = [13, 5, 21, 9, 2, 17, 11, 24, 7, 19, 1, 15, 22, 4, 12, 18, 8, 23, 3, 14, 20, 10, 16, 6];
  let idx = 0;
  for (let r = rows - 1; r >= 0; r--) for (let c = 0; c < cols; c++) {
    const n = order[idx++], x = x0 + c * (dw + gap), y = y0 + r * (dw + gap);
    const cavM = printMaterial(0x0a1a12, { rough: 0.9 }); const cav = new THREE.Mesh(new THREE.PlaneGeometry(dw - 0.04, dw - 0.04), cavM);
    cav.position.set(x, y, 0.004); g.add(cav);
    const rr = new THREE.Shape(), s = dw / 2, rad = 0.09;
    rr.moveTo(-s + rad, -s); rr.lineTo(s - rad, -s); rr.quadraticCurveTo(s, -s, s, -s + rad); rr.lineTo(s, s - rad); rr.quadraticCurveTo(s, s, s - rad, s);
    rr.lineTo(-s + rad, s); rr.quadraticCurveTo(-s, s, -s, s - rad); rr.lineTo(-s, -s + rad); rr.quadraticCurveTo(-s, -s, -s + rad, -s);
    const dg = new THREE.ExtrudeGeometry(rr, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    dg.translate(s, 0, 0.01);                    // bisagra en el borde izquierdo
    const golden = (CONFIG.adviento.dias[n - 1] || [])[4] === true;   // puertas doradas (días 3, 12 y 18)
    const col = golden ? 0xe8b54a : [0xc8102e, 0x1f7a4d, 0xf5f1e8][(n * 7 + 3) % 3];
    const door = new THREE.Mesh(dg, printMaterial(col, golden ? { rough: 0.25, metal: 0.85, cap: true } : { rough: 0.45, cap: true }));
    const numG = new THREE.ExtrudeGeometry(font.generateShapes(String(n), 0.36), { depth: 0.035, bevelEnabled: false, curveSegments: 8 });
    numG.computeBoundingBox(); const nb = numG.boundingBox;
    numG.translate(s - (nb.max.x + nb.min.x) / 2, -(nb.max.y + nb.min.y) / 2, 0.1);
    const num = new THREE.Mesh(numG, printMaterial(golden ? 0x5a1a00 : col === 0xf5f1e8 ? 0xc8102e : 0xf5f1e8, { rough: 0.4, cap: true }));
    const pivot = new THREE.Group(); pivot.position.set(x - s, y, 0); pivot.add(door, num); g.add(pivot);
    doors[n] = { pivot, pos: new THREE.Vector3(x, y, 0), mats: [door.material, num.material], cav: cavM };
  }
  const frameMats = [frameM, title.material, ...top.userData.mats];
  g.userData = { doors, W, H: H + roofH + 0.4, frameMats, mats: [...frameMats, ...doors.filter(Boolean).flatMap((d) => [...d.mats, d.cav])] };
  g.userData.open = (n, k) => { const d = doors[n]; if (d) d.pivot.rotation.y = -1.9 * Math.max(0, Math.min(1, k)); };
  return g;
}
