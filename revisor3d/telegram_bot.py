#!/usr/bin/env python3
"""Mando del Revisor 3D por Telegram, solo para su propietario.

    python3 telegram_bot.py --configurar   # pide el token de @BotFather, te reconoce y lo deja en marcha
    python3 telegram_bot.py --estado
    python3 telegram_bot.py --quitar       # lo para y borra el token (los pedidos no se tocan)

Es un programa aparte que usa el Revisor por su API local, con las mismas reglas: se aprueba el
archivo exacto por su SHA-256 y placa por placa. No abre puertos: pregunta a Telegram si hay
mensajes. Solo atiende a la cuenta que se empareja al configurarlo; a los demás ni les contesta.

Lo que se manda a Telegram: nombres y estado de los pedidos, imágenes de las vistas y tus mensajes.
Los archivos STL y 3MF no salen del servidor (salvo los que tú envíes al chat).
"""
import argparse
import getpass
import hashlib
import html
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import instalar
import vistas
from instalar import BASE, Fallo, run

API = os.environ.get("REVISOR3D_TELEGRAM_API", "https://api.telegram.org")
CONFIG = Path.home() / ".config" / "revisor3d" / "telegram.json"
STATE = CONFIG.with_name("telegram-estado.json")
CACHE = Path.home() / ".cache" / "revisor3d"
UNIT = "revisor3d-telegram.service"
UNIT_PATH = instalar.UNIT_PATH.with_name(UNIT)
BAD_TOKEN = 78                       # código de salida: no sirve de nada reintentar
MAX_DOWNLOAD = 20 * 1024 * 1024      # lo que Telegram deja descargar a un bot
TOKEN_RE = re.compile(r"^\d{5,}:[A-Za-z0-9_-]{30,}$")
esc = html.escape


class ErrorTelegram(Exception):
    def __init__(self, text, retry=0, code=0):
        super().__init__(text)
        self.retry, self.code = retry, code


class ErrorRevisor(Exception):
    """Mensaje del Revisor apto para mostrar en el chat."""


def write_private(path, data):
    """Guarda un JSON que solo puede leer este usuario."""
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, path)


# ------------------------------------------------------------ Telegram

class Telegram:
    def __init__(self, token):
        self.token = token

    def _open(self, url, data=None, headers=None, timeout=60):
        """Los errores nunca incluyen la dirección, porque lleva el token dentro."""
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, headers or {}), timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            try:
                info = json.loads(e.read())
            except ValueError:
                info = {}
            raise ErrorTelegram(info.get("description") or f"error {e.code}",
                                (info.get("parameters") or {}).get("retry_after", 0), e.code) from None
        except OSError as e:
            raise ErrorTelegram(f"sin conexión con Telegram ({type(e).__name__})") from None

    def call(self, method, photo=None, **params):
        # getUpdates espera en Telegram `timeout` segundos: la conexión tiene que aguantar más que eso.
        patience = params.get("timeout", 0) + 60
        url = f"{API}/bot{self.token}/{method}"
        if photo is None:
            body, ctype = json.dumps(params).encode(), "application/json"
        else:
            edge = uuid.uuid4().hex
            parts = [f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n'
                     f'{v if isinstance(v, str) else json.dumps(v)}\r\n'.encode() for k, v in params.items()]
            parts.append(f'--{edge}\r\nContent-Disposition: form-data; name="photo"; filename="vistas.png"\r\n'
                         "Content-Type: image/png\r\n\r\n".encode() + photo + f"\r\n--{edge}--\r\n".encode())
            body, ctype = b"".join(parts), f"multipart/form-data; boundary={edge}"
        return json.loads(self._open(url, body, {"Content-Type": ctype}, patience))["result"]

    def download(self, file_id):
        path = self.call("getFile", file_id=file_id)["file_path"]
        return self._open(f"{API}/file/bot{self.token}/{urllib.parse.quote(path)}", timeout=180)


# ------------------------------------------------------------ Revisor (solo en esta máquina)

