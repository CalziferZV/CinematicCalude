// Visor STL mínimo en WebGL (sin dependencias ni CDNs).
// Ejes del modelo: Z arriba, la figura mira hacia -Y.
"use strict";

const VIEWS = {
  frente:  { yaw: 0,             label: "Frente" },
  perfil:  { yaw: Math.PI / 2,   label: "Perfil" },
  espalda: { yaw: Math.PI,       label: "Espalda" },
};

function parseSTL(buffer) {
  const dv = new DataView(buffer);
  const isBinary = buffer.byteLength >= 84 &&
    84 + dv.getUint32(80, true) * 50 === buffer.byteLength;
  let pos;
  if (isBinary) {
    const n = dv.getUint32(80, true);
    pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50 + 12;
      for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
    }
  } else {
    const text = new TextDecoder().decode(buffer);
    const nums = [];
    const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g;
    let m;
    while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3]);
    pos = new Float32Array(nums);
  }
  const nrm = new Float32Array(pos.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
    const ux = pos[i + 3] - ax, uy = pos[i + 4] - ay, uz = pos[i + 5] - az;
    const vx = pos[i + 6] - ax, vy = pos[i + 7] - ay, vz = pos[i + 8] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) {
      nrm[i + k * 3] = nx; nrm[i + k * 3 + 1] = ny; nrm[i + k * 3 + 2] = nz;
      for (let c = 0; c < 3; c++) {
        const v = pos[i + k * 3 + c];
        if (v < min[c]) min[c] = v;
        if (v > max[c]) max[c] = v;
      }
    }
  }
  return { pos, nrm, min, max, triangles: pos.length / 9 };
}

const VS = `
attribute vec3 aPos; attribute vec3 aNrm;
uniform mat3 uRot; uniform vec3 uCenter; uniform float uScale; uniform float uAspect; uniform float uDepth;
varying vec3 vN;
void main() {
  vec3 p = uRot * (aPos - uCenter);
  vN = uRot * aNrm;
  gl_Position = vec4(p.x * uScale / uAspect, p.z * uScale, p.y * uDepth, 1.0);
}`;
const FS = `
precision mediump float;
varying vec3 vN; uniform vec3 uColor;
void main() {
  vec3 n = normalize(vN);
  vec3 L = normalize(vec3(0.35, -1.0, 0.55));
  float d = max(dot(n, L), 0.0);
  float rim = pow(1.0 - abs(n.y), 3.0) * 0.12;
  gl_FragColor = vec4(uColor * (0.28 + 0.72 * d) + rim, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

function rotation(yaw, pitch) {
  // R = Rx(pitch) * Rz(yaw), en orden de columnas para WebGL
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rz = [[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]];
  const rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) r[i][j] += rx[i][k] * rz[k][j];
  return new Float32Array([r[0][0], r[1][0], r[2][0], r[0][1], r[1][1], r[2][1], r[0][2], r[1][2], r[2][2]]);
}

class StlView {
  // frame: encuadre común {center, scale, depth} para dibujar varias versiones a la misma escala.
  constructor(canvas, mesh, viewName, color, frame) {
    this.canvas = canvas;
    this.mesh = mesh;
    this.frame = frame || commonFrame([mesh]);
    this.baseYaw = VIEWS[viewName].yaw;
    this.dYaw = 0; this.pitch = 0;
    this.color = color;
    const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL no disponible en este navegador");
    this.gl = gl;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    const buf = (data, name) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    };
    buf(mesh.pos, "aPos");
    buf(mesh.nrm, "aNrm");
    this.u = {};
    for (const n of ["uRot", "uCenter", "uScale", "uAspect", "uDepth", "uColor"])
      this.u[n] = gl.getUniformLocation(prog, n);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
  }

  setDelta(dYaw, pitch) { this.dYaw = dYaw; this.pitch = pitch; this.draw(); }

  dispose() {
    const ext = this.gl.getExtension("WEBGL_lose_context");
    if (ext) ext.loseContext();
  }

  draw() {
    const { gl, canvas, mesh, u } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.965, 0.968, 0.975, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const f = this.frame;
    gl.uniformMatrix3fv(u.uRot, false, rotation(this.baseYaw + this.dYaw, this.pitch));
    gl.uniform3fv(u.uCenter, f.center);
    gl.uniform1f(u.uScale, f.scale);
    gl.uniform1f(u.uAspect, w / h);
    gl.uniform1f(u.uDepth, f.depth);
    gl.uniform3fv(u.uColor, this.color);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.pos.length / 3);
  }
}

// Encuadre común a varias mallas: misma escala (mm por píxel) y mismo centro para todas,
// de modo que las diferencias de tamaño entre versiones se ven tal cual.
function commonFrame(meshes) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) for (let c = 0; c < 3; c++) {
    min[c] = Math.min(min[c], m.min[c]);
    max[c] = Math.max(max[c], m.max[c]);
  }
  const ext = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const side = Math.max(...ext) || 1;              // lado mayor (mm)
  const diag = Math.hypot(...ext) || 1;
  return {
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    scale: 1.8 / side,                             // el lado mayor ocupa el 90 % del recuadro
    depth: 1.9 / diag,                             // todo el modelo cabe en el rango de profundidad
    visibleMm: side / 0.9,                         // alto del recuadro en mm
  };
}

const meshCache = new Map();
async function loadMesh(url) {
  if (!meshCache.has(url)) {
    meshCache.set(url, fetch(url, { cache: "no-store" }).then(r => {
      if (!r.ok) throw new Error(`No se pudo cargar ${url}`);
      return r.arrayBuffer();
    }).then(parseSTL));
  }
  return meshCache.get(url);
}

window.Viewer = { VIEWS, StlView, loadMesh, parseSTL, commonFrame };
