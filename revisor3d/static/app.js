"use strict";
const $ = s => document.querySelector(s);
const APP = "0.7";           // debe coincidir con APP_VERSION en server.py
const TOUCH = matchMedia("(pointer: coarse)").matches;
const DEMO_ID = "DEMO-0001";
const COLOR_CURRENT = [0.78, 0.62, 0.46];
const COLOR_OTHER = [0.62, 0.66, 0.74];
const COLOR_OVERLAY = [0.31, 0.50, 0.82];   // la otra versión, al superponerlas

let orderId = decodeURIComponent(location.hash.slice(1)) || DEMO_ID;
let compareId = null;        // versión con la que se compara la vigente
let plateSel = {};           // placa elegida por versión de 3MF: {"v2": "1", ...}
let current = null;          // último estado del pedido recibido
let limitBytes = 50 * 1048576;
let views = [];              // recuadros activos
let overlay = false;         // superponer las dos versiones comparadas
let extraViews = false;      // mostrar también el otro perfil, arriba y abajo
let showArchived = false;
let scene = null;            // lo que se está comparando: { layers, ids }, para la pantalla completa
let lastSeen = "";           // último estado pintado, para refrescar solo si ha cambiado
let shownPlate = null;       // placa de la versión vigente que se está viendo
let renderToken = 0;         // descarta renderizados que ya no tocan
let drag = {};               // giro compartido por columna: {frente:{dYaw,pitch}, ...}

async function api(path, body) {
  const opt = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, { cache: "no-store", ...opt });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
  return data;
}