class Revisor:
    def __init__(self, port):
        self.base = f"http://127.0.0.1:{port}"
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def raw(self, path, data=None, ctype=None):
        headers = {"X-Revisor-Canal": "telegram", **({"Content-Type": ctype} if ctype else {})}
        try:
            with self.opener.open(urllib.request.Request(self.base + path, data, headers), timeout=600) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            try:
                raise ErrorRevisor(json.loads(e.read())["error"]) from None
            except (ValueError, KeyError):
                raise ErrorRevisor(f"El Revisor ha respondido con un error {e.code}.") from None
        except OSError:
            raise ErrorRevisor("El Revisor no responde. Puede estar reiniciándose: prueba en un minuto.") from None

    def get(self, path):
        return json.loads(self.raw(path))

    def post(self, path, body):
        return json.loads(self.raw(path, json.dumps(body).encode(), "application/json"))

    def upload(self, path, data, **query):
        return json.loads(self.raw(f"{path}?{urllib.parse.urlencode(query)}", data, "application/octet-stream"))

    def orders(self):
        return [o for o in self.get("/api/pedidos")["pedidos"] if o["tipo"] == "real" and not o["archivado"]]


def plates(v):
    return [p for p in v.get("placas") or [] if not p.get("error")]


def pending(v):
    done, skipped = v.get("aprobaciones_placas") or {}, v.get("placas_excluidas") or {}
    return [p for p in plates(v) if p["id"] not in done and p["id"] not in skipped]


# ------------------------------------------------------------ bot

