// Visor en WebGL2 (sin dependencias ni CDNs) para STL y para las mallas que el servidor extrae de
// cada placa de un 3MF. Un único contexto dibuja todas las vistas: cada modelo se guarda una sola
// vez en la gráfica, por grande que sea, y cada recuadro recibe una copia de la imagen.
// Ejes del modelo: Z arriba; por defecto el frente mira hacia -Y.
"use strict";

const VIEWS = {
  frente:  { yaw: 0,               pitch: 0,            label: "Frente" },
  perfil:  { yaw: Math.PI / 2,     pitch: 0,            label: "Perfil" },
  espalda: { yaw: Math.PI,         pitch: 0,            label: "Espalda" },
  perfil2: { yaw: 3 * Math.PI / 2, pitch: 0,            label: "Otro perfil", extra: true },
  arriba:  { yaw: 0,               pitch: Math.PI / 2,  label: "Desde arriba", extra: true },
  abajo:   { yaw: 0,               pitch: -Math.PI / 2, label: "Desde abajo", extra: true },
  mini:    { yaw: 0.6,             pitch: 0.45,         label: "Miniatura", hidden: true },
};

function parseSTL(buffer) {
  const dv = new DataView(buffer);
  if (buffer.byteLength >= 84 && 84 + dv.getUint32(80, true) * 50 === buffer.byteLength) {
    const n = dv.getUint32(80, true);
    const pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12;
      for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
    }
    return { pos };
  }
  const text = new TextDecoder().decode(buffer);
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
  let pos = new Float32Array(1 << 16), n = 0, m;
  while ((m = re.exec(text))) {
    if (n + 3 > pos.length) { const bigger = new Float32Array(pos.length * 2); bigger.set(pos); pos = bigger; }
    pos[n++] = +m[1]; pos[n++] = +m[2]; pos[n++] = +m[3];
  }
  return { pos: pos.slice(0, n) };
}

// Malla de una placa: indexada ("R3DMESH1") o, en pedidos antiguos, triángulos sueltos en float32.
function parsePlate(buffer) {
  const head = buffer.byteLength >= 16 ? String.fromCharCode(...new Uint8Array(buffer, 0, 8)) : "";
  if (head === "R3DMESH1") {
    const dv = new DataView(buffer);
    const nv = dv.getUint32(8, true), nt = dv.getUint32(12, true);
    if (buffer.byteLength !== 16 + nv * 12 + nt * 12) throw new Error("La vista de la placa está dañada.");
    return { pos: new Float32Array(buffer, 16, nv * 3), idx: new Uint32Array(buffer, 16 + nv * 12, nt * 3) };
  }
  if (!buffer.byteLength || buffer.byteLength % 36) throw new Error("La vista de la placa está dañada.");
  return { pos: new Float32Array(buffer) };
}

