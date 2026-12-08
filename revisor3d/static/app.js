"use strict";
const $ = s => document.querySelector(s);
const DEMO_ID = "DEMO-0001";
const COLOR_CURRENT = [0.78, 0.62, 0.46];
const COLOR_OTHER = [0.62, 0.66, 0.74];

let orderId = decodeURIComponent(location.hash.slice(1)) || DEMO_ID;
let compareId = null;        // versión con la que se compara la vigente
const plateSel = {};         // placa elegida por versión de 3MF: {"v2": "1", ...}
let current = null;          // último estado del pedido recibido
let limitBytes = 50 * 1048576;
let views = [];              // StlView activos
let renderToken = 0;         // descarta renderizados que ya no tocan
const drag = {};             // giro compartido por columna: {frente:{dYaw,pitch}, ...}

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

// Placa que se muestra de cada versión: la elegida, la aprobada, la misma que la vigente o la primera.
function plateOf(v, prefer) {
  if (!is3mf(v)) return null;
  const ok = usablePlates(v);
  const pick = id => ok.find(p => p.id === id);
  return pick(plateSel[v.id]) || pick(v.aprobacion && v.aprobacion.placa && v.aprobacion.placa.id)
    || pick(prefer) || ok[0] || null;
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

async function approve(v, plate) {
  const ok = confirm(`Vas a aprobar la versión ${v.id} del pedido ${current.order.id}.\n\n` +
    `Archivo: ${v.nombre_original || v.archivo}\nSHA-256: ${v.sha256}\n` +
    (plate ? `Placa: ${plate.nombre} (${plate.objetos.join(", ")})\n` : "") +
    (v.simulada ? "\nATENCIÓN: es una versión SIMULADA de ejemplo.\n" : "") + "\n¿Confirmas?");
  if (!ok) return;
  try {
    await api(`/api/pedidos/${encodeURIComponent(current.order.id)}/aprobar`,
      { version: v.id, sha256: v.sha256, ...(plate ? { placa: plate.id } : {}) });
  } catch (e) { alert(e.message); }
  await refresh();
}

function plateBlock(v, plate) {
  if (!is3mf(v)) return [];
  const info = v.modelo_3mf || {};
  const out = [el("div", { class: "hash" }, ["3MF", info.aplicacion, `unidad: ${info.unidad}`,
    `${info.placas} placa${info.placas === 1 ? "" : "s"}`, kb(v.tamano_bytes)].filter(Boolean).join(" · "))];
  const sel = el("select", { "aria-label": `Placa de ${v.id}`, onchange: e => {
    plateSel[v.id] = e.target.value; renderVersions(current); } });
  for (const p of v.placas) {
    const o = el("option", { value: p.id },
      `${p.nombre}${p.objetos.length ? ` — ${p.objetos.join(", ")}` : ""}${p.error ? " (sin geometría)" : ""}`);
    if (p.error) o.disabled = true;
    if (plate && p.id === plate.id) o.selected = true;
    sel.append(o);
  }
  const locked = v.aprobacion && v.aprobacion.placa;
  if (locked) sel.disabled = true;
  out.push(el("div", { class: "placa-row" }, el("label", {}, "Placa a revisar ", sel),
    locked ? el("span", { class: "muted" }, " (fijada por la aprobación)") : null));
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
        (v.aprobacion.placa ? ` · ${v.aprobacion.placa.nombre}` : ""))
    : el("span", { class: "tag pend" }, isLatest ? "Pendiente de aprobación" : "No aprobada"));
  if (v.simulada) tags.append(el("span", { class: "tag sim" }, "CAMBIO SIMULADO"));
  tags.append(el("span", { class: "tag" }, is3mf(v) ? "3MF" : "STL"));

  let action = null;
  if (isLatest) {
    const label = plate && v.placas.length > 1 ? ` · ${plate.nombre}` : "";
    action = el("button", { class: "aprobar", onclick: () => approve(v, plate) },
      v.aprobacion ? `${v.id} aprobada ✓` : `Aprobar ${v.id}${label}`);
    if (v.aprobacion || (is3mf(v) && !plate)) action.disabled = true;
  }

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

function disposeViews() {
  views.forEach(v => v.dispose());
  views = [];
}