async function uploadModel(path, file, params) {
  if (!file) throw new Error("Elige un archivo STL o 3MF.");
  if (!/\.(stl|3mf)$/i.test(file.name)) throw new Error("El archivo debe ser .stl o .3mf.");
  if (file.size > limitBytes)
    throw new Error(`El archivo ocupa ${(file.size / 1048576).toFixed(1)} MB; el límite es ${(limitBytes / 1048576).toFixed(0)} MB.`);
  if (file.size === 0) throw new Error("El archivo está vacío.");
  const qs = new URLSearchParams({ nombre: file.name, ...params });
  const r = await fetch(`${path}?${qs}`, {
    method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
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

const fmt = iso => new Date(iso).toLocaleString("es-ES");
const kb = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1024).toFixed(0)} KB`;
const is3mf = v => v.tipo_archivo === "3mf";
const usablePlates = v => (v.placas || []).filter(p => !p.error);
const mm = a => a.map(d => d.toFixed(1)).join(" × ");

const approvalsOf = v => v.aprobaciones_placas || {};
const skippedOf = v => v.placas_excluidas || {};
const isDone = (v, p) => p.id in approvalsOf(v) || p.id in skippedOf(v);
const plural = n => `${n} placa${n === 1 ? "" : "s"}`;
const pendingPlates = v => usablePlates(v).filter(p => !isDone(v, p));

// Placa que se muestra de cada versión: la elegida, la misma que la vigente, la primera pendiente o la primera.
function plateOf(v, prefer) {
  if (!is3mf(v)) return null;
  const ok = usablePlates(v);
  const pick = id => ok.find(p => p.id === id);
  return pick(plateSel[v.id]) || pick(prefer) || pendingPlates(v)[0] || ok[0] || null;
}

function meshUrl(orderId, v, plate) {
  const base = `/modelos/${encodeURIComponent(orderId)}/${v.id}`;
  return plate ? `${base}/placa-${plate.id}.bin?h=${plate.sha256_vista.slice(0, 16)}`
               : `${base}.stl?h=${v.sha256.slice(0, 16)}`;
}

function setMsg(sel, text, kind) {
  const m = $(sel);
  m.className = `msg ${kind || ""}`;
  m.textContent = text || "";
}

function attachDrag(canvas, viewName) {
  let start = null;
  // Con el dedo: de lado gira, arriba y abajo desplaza la página, y un toque amplía.
  canvas.addEventListener("click", e => { if (e.pointerType === "touch") openFull(viewName); });
  canvas.addEventListener("pointerdown", e => {
    start = { x: e.clientX, y: e.clientY, touch: e.pointerType === "touch", ...(drag[viewName] || { dYaw: 0, pitch: 0 }) };
    if (!start.touch) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    if (!start) return;
    const dYaw = start.dYaw + (e.clientX - start.x) * 0.01;
    const pitch = Math.max(-1.2, Math.min(1.2, start.pitch + (start.touch ? 0 : (e.clientY - start.y) * 0.01)));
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

async function approve(v, plate) {
  const ok = confirm(`Vas a aprobar la versión ${v.id} del pedido ${current.order.id}.\n\n` +
    `Archivo: ${v.nombre_original || v.archivo}\nSHA-256: ${v.sha256}\n` +
    (plate ? `Placa: ${plate.nombre} (${plate.objetos.join(", ")})\n` : "") +
    ((v.notas || []).length ? `\nOJO: esta versión tiene cambios pedidos: ${v.notas.map(n => `«${n.texto}»`).join(", ")}\n` : "") +
    (v.simulada ? "\nATENCIÓN: es una versión SIMULADA de ejemplo.\n" : "") + "\n¿Confirmas?");
  if (!ok) return;
  try {
    await api(`/api/pedidos/${encodeURIComponent(current.order.id)}/aprobar`,
      { version: v.id, sha256: v.sha256, ...(plate ? { placa: plate.id } : {}) });
    delete plateSel[v.id];           // pasa sola a la siguiente placa pendiente
  } catch (e) { alert(e.message); }
  await refresh();
}

async function approveAll(v) {
  const todo = pendingPlates(v);
  if (!confirm(`Vas a aprobar ${todo.length} placas de la versión ${v.id}:\n\n` +
    todo.map(p => `• ${p.nombre}: ${p.objetos.join(", ")}`).join("\n") +
    `\n\nSHA-256: ${v.sha256}\n\nComprueba antes que las has revisado todas. ¿Confirmas?`)) return;
  try {
    for (const p of todo)
      await api(`/api/pedidos/${encodeURIComponent(current.order.id)}/aprobar`, { version: v.id, sha256: v.sha256, placa: p.id });
  } catch (e) { alert(e.message); }
  await refresh();
}

function selectPlate(v, id) {
  plateSel = { ...(v.id === current.resumen.version_vigente ? {} : plateSel), [v.id]: id };
  renderVersions(current);
}

// Acciones sobre el pedido actual: muestran el error y recargan siempre el estado real.
async function act(action, body) {
  try { await api(`/api/pedidos/${encodeURIComponent(current.order.id)}/${action}`, body); }
  catch (e) { alert(e.message); }
  await refresh();
}

function withdraw(v, plate) {
  const reason = prompt(`Vas a retirar la aprobación de ${v.id}${plate ? ` · ${plate.nombre}` : ""}. El pedido volverá a «Pendiente» y ` +
    "el registro conservará las dos anotaciones.\n\nMotivo (opcional):", "");
  if (reason !== null) act("retirar", { version: v.id, sha256: v.sha256, motivo: reason, ...(plate ? { placa: plate.id } : {}) });
}

function plateBlock(v, plate) {
  if (!is3mf(v)) return [];
  const info = v.modelo_3mf || {};
  const out = [el("div", { class: "hash" }, ["3MF", info.aplicacion, `unidad: ${info.unidad}`,
    `${info.placas} placa${info.placas === 1 ? "" : "s"}`, kb(v.tamano_bytes)].filter(Boolean).join(" · "))];
  const sel = el("select", { "aria-label": `Placa de ${v.id}`, onchange: e => selectPlate(v, e.target.value) });
  for (const p of v.placas) {
    const o = el("option", { value: p.id },
      `${p.nombre}${p.objetos.length ? ` — ${p.objetos.join(", ")}` : ""}${p.error ? " (sin geometría)" : p.id in approvalsOf(v) ? " ✓" : p.id in skippedOf(v) ? " (no se fabrica)" : ""}`);
    if (p.error) o.disabled = true;
    if (plate && p.id === plate.id) o.selected = true;
    sel.append(o);
  }
  out.push(el("div", { class: "placa-row" }, el("label", {}, "Placa a revisar ", sel)));
  if (plate) {
    out.push(el("div", { class: "hash" },
      `${mm(plate.dimensiones_mm)} mm (X × Y × Z) · posición en el proyecto: de (${mm(plate.caja_min)}) a ` +
      `(${mm(plate.caja_max)}) mm · ${plate.triangulos.toLocaleString("es-ES")} triángulos` +
      (plate.piezas_omitidas ? ` · ${plate.piezas_omitidas} pieza(s) que no se imprimen omitida(s)` : "")));
    if (plate.aviso) out.push(el("div", { class: "aviso-unid" }, plate.aviso));
  }
  const bad = v.placas.filter(p => p.error);
  if (bad.length) out.push(el("ul", { class: "placas-error" },
    ...bad.map(p => el("li", {}, `${p.nombre}: ${p.error}`))));
  return out;
}

function versionCard(v, isLatest, plate) {
  const tags = el("div", { class: "tags" });
  if (isLatest) tags.append(el("span", { class: "tag cur" }, "Vigente"));
  tags.append(v.aprobacion
    ? el("span", { class: "tag ok" }, `Aprobada ${fmt(v.aprobacion.aprobada_en)}` +
        (is3mf(v) ? ` · ${plural(Object.keys(approvalsOf(v)).length)}` : ""))
    : Object.keys(approvalsOf(v)).length
      ? el("span", { class: "tag pend" }, `${Object.keys(approvalsOf(v)).length} de ${usablePlates(v).length - Object.keys(skippedOf(v)).length} placas aprobadas`)
    : el("span", { class: "tag pend" }, isLatest ? "Pendiente de aprobación" : "No aprobada"));
  if (v.simulada) tags.append(el("span", { class: "tag sim" }, "CAMBIO SIMULADO"));
  tags.append(el("span", { class: "tag" }, is3mf(v) ? "3MF" : "STL"));

  const action = el("div", { class: "acciones" });
  if (isLatest) {
    const many = usablePlates(v).length > 1;
    const done = plate ? plate.id in approvalsOf(v) : !!v.aprobacion;
    const skipped = plate && plate.id in skippedOf(v);
    const name = many ? `${v.id} · ${plate.nombre}` : v.id;
    if (!skipped) {
      const btn = el("button", { class: "aprobar", onclick: () => approve(v, plate) }, done ? `${name} aprobada ✓` : `Aprobar ${name}`);
      if (done || (is3mf(v) && !plate)) btn.disabled = true;
      action.append(btn);
    }
    if (done) action.append(el("button", { class: "secondary", onclick: () => withdraw(v, plate) }, "Retirar aprobación"));
    else if (many) action.append(el("button", { class: "secondary",
      onclick: () => act("excluir", { version: v.id, sha256: v.sha256, placa: plate.id, excluir: !skipped }) },
      skipped ? `Volver a incluir ${plate.nombre}` : "Esta placa no se fabrica"));
  }
  action.append(el("a", { class: "descargar", href: `/archivos/${encodeURIComponent(current.order.id)}/${v.id}` },
    "Descargar original"));

  const stl = v.stl || {};
  const dims = stl.dimensiones_mm ? `${stl.dimensiones_mm.map(d => d.toFixed(1)).join(" × ")} mm (X × Y × Z)` : "";
  const title = v.simulada ? "segunda versión de ejemplo" : (v.nombre_original || v.archivo);
  const card = el("section", { class: "card version", "data-version": v.id },
    el("div", { class: "version-head" },
      el("div", {},
        el("h3", {}, `Versión ${v.id} — ${title}`),
        el("div", { class: "muted" }, `${v.origen} · ${fmt(v.creada)}`),
        tags),
      action),
    v.simulada ? el("div", { class: "aviso-sim" },
      `Cambio solicitado: «${v.cambio_solicitado}». SIMULADO: no se ha procesado con ninguna IA ni servicio; ` +
      "se muestra un modelo de ejemplo pregenerado (nariz más corta y recta) para probar el flujo.") : null,
    !v.simulada && v.cambio_solicitado ? el("div", { class: "muted" }, `Qué cambia: ${v.cambio_solicitado}`) : null,
    (v.notas || []).length ? el("div", { class: "notas" }, el("strong", {}, `Cambios pedidos en ${v.id}:`),
      el("ul", {}, ...v.notas.map(n => el("li", {}, `${n.placa ? `${n.placa}: ` : ""}${n.texto} (${fmt(n.fecha)})`)))) : null,
    stl.aviso ? el("div", { class: "aviso-unid" }, stl.aviso) : null,
    is3mf(v) ? null : el("div", { class: "hash" },
      [dims, stl.formato && `STL ${stl.formato}`, stl.triangulos && `${stl.triangulos.toLocaleString("es-ES")} triángulos`,
       kb(v.tamano_bytes)].filter(Boolean).join(" · ")),
    ...plateBlock(v, plate),
    el("div", { class: "hash" }, `Archivo interno ${v.archivo} · SHA-256 del archivo original ${v.sha256}`));
  const grid = el("div", { class: "vistas" });
  card.append(grid);
  return { card, grid };
}

// Miniaturas de todas las placas de la versión vigente. Se cargan de una en una y solo se conserva
// la imagen, para que un proyecto con muchas placas no llene la memoria de la gráfica.
const thumbs = new Map();    // clave -> canvas ya dibujado
function platesPanel(state, v, plate, other) {
  if ((v.placas || []).length < 2) return null;
  const todo = pendingPlates(v);
  const grid = el("div", { class: "placas" });
  const jobs = [];
  for (const p of v.placas) {
    const twin = !p.error && other && (other.placas || []).find(q => q.sha256_vista === p.sha256_vista);
    const [cls, text] = p.error ? ["pend", "Sin geometría"] : p.id in approvalsOf(v) ? ["ok", "Aprobada ✓"]
      : p.id in skippedOf(v) ? ["", "No se fabrica"] : ["pend", "Pendiente"];
    const pic = el("div", { class: "miniatura" });
    const btn = el("button", { class: `placa${plate && p.id === plate.id ? " elegida" : ""}`, type: "button",
      title: p.error || p.objetos.join(", "), "aria-pressed": String(!!plate && p.id === plate.id),
      onclick: () => selectPlate(v, p.id) }, pic, el("strong", {}, p.nombre),
      el("span", { class: "piezas" }, p.error || p.objetos.join(", ")), el("span", { class: `tag ${cls}` }, text),
      twin ? el("span", { class: "tag" }, `Igual que en ${other.id}`) : null);
    if (p.error) btn.disabled = true;
    else jobs.push({ pic, url: meshUrl(state.order.id, v, p), turn: state.order.giro_frente || 0 });
    grid.append(btn);
  }
  const head = el("div", { class: "version-head" }, el("h3", {}, `Todas las placas de ${v.id}`));
  if (todo.length > 1) head.append(el("button", { class: "aprobar", onclick: () => approveAll(v) }, `Aprobar las ${todo.length} pendientes`));
  const card = el("section", { class: "card", id: "placas-card" }, head,
    el("p", { class: "muted" }, "Pulsa una para revisarla abajo. La versión queda aprobada cuando lo estén todas las que se fabrican. " +
      "Cada miniatura se ajusta a su recuadro: aquí los tamaños no son comparables."), grid);
  return { card, jobs };
}

async function drawThumbs(jobs, token, keep) {
  if (thumbs.size > 200) thumbs.clear();
  for (const { pic, url, turn } of jobs) {
    const key = `${url}|${turn}`;
    if (!thumbs.has(key)) {
      try {
        const mesh = await Viewer.loadMesh(url);
        if (token !== renderToken) return;
        const canvas = el("canvas", { "aria-hidden": "true" });
        pic.replaceChildren(canvas);
        // En diagonal ocupa más que de frente: se ajusta a la diagonal para que nunca se recorte.
        const frame = Viewer.commonFrame([mesh]).views[0];
        frame.scale = frame.depth;
        new Viewer.ModelView(canvas, [{ mesh, frame, color: COLOR_CURRENT }], "mini", turn).draw();
        thumbs.set(key, canvas);
        Viewer.keepOnly(keep);
      } catch (err) {
        if (token !== renderToken) return;
        pic.textContent = err.message;
        continue;
      }
    }
    pic.replaceChildren(thumbs.get(key));
  }
}

function setFront(viewName) {
  const turn = viewName ? Math.round(Viewer.VIEWS[viewName].yaw * 180 / Math.PI) : -(current.order.giro_frente || 0);
  drag = {};
  return act("ajustes", { giro_frente: ((current.order.giro_frente || 0) + turn) % 360 });
}

// Rejilla de recuadros para una versión (o para las dos superpuestas).
function fillGrid(grid, layers, caption) {
  for (const [name, info] of Object.entries(Viewer.VIEWS)) {
    if (info.hidden || (info.extra && !extraViews)) continue;
    const label = el("div", { class: "lbl" }, el("span", {}, `${info.label} · ${caption}`));
    if (["perfil", "espalda", "perfil2"].includes(name))
      label.append(el("button", { class: "link", title: "Usar este lado como frente en todo el pedido",
        onclick: () => setFront(name) }, "Usar como frente"));
    label.append(el("button", { class: "link ampliar", "aria-label": `Ampliar ${info.label}`,
      onclick: () => openFull(name) }, "Ampliar"));
    const canvas = el("canvas", { "aria-label": `${info.label} de ${caption}` });
    grid.append(el("div", { class: "vista" }, canvas, label));
    const view = new Viewer.ModelView(canvas, layers, name, current.order.giro_frente || 0);
    views.push(view);
    attachDrag(canvas, name);
    const d = drag[name] || { dYaw: 0, pitch: 0 };
    view.setDelta(d.dYaw, d.pitch);
  }
}

// ---- Pantalla completa: un dedo gira, dos amplían y desplazan; se cambia de versión sin salir.
let full = null;
function openFull(viewName) {
  if (!scene) return;
  const { layers, ids } = scene;
  const canvas = $("#full-canvas");
  const solo = i => [{ ...layers[i], color: i ? COLOR_OTHER : COLOR_CURRENT }];
  const modes = ids.map((id, i) => [id, solo(i)]);
  if (ids.length > 1) modes.push(["Las dos", layers.map((l, i) => ({ ...l, color: i ? COLOR_OVERLAY : COLOR_CURRENT }))]);
  let mode = overlay && ids.length > 1 ? 2 : 0;
  const show = (name, keep) => {
    const old = full;
    full = new Viewer.ModelView(canvas, modes[mode][1], name, current.order.giro_frente || 0);
    if (keep && old) Object.assign(full, { dYaw: old.dYaw, dPitch: old.dPitch, zoom: old.zoom, pan: old.pan });
    $("#full-versiones").replaceChildren(...(modes.length > 1 ? modes.map(([label], i) =>
      el("button", { type: "button", "aria-pressed": String(i === mode), onclick: () => { mode = i; show(full.viewName, true); } }, label)) : []));
    $("#full-vistas").replaceChildren(...Object.entries(Viewer.VIEWS).filter(([, v]) => !v.hidden).map(([key, v]) =>
      el("button", { type: "button", "aria-pressed": String(key === name), onclick: () => show(key) }, v.label)));
    full.request();
  };
  $("#full").showModal();
  show(viewName);
}

{
  const canvas = $("#full-canvas"), fingers = new Map();
  let moved = 0, lastTap = 0;
  const unit = () => 2 / canvas.clientHeight;
  const zoomBy = k => { full.zoom = Math.max(0.5, Math.min(20, full.zoom * k)); };
  const reset = () => { Object.assign(full, { dYaw: 0, dPitch: 0, zoom: 1, pan: [0, 0] }); full.request(); };
  canvas.addEventListener("pointerdown", e => {
    if (!fingers.size) moved = 0;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    const was = fingers.get(e.pointerId);
    if (!was || !full) return;
    const now = [e.clientX, e.clientY], dx = now[0] - was[0], dy = now[1] - was[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (fingers.size === 1) {
      full.dYaw += dx * 0.01;
      full.dPitch = Math.max(-1.6, Math.min(1.6, full.dPitch + dy * 0.01));
    } else {
      const other = [...fingers].find(([id]) => id !== e.pointerId)[1];
      const far = p => Math.hypot(p[0] - other[0], p[1] - other[1]) || 1;
      const k = far(now) / far(was), before = full.zoom;
      zoomBy(k);
      const real = full.zoom / before;
      full.pan = [full.pan[0] * real + dx / 2 * unit(), full.pan[1] * real - dy / 2 * unit()];
    }
    fingers.set(e.pointerId, now);
    full.request();
  });
  const up = e => {
    fingers.delete(e.pointerId);
    if (e.type !== "pointerup" || fingers.size || moved > 8) return;
    if (e.timeStamp - lastTap < 350) { reset(); lastTap = 0; } else lastTap = e.timeStamp;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015)); full.request(); }, { passive: false });
  $("#full-cerrar").addEventListener("click", () => $("#full").close());
  $("#full").addEventListener("close", () => { full = null; fingers.clear(); });
}

async function renderVersions(state) {
  scene = null;
  if ($("#full").open) $("#full").close();
  const token = ++renderToken;
  views = [];
  const versions = state.versions;
  const latest = versions[versions.length - 1];
  if (!compareId || compareId === latest.id || !versions.some(v => v.id === compareId))
    compareId = versions.length > 1 ? versions[versions.length - 2].id : null;
  const shown = [latest, ...versions.filter(v => v.id === compareId)];
  const latestPlate = shownPlate = plateOf(latest);
  const plates = shown.map((v, i) => i === 0 ? latestPlate : plateOf(v, latestPlate && latestPlate.id));

  // Barra de comparación
  $("#comparar-bar").hidden = versions.length < 2;
  $("#cmp-vigente").textContent = latest.id + (latestPlate && latest.placas.length > 1 ? ` (${latestPlate.nombre})` : "");
  $("#sel-comparar").replaceChildren(...versions.slice(0, -1).reverse().map(v =>
    el("option", { value: v.id, ...(v.id === compareId ? { selected: "" } : {}) },
      `${v.id}${v.aprobacion ? " (aprobada)" : ""} — ${v.nombre_original || v.archivo}`)));
  $("#cmp-escala").textContent = "";
  $("#btn-frente").hidden = !state.order.giro_frente;

  const cont = $("#versiones");
  const cards = shown.map((v, i) => versionCard(v, i === 0, plates[i]));
  const loading = el("div", { class: "msg", role: "status" }, "Cargando el modelo…");
  const panel = platesPanel(state, latest, latestPlate, shown[1]);
  cont.replaceChildren(...(panel ? [panel.card] : []), loading, ...cards.map(c => c.card));

  try {
    const urls = shown.map((v, i) => {
      if (is3mf(v) && !plates[i]) throw new Error(`La versión ${v.id} no tiene ninguna placa con geometría para mostrar.`);
      return meshUrl(state.order.id, v, plates[i]);
    });
    Viewer.keepOnly(urls);
    const meshes = await Promise.all(urls.map(Viewer.loadMesh));
    if (token !== renderToken) return;

    // Mismo encuadre (mm por píxel) para todas las versiones mostradas.
    const frame = Viewer.commonFrame(meshes);
    const layers = meshes.map((mesh, i) => ({ mesh, frame: frame.views[i], color: !i ? COLOR_CURRENT : overlay ? COLOR_OVERLAY : COLOR_OTHER }));
    scene = { layers, ids: shown.map(v => v.id) };
    const size = `${frame.visibleMm.toFixed(0)} mm`;
    if (shown.length > 1)
      $("#cmp-escala").textContent = `Misma escala: alto del recuadro ≈ ${size}` +
        (frame.separated ? " (están en zonas distintas del proyecto: cada una se centra en su modelo)" : "");
    if (overlay && shown.length > 1) {
      const grid = el("div", { class: "vistas" });
      loading.before(el("section", { class: "card", id: "superpuestas" },
        el("h3", {}, `${latest.id} y ${compareId} superpuestas`),
        el("div", { class: "leyenda" }, el("span", { class: "muestra vigente" }), `${latest.id} (vigente)`,
          el("span", { class: "muestra otra" }), `${compareId}: asoma solo donde sobresale`), grid));
      cards.forEach(c => c.grid.remove());
      fillGrid(grid, layers, `${latest.id} + ${compareId}`);
    } else {
      cards.forEach((c, i) => fillGrid(c.grid, [layers[i]], shown[i].id));
    }
    loading.className = "hint";
    loading.textContent = `Recuadro ≈ ${size} de alto. ${TOUCH
      ? "Toca una vista para ampliarla; desliza de lado para girarla." : "Arrastra para girar (las vistas iguales giran juntas). Doble clic: vista fija."}`;
    if (panel) await drawThumbs(panel.jobs, token, urls);
  } catch (err) {
    if (token !== renderToken) return;
    cards.forEach(c => c.grid.remove());
    loading.className = "msg err";
    loading.textContent = err.message;
  }
}

function render(state) {
  lastSeen = JSON.stringify(state);
  current = state;
  const o = state.order, r = state.resumen;
  const demo = o.tipo === "demo";
  $("#pedido-tipo").replaceChildren(
    el("span", { class: `tag ${demo ? "demo" : "real"}` }, demo ? "DEMO · pedido ficticio" : "Pedido real"),
    o.archivado ? el("span", { class: "tag" }, "Archivado") : "");
  $("#pedido-id").textContent = o.id;
  $("#pedido-datos").textContent = demo
    ? `${o.cliente} · ${o.referencia}. ${o.descripcion} ${o.nota}`
    : [o.referencia, o.cliente && `Cliente: ${o.cliente}`, o.creado && `Creado ${fmt(o.creado)}`].filter(Boolean).join(" · ");
  const est = $("#estado");
  est.className = `estado ${r.estado}`;
  est.textContent = r.texto_estado;

  $("#cambio-card").hidden = !demo;
  $("#btn-reset").hidden = !demo;
  $("#revision-card").hidden = !r.puede_subir_revision;
  $("#nota-form").hidden = !r.puede_anotar;
  $("#btn-archivar").hidden = demo;
  $("#btn-archivar").textContent = o.archivado ? "Recuperar del archivo" : "Archivar pedido";
  $("#btn-cambio").disabled = !r.puede_pedir_cambio;
  $("#texto-cambio").disabled = !r.puede_pedir_cambio;
  if (demo && !r.puede_pedir_cambio)
    setMsg("#cambio-msg", "Ya se ha generado la revisión simulada disponible. Usa «Reiniciar demo» para repetir.");

  $("#ruta-datos").textContent = `Se guarda al aprobar o retirar una aprobación, en ${demo ? "data/demo/" : `data/pedidos/${o.id}/`}` +
    "state.json y aprobaciones.jsonl (este último solo se amplía).";
  const aprob = state.versions.flatMap(v => [...(v.aprobaciones_retiradas || []), ...Object.values(skippedOf(v)),
    ...(is3mf(v) ? Object.values(approvalsOf(v)) : v.aprobacion ? [v.aprobacion] : [])]);
  $("#aprobaciones").textContent = aprob.length ? JSON.stringify(aprob, null, 2) : "Ninguna versión aprobada todavía.";
  $("#eventos").replaceChildren(...[...state.eventos].reverse().map(e =>
    el("li", {}, `${fmt(e.fecha)} — ${e.detalle}`)));
  return renderVersions(state);
}

async function loadOrders() {
  const data = await api("/api/pedidos");
  if (data.app !== APP) throw new Error(!data.app || data.app < APP
    ? "En el servidor sigue abierto un Revisor antiguo. Vuelve a lanzar el comando de actualización."
    : "El Revisor se ha actualizado: recarga esta página con Ctrl+F5.");
  limitBytes = data.limite_bytes;
  $("#limite").textContent = `STL (binario o ASCII) o 3MF de Bambu Studio u otro laminador, máximo ` +
    `${(limitBytes / 1048576).toFixed(0)} MB, sin máximo de triángulos. ` +
    "Se respetan unidades, posición y orientación del archivo: Z arriba y el frente mirando a −Y, como en Bambu Studio.";
  if (!data.pedidos.some(p => p.id === orderId)) orderId = DEMO_ID;
  const archived = data.pedidos.filter(p => p.archivado).length;
  $("#ver-archivados").hidden = !archived;
  $("#ver-archivados").textContent = showArchived ? "Ocultar archivados" : `Ver archivados (${archived})`;
  $("#sel-pedido").replaceChildren(...data.pedidos.filter(p => !p.archivado || showArchived || p.id === orderId).map(p =>
    el("option", { value: p.id, ...(p.id === orderId ? { selected: "" } : {}) },
      `${p.id} · ${p.tipo === "demo" ? "DEMO" : p.referencia} · ${p.version_vigente} ` +
      `${p.cambios_pedidos ? "cambios pedidos" : p.estado}${p.archivado ? " · archivado" : ""}`)));
}

async function refresh() {
  try {
    await loadOrders();
    await render(await api(`/api/pedidos/${encodeURIComponent(orderId)}`));
  } catch (e) {
    $("#estado").className = "estado pendiente";
    $("#estado").textContent = e instanceof TypeError
      ? "No hay conexión con el servidor. Comprueba que Tailscale está activado en este dispositivo y recarga." : e.message;
  }
}

function selectOrder(id) {
  orderId = id;
  compareId = null;
  plateSel = {};
  drag = {};
  history.replaceState(null, "", `#${encodeURIComponent(id)}`);
  ["#cambio-msg", "#revision-msg", "#nota-msg"].forEach(s => setMsg(s, ""));
  return refresh();
}