function bounds({ pos, idx }) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const n = idx ? idx.length : pos.length / 3;
  for (let i = 0; i < n; i++) {
    const o = (idx ? idx[i] : i) * 3;
    for (let c = 0; c < 3; c++) {
      const v = pos[o + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  return { min, max };
}

const VS = `#version 300 es
in vec3 aPos;
uniform mat3 uRot; uniform vec3 uCenter; uniform float uScale; uniform float uAspect; uniform float uDepth; uniform vec2 uPan;
out vec3 vP;
void main() {
  vec3 p = uRot * (aPos - uCenter);
  vP = p * uScale;
  gl_Position = vec4((p.x * uScale + uPan.x) / uAspect, p.z * uScale + uPan.y, p.y * uDepth, 1.0);
}`;
// La normal de cada cara se obtiene de la propia imagen, sin guardar normales en memoria.
const FS = `#version 300 es
precision highp float;
in vec3 vP; uniform vec3 uColor; out vec4 color;
void main() {
  vec3 n = cross(dFdx(vP), dFdy(vP));
  float l = length(n);
  n = l > 0.0 ? n / l : vec3(0.0, -1.0, 0.0);
  if (n.y > 0.0) n = -n;
  float d = max(dot(n, normalize(vec3(0.35, -1.0, 0.55))), 0.0);
  float rim = pow(1.0 - abs(n.y), 3.0) * 0.12;
  color = vec4(uColor * (0.28 + 0.72 * d) + rim, 1.0);
}`;

// Capas laminadas: cada tramo del G-code es una cinta con su ancho real, del color de su tipo.
const LAYERS_VS = `#version 300 es
in vec4 aSeg; in vec2 aInfo; in float aZ;
uniform mat3 uRot; uniform vec3 uCenter; uniform float uScale; uniform float uAspect; uniform float uDepth; uniform vec2 uPan;
uniform vec3 uPal[19];
out vec3 vC; out float vSide;
void main() {
  vec3 a = uRot * (vec3(aSeg.xy / 60.0, aZ) - uCenter), b = uRot * (vec3(aSeg.zw / 60.0, aZ) - uCenter);
  vec2 d = b.xz - a.xz;
  d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
  float end = float(gl_VertexID / 2), side = float(gl_VertexID % 2) * 2.0 - 1.0, half_ = aInfo.y * 0.005;
  vec3 p = mix(a, b, end);
  vec2 s = p.xz + (d * (end * 2.0 - 1.0) * 0.5 + vec2(-d.y, d.x) * side) * half_;
  gl_Position = vec4((s.x * uScale + uPan.x) / uAspect, s.y * uScale + uPan.y, p.y * uDepth, 1.0);
  vec2 w = normalize(aSeg.zw - aSeg.xy + vec2(1e-6, 0.0));
  vC = uPal[int(aInfo.x)] * (0.72 + 0.28 * abs(dot(w, vec2(0.6, 0.8))));
  vSide = side;
}`;
const LAYERS_FS = `#version 300 es
precision highp float;
in vec3 vC; in float vSide; out vec4 color;
void main() { color = vec4(vC * (1.0 - 0.4 * vSide * vSide), 1.0); }`;
const LINE_TYPES = [["Otros", "#9aa3b2"], ["Inner wall", "#ffd84d"], ["Outer wall", "#ff7d38"], ["Overhang wall", "#2b4bff"],
  ["Sparse infill", "#b03029"], ["Internal solid infill", "#9654cc"], ["Top surface", "#f04040"], ["Bottom surface", "#665cc7"],
  ["Ironing", "#ff8c69"], ["Bridge", "#4d80ba"], ["Gap infill", "#c9ced8"], ["Skirt", "#00876e"], ["Brim", "#00876e"],
  ["Support", "#2fbf3a"], ["Support interface", "#0b7d1e"], ["Support transition", "#0a4d14"], ["Prime tower", "#94c98b"],
  ["Custom", "#5ed194"], ["Floating vertical shell", "#c07be0"]];

function rotation(yaw, pitch) {
  // R = Rx(pitch) * Rz(yaw), en orden de columnas para WebGL
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return new Float32Array([cy, cp * sy, sp * sy, -sy, cp * cy, sp * cy, 0, -sp, cp]);
}

let shared = null;           // { canvas, gl, u } — único contexto WebGL de la página
let generation = 0;          // cambia si la gráfica se reinicia: hay que volver a subir los modelos
let onRestore = () => {};

function context() {
  if (shared) return shared;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error("Este navegador no tiene WebGL 2 activo: activa la aceleración gráfica o usa otro navegador.");
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const link = (vs, fs, attribs, names) => {
    const prog = gl.createProgram(), u = { prog };
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    attribs.forEach((a, i) => gl.bindAttribLocation(prog, i, a));
    gl.linkProgram(prog);
    for (const n of names) u[n] = gl.getUniformLocation(prog, n);
    return u;
  };
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const common = ["uRot", "uCenter", "uScale", "uAspect", "uDepth", "uPan"];
  const u = link(VS, FS, ["aPos"], [...common, "uColor"]);
  const lines = link(LAYERS_VS, LAYERS_FS, ["aSeg", "aInfo", "aZ"], [...common, "uPal"]);
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault();
    shared = null; generation++; meshCache.clear();
    setTimeout(() => onRestore(), 500);
  });
  return (shared = { canvas, gl, u, lines });
}

// Sube la malla a la gráfica y se queda solo con sus medidas.
function upload(data) {
  const { gl } = context();
  while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost());
  const mesh = { ...bounds(data), generation, count: data.idx ? data.idx.length : data.pos.length / 3 };
  mesh.vao = gl.createVertexArray();
  gl.bindVertexArray(mesh.vao);
  mesh.vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data.pos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  if (data.idx) {
    mesh.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.idx, gl.STATIC_DRAW);
  }
  const err = gl.getError();
  gl.bindVertexArray(null);
  if (err !== gl.NO_ERROR) {
    release(mesh);
    throw new Error("La tarjeta gráfica de este ordenador no tiene memoria para mostrar este modelo.");
  }
  return mesh;
}