async function renderVersions(state) {
  const token = ++renderToken;
  disposeViews();
  const versions = state.versions;
  const latest = versions[versions.length - 1];
  if (!compareId || compareId === latest.id || !versions.some(v => v.id === compareId))
    compareId = versions.length > 1 ? versions[versions.length - 2].id : null;
  const shown = [latest, ...versions.filter(v => v.id === compareId)];
  const latestPlate = plateOf(latest);
  const plates = shown.map((v, i) => i === 0 ? latestPlate : plateOf(v, latestPlate && latestPlate.id));

  // Selector de comparación
  $("#comparar-bar").hidden = versions.length < 2;
  $("#cmp-vigente").textContent = latest.id;
  $("#sel-comparar").replaceChildren(...versions.slice(0, -1).reverse().map(v =>
    el("option", { value: v.id, ...(v.id === compareId ? { selected: "" } : {}) },
      `${v.id}${v.aprobacion ? " (aprobada)" : ""} — ${v.nombre_original || v.archivo}`)));
  $("#cmp-vigente").textContent = latest.id + (latestPlate && latest.placas.length > 1 ? ` (${latestPlate.nombre})` : "");

  const cont = $("#versiones");
  const cards = shown.map((v, i) => ({ v, ...versionCard(v, v.id === latest.id, plates[i]) }));
  cont.replaceChildren(...cards.map(c => c.card));

  let meshes;
  try {
    meshes = await Promise.all(shown.map((v, i) => {
      if (is3mf(v) && !plates[i]) throw new Error(`La versión ${v.id} no tiene ninguna placa con geometría para mostrar.`);
      return Viewer.loadMesh(meshUrl(state.order.id, v, plates[i]));
    }));
  } catch (err) {
    cont.append(el("div", { class: "msg err" }, err.message));
    return;
  }
  if (token !== renderToken) return;

  // Mismo encuadre (centro y mm por píxel) para todas las versiones mostradas.
  const frame = Viewer.commonFrame(meshes);
  $("#cmp-escala").textContent = shown.length > 1
    ? `· misma escala: alto del recuadro ≈ ${frame.visibleMm.toFixed(0)} mm` +
      (frame.separated ? " (están en zonas distintas del proyecto: cada vista se centra en su modelo)" : "") : "";

  cards.forEach(({ v, card, grid }, i) => {
    for (const [name, info] of Object.entries(Viewer.VIEWS)) {
      const canvas = el("canvas", { "aria-label": `${info.label} de ${v.id}` });
      grid.append(el("div", { class: "vista" }, canvas, el("div", { class: "lbl" }, `${info.label} · ${v.id}`)));
      try {
        const sv = new Viewer.StlView(canvas, meshes[i], name, i === 0 ? COLOR_CURRENT : COLOR_OTHER, frame.views[i]);
        sv.viewName = name;
        const d = drag[name];
        if (d) sv.setDelta(d.dYaw, d.pitch); else sv.draw();
        views.push(sv);
        attachDrag(canvas, name);
      } catch (err) {
        grid.replaceWith(el("div", { class: "msg err" }, err.message));
        break;
      }
    }
    card.append(el("div", { class: "hint" },
      `Recuadro ≈ ${frame.visibleMm.toFixed(0)} mm de alto, igual para las versiones comparadas. ` +
      "Arrastra para girar (las vistas iguales giran juntas). Doble clic: vista fija."));
  });
}

function render(state) {
  current = state;
  const o = state.order, r = state.resumen;
  const demo = o.tipo === "demo";
  $("#pedido-tipo").replaceChildren(
    el("span", { class: `tag ${demo ? "demo" : "real"}` }, demo ? "DEMO · pedido ficticio" : "Pedido real"));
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
  $("#btn-cambio").disabled = !r.puede_pedir_cambio;
  $("#texto-cambio").disabled = !r.puede_pedir_cambio;
  if (demo && !r.puede_pedir_cambio)
    setMsg("#cambio-msg", "Ya se ha generado la revisión simulada disponible. Usa «Reiniciar demo» para repetir.");

  $("#ruta-datos").textContent = `Se guarda al pulsar «Aprobar», en ${demo ? "data/demo/" : `data/pedidos/${o.id}/`}` +
    "state.json y aprobaciones.jsonl (este último solo se amplía).";
  const aprob = state.versions.filter(v => v.aprobacion).map(v => v.aprobacion);
  $("#aprobaciones").textContent = aprob.length ? JSON.stringify(aprob, null, 2) : "Ninguna versión aprobada todavía.";
  $("#eventos").replaceChildren(...[...state.eventos].reverse().map(e =>
    el("li", {}, `${fmt(e.fecha)} — ${e.detalle}`)));
  return renderVersions(state);
}

async function loadOrders() {
  const data = await api("/api/pedidos");
  limitBytes = data.limite_bytes;
  $("#limite").textContent = `STL (binario o ASCII) o 3MF de Bambu Studio u otro laminador, máximo ` +
    `${(limitBytes / 1048576).toFixed(0)} MB (un 3MF, hasta ${(data.limite_3mf_descomprimido / 1048576).toFixed(0)} MB descomprimido). ` +
    "Se respetan unidades, posición y orientación del archivo: Z arriba y el frente mirando a −Y, como en Bambu Studio.";
  if (!data.pedidos.some(p => p.id === orderId)) orderId = DEMO_ID;
  $("#sel-pedido").replaceChildren(...data.pedidos.map(p =>
    el("option", { value: p.id, ...(p.id === orderId ? { selected: "" } : {}) },
      `${p.id} · ${p.tipo === "demo" ? "DEMO" : p.referencia} · ${p.version_vigente} ${p.estado}`)));
}

async function refresh() {
  try {
    await loadOrders();
    await render(await api(`/api/pedidos/${encodeURIComponent(orderId)}`));
  } catch (e) { $("#estado").textContent = e.message; }
}

function selectOrder(id) {
  orderId = id;
  compareId = null;
  history.replaceState(null, "", `#${encodeURIComponent(id)}`);
  ["#cambio-msg", "#revision-msg"].forEach(s => setMsg(s, ""));
  return refresh();
}

$("#sel-pedido").addEventListener("change", e => selectOrder(e.target.value));
$("#sel-comparar").addEventListener("change", e => { compareId = e.target.value; renderVersions(current); });

$("#form-nuevo").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("#btn-nuevo");
  btn.disabled = true;
  setMsg("#nuevo-msg", "Subiendo y validando el archivo…");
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
  setMsg("#revision-msg", "Subiendo y validando el archivo…");
  try {
    const res = await uploadModel(`/api/pedidos/${encodeURIComponent(current.order.id)}/revisiones`,
      $("#rev-file").files[0], { nota: $("#rev-nota").value });
    e.target.reset();
    compareId = null;
    await refresh();
    setMsg("#revision-msg", `Revisión ${res.version.id} guardada. Queda pendiente hasta que la apruebes.`, "ok");
  } catch (err) { setMsg("#revision-msg", err.message, "err"); }
  finally { btn.disabled = false; }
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

window.addEventListener("resize", () => views.forEach(v => v.draw()));
refresh();