$("#sel-pedido").addEventListener("change", e => selectOrder(e.target.value));
$("#sel-comparar").addEventListener("change", e => { compareId = e.target.value; renderVersions(current); });

$("#form-nuevo").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#btn-nuevo");
  btn.disabled = true;
  setMsg("#nuevo-msg", "Subiendo y preparando el archivo… Un modelo muy detallado puede tardar unos segundos.");
  try {
    const res = await uploadModel("/api/pedidos", $("#nuevo-file").files[0],
      { referencia: $("#nuevo-ref").value, cliente: $("#nuevo-cliente").value });
    e.target.reset();
    setMsg("#nuevo-msg", `Pedido ${res.pedido} creado con tu archivo como v1 (pendiente de aprobación).`, "ok");
    $("#nuevo-det").open = false;
    await selectOrder(res.pedido);
  } catch (err) { setMsg("#nuevo-msg", err.message, "err"); }
  finally { btn.disabled = false; }
});

$("#form-revision").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#btn-revision");
  btn.disabled = true;
  setMsg("#revision-msg", "Subiendo y preparando el archivo… Un modelo muy detallado puede tardar unos segundos.");
  try {
    const res = await uploadModel(`/api/pedidos/${encodeURIComponent(current.order.id)}/revisiones`,
      $("#rev-file").files[0], { nota: $("#rev-nota").value });
    e.target.reset();
    compareId = null;
    await refresh();
    setMsg("#nota-msg", "");
    setMsg("#revision-msg", `Revisión ${res.version.id} guardada. Queda pendiente hasta que la apruebes.`, "ok");
  } catch (err) { setMsg("#revision-msg", err.message, "err"); }
  finally { btn.disabled = false; }
});