function release(mesh) {
  if (!shared || mesh.generation !== generation) return;
  const { gl } = shared;
  gl.deleteVertexArray(mesh.vao);
  gl.deleteBuffer(mesh.vbo);
  if (mesh.ibo) gl.deleteBuffer(mesh.ibo);
}

// Un recuadro: dibuja una o varias capas {mesh, color, frame}. La primera capa manda donde
// coinciden, así que las demás solo asoman donde sobresalen.
class ModelView {
  constructor(canvas, layers, viewName, turn = 0) {
    Object.assign(this, { canvas, layers, viewName, dYaw: 0, dPitch: 0, zoom: 1, pan: [0, 0], queued: false });
    this.yaw = VIEWS[viewName].yaw + turn * Math.PI / 180;
    this.pitch = VIEWS[viewName].pitch;
    this.ctx = canvas.getContext("2d", { alpha: false });
  }

  setDelta(dYaw, dPitch) { this.dYaw = dYaw; this.dPitch = dPitch; this.request(); }

  request() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }

  draw() {
    const { canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);   // más no se aprecia y gasta memoria
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || this.layers.some(l => l.mesh.generation !== generation)) return;
    const { canvas: glCanvas, gl, u } = context();
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.965, 0.968, 0.975, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(u.prog);
    gl.uniformMatrix3fv(u.uRot, false, rotation(this.yaw + this.dYaw, this.pitch + this.dPitch));
    gl.uniform1f(u.uAspect, w / h);
    gl.uniform2fv(u.uPan, this.pan);
    const fit = Math.min(1, w / h) * this.zoom;    // en vertical, que quepa a lo ancho
    this.layers.forEach(({ mesh, color, frame }, i) => {
      if (i) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 8); }
      gl.uniform3fv(u.uCenter, frame.center);
      gl.uniform1f(u.uScale, frame.scale * fit);
      gl.uniform1f(u.uDepth, frame.depth);
      gl.uniform3fv(u.uColor, color);
      gl.bindVertexArray(mesh.vao);
      if (mesh.ibo) gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    });
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
    this.ctx.drawImage(glCanvas, 0, 0);
  }
}

// Visor de capas: hasta una capa, o solo esa.
class LayerView {
  constructor(canvas, buffer, turn = 0) {
    const dv = new DataView(buffer), bad = () => new Error("La vista de las capas está dañada.");
    if (buffer.byteLength < 16 || String.fromCharCode(...new Uint8Array(buffer, 0, 8)) !== "R3DCAPA1") throw bad();
    const nl = dv.getUint32(8, true), ns = dv.getUint32(12, true), base = 16 + nl * 8;
    if (buffer.byteLength !== base + ns * 10) throw bad();
    this.heights = []; this.starts = [];
    for (let i = 0; i < nl; i++) { this.heights.push(dv.getFloat32(16 + i * 8, true)); this.starts.push(dv.getUint32(20 + i * 8, true)); }
    this.starts.push(ns);
    const segs = new Uint8Array(buffer, base), xy = new Int16Array(ns * 5), z = new Float32Array(ns);
    new Uint8Array(xy.buffer).set(segs);
    const min = [Infinity, Infinity, 0], max = [-Infinity, -Infinity, Math.max(...this.heights.slice(-1), 0.1)];
    this.types = new Set();
    for (let l = 0; l < nl; l++) for (let i = this.starts[l]; i < this.starts[l + 1]; i++) {
      z[i] = this.heights[l];
      this.types.add(segs[i * 10 + 8]);
      for (let k = 0; k < 4; k++) { const v = xy[i * 5 + k] / 60, c = k % 2; if (v < min[c]) min[c] = v; if (v > max[c]) max[c] = v; }
    }
    const ext = max.map((m, i) => m - min[i]);
    Object.assign(this, { canvas, layer: nl - 1, only: false, turn, queued: false, xy, z, ns,
      center: max.map((m, i) => (m + min[i]) / 2), diag: Math.hypot(...ext) || 1, home: { dYaw: 0.6, dPitch: 0.45 },
      dYaw: 0.6, dPitch: 0.45, zoom: 1, pan: [0, 0], ctx: canvas.getContext("2d", { alpha: false }) });
  }

