"use strict";
const $ = s => document.querySelector(s);
const COLORS = [[0.62, 0.66, 0.74], [0.78, 0.62, 0.46]];
let current = null;          // último estado recibido del servidor
let views = [];              // StlView activos
const drag = {};             // giro compartido por columna: {frente:{dYaw,pitch}, ...}

async function api(path, body) {
  const opt = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, { cache: "no-store", ...opt });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
  return data;
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

function fmt(iso) { return new Date(iso).toLocaleString("es-ES"); }

function attachDrag(canvas, viewName) {
  let start = null;
  canvas.addEventListener("pointerdown", e => {
    start = { x: e.clientX, y: e.clientY, ...(drag[viewName] || { dYaw: 0, pitch: 0 }) };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    if (!start) return;
    const dYaw = start.dYaw + (e.clientX - start.x) * 0.01;
    const pitch = Math.max(-1.2, Math.min(1.2, start.pitch + (e.clientY - start.y) * 0.01));
    drag[viewName] = { dYaw, pitch };
    views.filter(v => v.viewName === viewName).forEach(v => v.setDelta(dYaw, pitch));
  });
  const end = () => { start = null; };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", () => {
    drag[viewName] = { dYaw: 0, pitch: 0 };
    views.filter(v => v.viewName === viewName).forEach(v => v.setDelta(0, 0));
  });
}

async function approve(v) {
  const ok = confirm(`Vas a aprobar la versión ${v.id} del pedido ${current.order.id}.\n\n` +
    `Archivo: ${v.archivo}\nSHA-256: ${v.sha256}\n` +
    (v.simulada ? "\nATENCIÓN: es una versión SIMULADA de ejemplo.\n" : "") + "\n¿Confirmas?");
  if (!ok) return;
  try {
    await api("/api/aprobar", { version: v.id, sha256: v.sha256 });
  } catch (e) { alert(e.message); }
  await refresh();
}

function renderVersion(v, isLatest, colorIdx) {
  const tags = el("div", { class: "tags" });
  if (isLatest) tags.append(el("span", { class: "tag cur" }, "Vigente"));
  tags.append(v.aprobacion
    ? el("span", { class: "tag ok" }, `Aprobada ${fmt(v.aprobacion.aprobada_en)}`)
    : el("span", { class: "tag pend" }, isLatest ? "Pendiente de aprobación" : "No aprobada"));
  if (v.simulada) tags.append(el("span", { class: "tag sim" }, "CAMBIO SIMULADO"));

  let action = null;
  if (isLatest) {
    action = el("button", { class: "aprobar", onclick: () => approve(v) },
      v.aprobacion ? `${v.id} aprobada ✓` : `Aprobar ${v.id}`);
    if (v.aprobacion) action.disabled = true;
  }

  const card = el("section", { class: "card version", "data-version": v.id },
    el("div", { class: "version-head" },
      el("div", {},
        el("h3", {}, `Versión ${v.id} — ${v.simulada ? "segunda versión de ejemplo" : "modelo inicial"}`),
        el("div", { class: "muted" }, v.origen),
        tags),
      action),
    v.simulada ? el("div", { class: "aviso-sim" },
      `Cambio solicitado: «${v.cambio_solicitado}». SIMULADO: no se ha procesado con ninguna IA ni servicio; ` +
      "se muestra un modelo de ejemplo pregenerado (nariz más corta y recta) para probar el flujo.") : null,
    el("div", { class: "hash" }, `${v.archivo} · ${(v.tamano_bytes / 1024).toFixed(0)} KB · SHA-256 ${v.sha256}`));

  const grid = el("div", { class: "vistas" });
  for (const [name, info] of Object.entries(Viewer.VIEWS)) {
    const canvas = el("canvas", { "aria-label": `${info.label} de ${v.id}` });
    grid.append(el("div", { class: "vista" }, canvas, el("div", { class: "lbl" }, `${info.label} · ${v.id}`)));
    Viewer.loadMesh(`/modelos/${v.id}.stl?h=${v.sha256.slice(0, 12)}`).then(mesh => {
      const sv = new Viewer.StlView(canvas, mesh, name, COLORS[colorIdx % COLORS.length]);
      sv.viewName = name;
      const d = drag[name];
      if (d) sv.setDelta(d.dYaw, d.pitch); else sv.draw();
      views.push(sv);
      attachDrag(canvas, name);
    }).catch(err => grid.replaceWith(el("div", { class: "msg err" }, err.message)));
  }
  card.append(grid, el("div", { class: "hint" },
    "Arrastra para girar (las vistas iguales de cada versión giran juntas). Doble clic para volver a la vista fija."));
  return card;
}

function render(state) {
  current = state;
  const o = state.order, r = state.resumen;
  $("#pedido-id").textContent = o.id;
  $("#pedido-datos").textContent = `${o.cliente} · ${o.producto}. ${o.descripcion} ${o.nota}`;
  const est = $("#estado");
  est.className = `estado ${r.estado}`;
  est.textContent = r.texto_estado;

  views = [];
  const cont = $("#versiones");
  cont.replaceChildren();
  const versions = state.versions;
  // Más reciente arriba, la anterior debajo para comparar.
  [...versions].reverse().forEach((v, i) =>
    cont.append(renderVersion(v, v.id === r.version_vigente, versions.length - 1 - i)));

  $("#btn-cambio").disabled = !r.puede_pedir_cambio;
  $("#texto-cambio").disabled = !r.puede_pedir_cambio;
  if (!r.puede_pedir_cambio)
    $("#cambio-msg").textContent = "Ya se ha generado la revisión simulada disponible. Usa «Reiniciar demo» para repetir.";

  const aprob = versions.filter(v => v.aprobacion).map(v => v.aprobacion);
  $("#aprobaciones").textContent = aprob.length ? JSON.stringify(aprob, null, 2) : "Ninguna versión aprobada todavía.";
  $("#eventos").replaceChildren(...[...state.eventos].reverse().map(e =>
    el("li", {}, `${fmt(e.fecha)} — ${e.detalle}`)));
}

async function refresh() {
  try { render(await api("/api/pedido")); }
  catch (e) { $("#estado").textContent = e.message; }
}

$("#form-cambio").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("#cambio-msg");
  msg.className = "msg";
  try {
    const res = await api("/api/cambio", { texto: $("#texto-cambio").value });
    $("#texto-cambio").value = "";
    await refresh();
    msg.className = "msg ok";
    msg.textContent = `Nueva versión ${res.version.id} creada (SIMULADA). Queda pendiente hasta que la apruebes.`;
  } catch (err) { msg.className = "msg err"; msg.textContent = err.message; }
});

$("#btn-reset").addEventListener("click", async () => {
  if (!confirm("¿Reiniciar el pedido demo? Se borran las versiones y aprobaciones de prueba " +
               "(el registro de aprobaciones anterior se archiva en data/).")) return;
  await api("/api/reiniciar", {});
  $("#cambio-msg").textContent = "";
  await refresh();
});

window.addEventListener("resize", () => views.forEach(v => v.draw()));
refresh();