$("#nota-form").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    const v = current.resumen.version_vigente;
    await api(`/api/pedidos/${encodeURIComponent(current.order.id)}/nota`, { version: v, texto: $("#nota-texto").value,
      ...(shownPlate ? { placa: shownPlate.id } : {}) });
    e.target.reset();
    await refresh();
    setMsg("#nota-msg", `Cambio anotado en ${v}. El modelo no se modifica solo: corrígelo y súbelo como revisión.`, "ok");
  } catch (err) { setMsg("#nota-msg", err.message, "err"); }
});

$("#chk-superponer").addEventListener("change", e => { overlay = e.target.checked; renderVersions(current); });
$("#chk-extra").addEventListener("change", e => { extraViews = e.target.checked; renderVersions(current); });
$("#btn-frente").addEventListener("click", () => setFront(null));
$("#ver-archivados").addEventListener("click", () => { showArchived = !showArchived; loadOrders(); });
$("#btn-archivar").addEventListener("click", async () => {
  const archive = !current.order.archivado;
  if (archive && !confirm(`¿Archivar ${current.order.referencia}?\n\nSale de la lista y de «2. Aprobados» en el PC. ` +
    "No se borra nada: puedes recuperarlo con «Ver archivados», debajo del selector de pedidos.")) return;
  await act("ajustes", { archivado: archive });
  if (archive) await selectOrder(DEMO_ID);
});
window.addEventListener("hashchange", () => {
  const id = decodeURIComponent(location.hash.slice(1)) || DEMO_ID;
  if (id !== orderId) selectOrder(id);
});