  upload() {
    const { gl } = context();
    this.generation = generation;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    [this.segBuf, this.zBuf] = [this.xy, this.z].map(data => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return b;
    });
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
  }

  dispose() {
    if (!shared || this.generation !== generation) return;
    shared.gl.deleteVertexArray(this.vao);
    shared.gl.deleteBuffer(this.segBuf);
    shared.gl.deleteBuffer(this.zBuf);
    this.generation = -1;
  }

  request() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }

  draw() {
    const { canvas } = this, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    const { canvas: glCanvas, gl, lines: u } = context();
    if (this.generation !== generation) this.upload();
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (glCanvas.width !== w || glCanvas.height !== h) { glCanvas.width = w; glCanvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.965, 0.968, 0.975, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(u.prog);
    gl.uniformMatrix3fv(u.uRot, false, rotation(this.turn * Math.PI / 180 + this.dYaw, this.dPitch));
    gl.uniform3fv(u.uCenter, this.center);
    gl.uniform1f(u.uScale, 1.8 / this.diag * Math.min(1, w / h) * this.zoom);
    gl.uniform1f(u.uDepth, 1.9 / this.diag);
    gl.uniform1f(u.uAspect, w / h);
    gl.uniform2fv(u.uPan, this.pan);
    gl.uniform3fv(u.uPal, LINE_TYPES.flatMap(([, c]) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255)));
    const first = this.only ? this.starts[this.layer] : 0, count = this.starts[this.layer + 1] - first;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.segBuf);
    gl.vertexAttribPointer(0, 4, gl.SHORT, false, 10, first * 10);
    gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, false, 10, first * 10 + 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.zBuf);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 4, first * 4);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
    this.ctx.drawImage(glCanvas, 0, 0);
  }
}

// Encuadre común a varias mallas: la misma escala (mm por píxel) para todas, de modo que una
// diferencia de tamaño entre versiones se ve tal cual. Si las mallas ocupan la misma zona, también
// comparten el centro (se ve si algo se ha desplazado). Si están lejos (p. ej. en placas distintas
// de un proyecto), cada una se centra en sí misma, con la misma escala.
function commonFrame(meshes) {
  const box = ms => {
    const min = [0, 1, 2].map(c => Math.min(...ms.map(m => m.min[c])));
    const max = [0, 1, 2].map(c => Math.max(...ms.map(m => m.max[c])));
    const ext = [0, 1, 2].map(c => max[c] - min[c]);
    return { center: [0, 1, 2].map(c => (min[c] + max[c]) / 2), side: Math.max(...ext) || 1,
             diag: Math.hypot(...ext) || 1 };
  };
  const union = box(meshes);
  const each = meshes.map(m => box([m]));
  const maxSide = Math.max(...each.map(b => b.side));
  const separated = union.side > 1.5 * maxSide;
  const side = separated ? maxSide : union.side;
  const diag = separated ? Math.max(...each.map(b => b.diag)) : union.diag;
  const views = each.map(b => ({
    center: separated ? b.center : union.center,
    scale: 1.8 / side,                             // el lado mayor ocupa el 90 % del recuadro
    depth: 1.9 / diag,                             // todo el modelo cabe en el rango de profundidad
  }));
  return { views, separated, visibleMm: side / 0.9 };
}

const meshCache = new Map(); // url -> Promise<malla en la gráfica>
function loadMesh(url) {
  if (!meshCache.has(url)) {
    const p = (async () => {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error("No se pudo cargar el modelo del servidor.");
      const buf = await r.arrayBuffer();
      return upload(url.split("?")[0].endsWith(".bin") ? parsePlate(buf) : parseSTL(buf));
    })();
    meshCache.set(url, p);
    p.catch(() => { if (meshCache.get(url) === p) meshCache.delete(url); });
  }
  return meshCache.get(url);
}

// Libera los modelos que ya no se están viendo.
function keepOnly(urls) {
  for (const [url, p] of [...meshCache]) {
    if (urls.includes(url)) continue;
    meshCache.delete(url);
    p.then(release, () => {});
  }
}

window.Viewer = { VIEWS, ModelView, LayerView, LINE_TYPES, loadMesh, keepOnly, commonFrame,
                  set onRestore(fn) { onRestore = fn; }, loaded: () => meshCache.size };