class Bot:
    def __init__(self, config, telegram=None, revisor=None):
        self.cfg = config
        self.tg = telegram or Telegram(config["token"])
        self.rv = revisor or Revisor(config["port"])
        try:
            self.state = json.loads(STATE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.state = {}
        for key, empty in (("vistos", None), ("respuestas", {}), ("archivos", {}), ("offset", 0)):
            self.state.setdefault(key, empty)

    def save(self):
        for key in ("respuestas", "archivos"):       # solo hacen falta los últimos
            self.state[key] = dict(list(self.state[key].items())[-30:])
        write_private(STATE, self.state)

    def say(self, text, buttons=None, **extra):
        if buttons:
            extra["reply_markup"] = {"inline_keyboard": buttons}
        return self.tg.call("sendMessage", chat_id=self.cfg["chat_id"], text=text, parse_mode="HTML",
                            link_preview_options={"is_disabled": True}, **extra)

    @staticmethod
    def button(text, *data):
        data = ":".join(data)
        assert len(data.encode()) <= 64, data        # límite de Telegram
        return {"text": text, "callback_data": data}

    # -- imágenes

    def picture(self, state, targets):
        """PNG de una o dos (versión, placa). Se guarda para no dibujarlo dos veces."""
        oid, turn = state["order"]["id"], state["order"].get("giro_frente", 0)
        key = hashlib.sha256(json.dumps([[v["sha256"], p and p["id"], p and p["sha256_vista"]] for v, p in targets]
                                        + [turn, vistas.PANEL]).encode()).hexdigest()
        path = CACHE / f"{key}.png"
        if not path.exists():
            self.tg.call("sendChatAction", chat_id=self.cfg["chat_id"], action="upload_photo")
            meshes = []
            for v, p in targets:
                url = f"/modelos/{oid}/{v['id']}" + (f"/placa-{p['id']}.bin" if p else ".stl")
                meshes.append(vistas.leer_malla(self.rv.raw(url), is_stl=p is None))
            CACHE.mkdir(parents=True, exist_ok=True, mode=0o700)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(vistas.dibujar(meshes, turn))
            tmp.replace(path)
            for old in sorted(CACHE.glob("*.png"), key=lambda f: f.stat().st_mtime)[:-200]:
                old.unlink()
        return path.read_bytes()

    # -- mensajes

    def link(self, oid):
        return f"\n<a href=\"{esc(self.cfg['url'])}/#{oid}\">Abrir en el Revisor</a>" if self.cfg.get("url") else ""

    def show_list(self):
        orders = self.rv.orders()
        if not orders:
            return self.say("No hay pedidos. Envíame un archivo <b>.3mf</b> o <b>.stl</b> para crear uno.")
        rows = []
        for o in orders[:30]:
            mark = "✏️" if o["cambios_pedidos"] else "✅" if o["estado"] == "aprobado" else "🟡"
            rows.append([self.button(f"{mark} {o['referencia'][:40]} · {o['version_vigente']}", "o", o["id"])])
        self.say("<b>Tus pedidos</b>\n🟡 pendiente · ✏️ cambios pedidos · ✅ aprobado", rows)

    def show_order(self, oid, plate_id=None, intro=""):
        state = self.rv.get(f"/api/pedidos/{oid}")
        v = state["versions"][-1]
        many = len(plates(v)) > 1
        options = plates(v)
        plate = next((p for p in options if p["id"] == plate_id), None) or next(iter(pending(v) or options), None)
        info = plate or v.get("stl") or {}
        lines = [f"<b>{esc(state['order']['referencia'][:80])}</b> · {v['id']}"]
        if plate and many:
            status = ("aprobada ✅" if plate["id"] in v["aprobaciones_placas"] else
                      "no se fabrica" if plate["id"] in (v.get("placas_excluidas") or {}) else "pendiente")
            lines.append(f"{esc(plate['nombre'])} de {len(options)} ({status}): {esc(', '.join(plate['objetos'])[:120])}")
        lines.append(esc(state["resumen"]["texto_estado"]))
        if info.get("dimensiones_mm"):
            lines.append(" × ".join(f"{d:.1f}" for d in info["dimensiones_mm"]) + " mm (X × Y × Z)")
        for n in (v.get("notas") or [])[-3:]:
            lines.append(f"✏️ {esc(n['texto'][:120])}")
        lines.append(f"Frente · Perfil · Espalda\nSHA-256: <code>{v['sha256'][:16]}…</code>{self.link(oid)}")
        ref = (oid, v["id"], plate["id"] if plate else "", v["sha256"][:10])
        done = plate["id"] in v["aprobaciones_placas"] if plate else bool(v["aprobacion"])
        skipped = plate and plate["id"] in (v.get("placas_excluidas") or {})
        rows = []
        name = f"{v['id']} · {plate['nombre']}" if many else v["id"]
        if done:
            rows.append([self.button("Retirar aprobación", "d", *ref)])
        elif not skipped:
            rows.append([self.button(f"✅ Aprobar {name}"[:60], "a", *ref)])
        if state["resumen"]["puede_anotar"]:
            rows.append([self.button("✏️ Pedir un cambio", "n", *ref)])
        if len(state["versions"]) > 1:
            rows.append([self.button(f"🔍 Comparar con {state['versions'][-2]['id']}", "c", *ref)])
        if many:
            rows.append([self.button("Ver otra placa", "p", oid)])
        caption = (intro + "\n" if intro else "") + "\n".join(lines)
        self.tg.call("sendPhoto", photo=self.picture(state, [(v, plate)]), chat_id=str(self.cfg["chat_id"]),
                     caption=caption, parse_mode="HTML", reply_markup={"inline_keyboard": rows})

    def show_plates(self, oid):
        v = self.rv.get(f"/api/pedidos/{oid}")["versions"][-1]
        rows = []
        for p in plates(v):
            mark = "✅" if p["id"] in v["aprobaciones_placas"] else "🚫" if p["id"] in (v.get("placas_excluidas") or {}) else "🟡"
            rows.append([self.button(f"{mark} {p['nombre']}: {', '.join(p['objetos'])}"[:60], "s", oid, p["id"])])
        self.say(f"Placas de {v['id']} · 🟡 pendiente · ✅ aprobada · 🚫 no se fabrica", rows)

    def compare(self, oid, vid, plate_id):
        state = self.rv.get(f"/api/pedidos/{oid}")
        if len(state["versions"]) < 2:
            return self.say("Todavía no hay otra versión con la que comparar.")
        new, old = state["versions"][-1], state["versions"][-2]
        pick = lambda v: next((p for p in plates(v) if p["id"] == plate_id), next(iter(plates(v)), None))
        self.tg.call("sendPhoto", photo=self.picture(state, [(new, pick(new)), (old, pick(old))]),
                     chat_id=str(self.cfg["chat_id"]), parse_mode="HTML",
                     caption=f"<b>{new['id']}</b> en marrón. En azul, donde sobresalía <b>{old['id']}</b>.\n"
                             "Misma escala. Lo que la nueva añade no se marca."
                             + (f"\nPlaca: {esc(pick(new)['nombre'])}" if len(plates(new)) > 1 else ""),
                     reply_markup={"inline_keyboard": [[self.button("Volver al pedido", "o", oid)]]})

    # -- acciones

    def current(self, oid, vid, sha):
        """La versión vigente, solo si sigue siendo la del botón que se ha pulsado."""
        v = self.rv.get(f"/api/pedidos/{oid}")["versions"][-1]
        if v["id"] != vid or not v["sha256"].startswith(sha):
            raise ErrorRevisor(f"Ese botón es de {vid}, y la versión vigente ya es {v['id']}. Abre el pedido otra vez.")
        return v

    def act(self, oid, action, body):
        """Hace algo en el Revisor sin que luego me avise a mí mismo de ello."""
        before = len(self.rv.get(f"/api/pedidos/{oid}")["eventos"])
        result = self.rv.post(f"/api/pedidos/{oid}/{action}", body)
        after = len(self.rv.get(f"/api/pedidos/{oid}")["eventos"])
        if after == before + 1 and self.state["vistos"] is not None and self.state["vistos"].get(oid, before) == before:
            self.state["vistos"][oid] = after
        return result

    def on_button(self, data):
        kind, *args = data.split(":")
        if kind == "l":
            return self.show_list()
        if kind == "o":
            return self.show_order(args[0])
        if kind == "p":
            return self.show_plates(args[0])
        if kind == "s":
            return self.show_order(*args)
        if kind == "x":
            return self.say("Cancelado. No se ha cambiado nada.")
        if kind == "u":
            return self.receive(*args)
        oid, vid, plate_id, sha = args
        if kind == "c":
            return self.compare(oid, vid, plate_id)
        v = self.current(oid, vid, sha)
        plate = next((p for p in plates(v) if p["id"] == plate_id), None)
        name = f"{vid} · {plate['nombre']}" if plate and len(plates(v)) > 1 else vid
        body = {"version": vid, "sha256": v["sha256"], **({"placa": plate_id} if plate_id else {})}
        cancel = self.button("Cancelar", "x")
        if kind == "a":
            notes = "".join(f"\n⚠️ Cambio pedido: {esc(n['texto'][:200])}" for n in v.get("notas") or [])
            self.say(f"¿Apruebas <b>{esc(name)}</b> de {oid}?\nArchivo: {esc(v['nombre_original'])}\n"
                     f"SHA-256: <code>{v['sha256']}</code>{notes}",
                     [[self.button("Sí, aprobar", "A", *args), cancel]])
        elif kind == "A":
            self.act(oid, "aprobar", body)
            state = self.rv.get(f"/api/pedidos/{oid}")
            if state["resumen"]["estado"] == "aprobado":
                self.say(f"✅ {esc(state['resumen']['texto_estado'])}")
            else:
                self.show_order(oid, intro=f"✅ {esc(name)} aprobada. Siguiente:")
        elif kind == "d":
            self.say(f"¿Retiras la aprobación de <b>{esc(name)}</b> de {oid}? El pedido volverá a pendiente.",
                     [[self.button("Sí, retirar", "D", *args), cancel]])
        elif kind == "D":
            self.act(oid, "retirar", {**body, "motivo": "Retirada desde Telegram"})
            self.say(f"Aprobación de {esc(name)} retirada.", [[self.button("Ver el pedido", "o", oid)]])
        elif kind == "n":
            sent = self.say(f"Escribe qué hay que cambiar en <b>{esc(name)}</b> de {oid}, respondiendo a este mensaje.",
                            reply_markup={"force_reply": True, "input_field_placeholder": "Corrige la nariz de perfil"})
            self.state["respuestas"][str(sent["message_id"])] = args

    def on_note(self, target, text):
        oid, vid, plate_id, sha = target
        self.current(oid, vid, sha)
        self.act(oid, "nota", {"version": vid, "texto": text, **({"placa": plate_id} if plate_id else {})})
        self.say(f"✏️ Anotado en {vid}: «{esc(text[:500])}»\nEl modelo no se corrige solo: cuando lo tengas, envíame el "
                 "archivo nuevo y elige «Revisión».", [[self.button("Ver el pedido", "o", oid)]])

    def on_document(self, doc, caption):
        name = doc.get("file_name", "")
        if not re.search(r"\.(3mf|stl)$", name, re.I):
            return self.say("Solo entiendo archivos <b>.3mf</b> y <b>.stl</b>.")
        if doc.get("file_size", 0) > MAX_DOWNLOAD:
            url = self.cfg.get("url")
            return self.say(f"«{esc(name)}» ocupa {doc['file_size'] / 1048576:.0f} MB y Telegram no deja a los bots "
                            "descargar más de 20 MB. Súbelo desde el Revisor"
                            + (f": {esc(url)}" if url else "."))
        key = secrets.token_hex(4)
        self.state["archivos"][key] = {"id": doc["file_id"], "nombre": name, "texto": caption[:1000]}
        rows = [[self.button("🆕 Pedido nuevo", "u", key)]]
        rows += [[self.button(f"Revisión de {o['referencia'][:40]}", "u", key, o["id"])] for o in self.rv.orders()[:8]]
        self.say(f"¿Qué hago con «{esc(name)}»?", rows + [[self.button("Cancelar", "x")]])

    def receive(self, key, oid=None):
        f = self.state["archivos"].pop(key, None)
        if not f:
            return self.say("Ese archivo ya se ha usado o es muy antiguo. Envíamelo otra vez.")
        self.say("Descargando y preparando el archivo…")
        try:
            data = self.tg.download(f["id"])
            before = self.state["vistos"]
            if oid:
                r = self.rv.upload(f"/api/pedidos/{oid}/revisiones", data, nombre=f["nombre"], nota=f["texto"])
                intro = f"Revisión {r['version']['id']} guardada. Queda pendiente."
            else:
                r = self.rv.upload("/api/pedidos", data, nombre=f["nombre"], referencia=f["texto"][:120])
                oid, intro = r["pedido"], "Pedido creado."
        except (ErrorRevisor, ErrorTelegram):
            self.state["archivos"][key] = f          # se puede volver a intentar
            raise
        if before is not None:
            before[oid] = len(self.rv.get(f"/api/pedidos/{oid}")["eventos"])
        self.show_order(oid, intro=intro)

    HELP = ("<b>Mando del Revisor 3D</b>\n\n/pedidos — ver tus pedidos, revisarlos y aprobar\n/ayuda — este mensaje\n\n"
            "Envíame un <b>.3mf</b> o <b>.stl</b> (hasta 20 MB) para crear un pedido o subir una revisión. Lo que "
            "escribas junto al archivo será la referencia o la nota.\n\nTe avisaré cuando haya novedades.")

    def handle(self, update):
        query = update.get("callback_query")
        msg = update.get("message") or (query or {}).get("message") or {}
        sender = (query or msg).get("from") or {}
        # Solo el propietario, y solo en el chat privado con él.
        if sender.get("id") != self.cfg["user_id"] or (msg.get("chat") or {}).get("id") != self.cfg["chat_id"]:
            return
        try:
            if query:
                try:
                    self.tg.call("answerCallbackQuery", callback_query_id=query["id"])
                except ErrorTelegram:
                    pass                               # caducó: el botón se atiende igual
                return self.on_button(query.get("data", ""))
            if "document" in msg:
                return self.on_document(msg["document"], msg.get("caption", ""))
            text = (msg.get("text") or "").strip()
            target = self.state["respuestas"].pop(str((msg.get("reply_to_message") or {}).get("message_id")), None)
            if target and text and not text.startswith("/"):
                return self.on_note(target, text[:1000])
            if text.split("@")[0].lower() in ("/pedidos", "pedidos"):
                return self.show_list()
            if text.startswith(("/start", "/ayuda")) or not text:
                return self.say(self.HELP)
            self.say("No te he entendido. Para pedir un cambio, abre el pedido y pulsa «Pedir un cambio».",
                     [[self.button("Ver pedidos", "l")]])
        except ErrorRevisor as e:
            self.say(f"⚠️ {esc(str(e))}")
        except ErrorTelegram as e:
            if e.code != 400:                          # sin conexión, token… lo resuelve run()
                raise
            print(f"Telegram ha rechazado un mensaje: {e}", flush=True)
            self.say("⚠️ Telegram no ha aceptado la respuesta. Usa el Revisor para esto.")
        except (ValueError, TypeError, KeyError, IndexError) as e:   # botón de un mensaje antiguo o dañado
            print(f"No se pudo atender el mensaje: {type(e).__name__}", flush=True)
            self.say("⚠️ No he podido hacerlo. Abre el pedido otra vez con /pedidos.")

    # -- avisos

    def notify(self):
        """Avisa de lo que se haya hecho fuera de Telegram desde la última vez."""
        orders = self.rv.orders()
        first = self.state["vistos"] is None
        seen = self.state["vistos"] = self.state["vistos"] or {}
        for o in orders:
            events = self.rv.get(f"/api/pedidos/{o['id']}")["eventos"]
            old = seen.get(o["id"], len(events) if first else 0)
            if old < len(events):
                news = events[old:]
                text = "\n".join(esc(e["detalle"][:300]) for e in news[-10:])
                try:
                    if any(e["tipo"] in ("pedido_creado", "nueva_version") for e in news):
                        self.show_order(o["id"], intro="🔔 Hay una versión nueva por revisar.")
                    else:
                        self.say(f"🔔 <b>{esc(o['referencia'][:80])}</b>\n{text}",
                                 [[self.button("Ver el pedido", "o", o["id"])]])
                except ErrorTelegram as e:
                    if e.code != 400:
                        raise                          # sin conexión: el aviso se manda más tarde
                    print(f"Aviso no enviado: {e}", flush=True)
                except (ValueError, TypeError, KeyError, IndexError) as e:
                    print(f"Aviso no enviado: {type(e).__name__}", flush=True)
            if seen.get(o["id"]) != len(events):
                seen[o["id"]] = len(events)
                self.save()

    def step(self, wait=10):
        for update in self.tg.call("getUpdates", offset=self.state["offset"], timeout=wait, limit=20,
                                   allowed_updates=["message", "callback_query"]):
            # Se apunta antes de atenderlo: si algo falla a medias, no se repite una acción.
            self.state["offset"] = update["update_id"] + 1
            self.save()
            try:
                self.handle(update)
            finally:
                self.save()
        try:
            self.notify()
        except ErrorRevisor:
            pass                                       # reiniciándose; se avisará en la próxima vuelta

    def run(self):
        print("Bot de Telegram en marcha.", flush=True)
        pause = 5
        while True:
            try:
                self.step()
                pause = 5
            except ErrorTelegram as e:
                if e.code in (401, 404):
                    print("Telegram no reconoce el token. Repite: python3 telegram_bot.py --configurar", flush=True)
                    return BAD_TOKEN
                print(f"Telegram: {e}. Reintento en {max(pause, e.retry)} s.", flush=True)
                time.sleep(max(pause, e.retry))
                pause = min(pause * 2, 300)


# ------------------------------------------------------------ configuración

def pair(tg, seconds=300):
    """Espera a que el propietario mande el código por el chat privado. Devuelve (usuario, chat, offset)."""
    code = secrets.token_hex(4).upper()
    name = tg.call("getMe")["username"]
    print(f"\nEn Telegram, abre https://t.me/{name} , pulsa INICIAR y envíale este código:\n\n    {code}\n\n"
          "Tienes 5 minutos.", flush=True)
    offset, tries, end = 0, 0, time.time() + seconds
    while time.time() < end and tries < 20:
        for u in tg.call("getUpdates", offset=offset, timeout=10, allowed_updates=["message"]):
            offset = u["update_id"] + 1
            m = u.get("message") or {}
            text = (m.get("text") or "").strip().upper()
            if (m.get("chat") or {}).get("type") != "private" or text.startswith("/"):
                continue
            tries += 1
            if secrets.compare_digest(text.encode(), code.encode()):
                return m["from"], m["chat"]["id"], offset
    raise Fallo("No ha llegado el código. Repite el comando.")


def unit_text(script="telegram_bot.py", title="Mando del Revisor 3D por Telegram"):
    quote = lambda x: '"' + str(x).replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%") + '"'
    python = instalar.shutil.which("python3") or sys.executable
    return f"""# Creado por {BASE.name}/{script}. Para quitarlo: python3 {script} --quitar
[Unit]
Description={title}
After={instalar.UNIT}

[Service]
WorkingDirectory={str(BASE).replace('%', '%%')}
ExecStart={quote(python)} {quote(BASE / script)}
Environment=PYTHONUNBUFFERED=1
Nice=10
Restart=on-failure
RestartSec=15
RestartPreventExitStatus={BAD_TOKEN}
NoNewPrivileges=yes

[Install]
WantedBy=default.target
"""


def configure(port):
    if os.geteuid() == 0:
        raise Fallo("Ejecútalo con tu usuario normal, sin sudo.")
    try:
        Revisor(port).orders()
    except ErrorRevisor:
        raise Fallo(f"El Revisor no responde en el puerto {port}. Instálalo antes: python3 instalar.py")
    print("Pega el token que te ha dado @BotFather y pulsa Intro (no se verá al pegarlo).", flush=True)
    token = getpass.getpass("Token: ").strip()
    if not TOKEN_RE.match(token):
        raise Fallo("Eso no parece un token de Telegram. Tiene esta forma: 123456789:AAE…")
    tg = Telegram(token)
    try:
        run("systemctl", "--user", "stop", UNIT, check=False)
        tg.call("deleteWebhook")
        user, chat, offset = pair(tg)
        tg.call("setMyCommands", commands=[{"command": "pedidos", "description": "Ver y revisar los pedidos"},
                                           {"command": "ayuda", "description": "Qué puedo hacer"}])
    except ErrorTelegram as e:
        raise Fallo("Telegram no reconoce ese token." if e.code in (401, 404) else f"Telegram: {e}")
    try:
        url = f"http://{instalar.identity(instalar.tailscale_json('status'))[0]}:{port}"
    except (Fallo, OSError):
        url = ""
    write_private(CONFIG, {"token": token, "user_id": user["id"], "chat_id": chat, "port": port, "url": url})
    write_private(STATE, {"offset": offset})
    UNIT_PATH.parent.mkdir(parents=True, exist_ok=True)
    UNIT_PATH.write_text(unit_text(), encoding="utf-8")
    run("systemctl", "--user", "daemon-reload")
    run("systemctl", "--user", "enable", UNIT)
    run("systemctl", "--user", "restart", UNIT)
    Bot(load_config()).say("Ya estás conectado. " + Bot.HELP)
    print(f"\nEmparejado con {user.get('first_name', '')} (cuenta {user['id']}). Solo te hará caso a ti.")
    time.sleep(2)
    return status()


def load_config():
    try:
        return json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise Fallo("Telegram no está configurado. Ejecuta: python3 telegram_bot.py --configurar")


def status():
    cfg = load_config()
    checks = [(run("systemctl", "--user", "is-active", UNIT, check=False).stdout.strip() == "active"
               and run("systemctl", "--user", "is-enabled", UNIT, check=False).stdout.strip() == "enabled",
               "El bot está en marcha y arranca solo"),
              (CONFIG.stat().st_mode & 0o077 == 0, "El token solo lo puede leer tu usuario")]
    try:
        checks.append((True, f"Telegram responde: @{Telegram(cfg['token']).call('getMe')['username']}"))
    except ErrorTelegram as e:
        checks.append((False, f"Telegram: {e}"))
    try:
        checks.append((True, f"El Revisor responde: {len(Revisor(cfg['port']).orders())} pedidos"))
    except ErrorRevisor as e:
        checks.append((False, str(e)))
    for ok, text in checks:
        print(f"  {'OK ' if ok else 'MAL'} {text}")
    return 0 if all(ok for ok, _ in checks) else 1


def remove():
    run("systemctl", "--user", "disable", "--now", UNIT, check=False)
    for path in (UNIT_PATH, CONFIG, STATE):
        path.unlink(missing_ok=True)
    run("systemctl", "--user", "daemon-reload", check=False)
    print("Bot parado y token borrado de este servidor. Para anularlo del todo, usa /revoke en @BotFather.")
    return 0


def main():
    ap = argparse.ArgumentParser(description="Mando del Revisor 3D por Telegram")
    ap.add_argument("--port", type=int, default=8093, help="Puerto local del Revisor")
    group = ap.add_mutually_exclusive_group()
    for name in ("--configurar", "--estado", "--quitar"):
        group.add_argument(name, action="store_true")
    args = ap.parse_args()
    if hasattr(os, "getuid"):
        os.environ.setdefault("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
    try:
        if args.configurar:
            return configure(args.port)
        if args.estado:
            return status()
        if args.quitar:
            return remove()
        return Bot(load_config()).run()
    except Fallo as e:
        print(f"\nNO SE HA COMPLETADO: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