$("#form-cambio").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    const res = await api(`/api/pedidos/${DEMO_ID}/cambio`, { texto: $("#texto-cambio").value });
    $("#texto-cambio").value = "";
    compareId = null;
    await refresh();
    setMsg("#cambio-msg", `Nueva versión ${res.version.id} creada (SIMULADA). Queda pendiente hasta que la apruebes.`, "ok");
  } catch (err) { setMsg("#cambio-msg", err.message, "err"); }
});

$("#btn-reset").addEventListener("click", async () => {
  if (!confirm("¿Reiniciar el pedido demo? Se borran sus versiones y aprobaciones de prueba " +
               "(el registro anterior se archiva en data/demo/). Los pedidos reales no se tocan.")) return;
  await api("/api/demo/reiniciar", {});
  setMsg("#cambio-msg", "");
  compareId = null;
  await refresh();
});

window.addEventListener("resize", () => { views.forEach(v => v.request()); if (full) full.request(); });
// Al volver a la página (o a la app del iPhone), recoge lo que se haya hecho desde otro dispositivo.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !current || $("#full").open) return;
  try {
    const state = await api(`/api/pedidos/${encodeURIComponent(orderId)}`);
    if (JSON.stringify(state) !== lastSeen) await refresh();
  } catch { await refresh(); }
});
// El iPhone no reconoce la extensión .3mf y no dejaría elegir el archivo: allí se comprueba al subirlo.
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
  document.querySelectorAll("input[type=file]").forEach(i => i.removeAttribute("accept"));
Viewer.onRestore = () => { if (current) renderVersions(current); };
refresh();
