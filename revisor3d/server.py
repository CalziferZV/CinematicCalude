#!/usr/bin/env python3
"""Revisor 3D — prototipo local para revisar y aprobar figuras antes de fabricarlas.

Solo biblioteca estándar de Python 3 (sin pip, sin internet).
No se conecta a WhatsApp, Meshy, Rodin, Bambu Studio, impresoras ni a ningún
servicio externo: todo ocurre en esta máquina.

Formatos admitidos: STL (binario o ASCII) y 3MF (Bambu Studio, Orca, Prusa, genérico).

Dos tipos de pedido, con datos separados en disco:
  data/demo/                pedido ficticio DEMO-0001 (modelos de ejemplo, cambio simulado)
  data/pedidos/<id>/        pedidos reales creados subiendo un STL propio

Uso:
    python3 server.py                      # http://127.0.0.1:8080 (solo esta máquina)
    python3 server.py --max-mb 1000        # límite de tamaño por archivo subido (por defecto 500 MB)
    python3 server.py --max-3mf-mb 8192    # límite al descomprimir un 3MF (por defecto 4096 MB)
    python3 server.py --reset              # reinicia SOLO la demo (no toca pedidos reales)
"""
import argparse
import hashlib
import json
import math
import os
import re
import secrets
import shutil
import struct
import tempfile
import threading
import time
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

import laminado
import lector3mf
from laminado import ErrorLaminado
from lector3mf import Error3MF

BASE = Path(__file__).resolve().parent
STATIC = BASE / "static"
SAMPLES = BASE / "samples"
DATA = Path(os.environ.get("REVISOR3D_DATA", BASE / "data"))
DEMO_DIR = DATA / "demo"
ORDERS_DIR = DATA / "pedidos"

MAX_JSON_BODY = 16 * 1024
MAX_RESULT_BODY = 1024 * 1024
MAX_VIEW_BODY = 64 * 1024 * 1024        # trayectorias de las capas que manda el PC
MAX_DISCARD = 64 * 1024 * 1024          # cuánto se recibe, como mucho, de una subida ya rechazada
MAX_UPLOAD_BYTES = 500 * 1024 * 1024    # se puede cambiar con --max-mb
MAX_3MF_UNCOMPRESSED = 4096 * 1024 * 1024  # bytes descomprimidos de un 3MF (--max-3mf-mb)
MAX_CHANGE_TEXT = 1000
MAX_LABEL = 120

APP_VERSION = "0.8"                     # debe coincidir con APP en static/app.js
DEMO_ID = "DEMO-0001"
REAL_ID_RE = re.compile(r"^P-\d{8}-[0-9a-f]{6}$")
VERSION_ID_RE = re.compile(r"^v\d{1,4}$")
PLATE_ID_RE = re.compile(r"^\d{1,4}$")

# Pedido ficticio de demostración (datos inventados).
DEMO_ORDER = {
    "id": DEMO_ID,
    "tipo": "demo",
    "cliente": "Cliente ficticio (Ana Ejemplo)",
    "referencia": "Figura personalizada 8 cm, resina gris",
    "descripcion": "Figura estilizada con moño y peana redonda, a partir de foto de referencia.",
    "nota": "Pedido y cliente inventados para probar el flujo. No hay datos reales.",
}

# Respuestas simuladas de la demo: cada cambio pedido produce la siguiente muestra.
SIMULATED_SAMPLES = ["figura_v2.stl"]

LOCK = threading.Lock()
# Los modelos grandes se preparan de uno en uno para no duplicar el consumo de memoria.
PROCESS_LOCK = threading.Lock()

# Quién puede entrar. Desde la propia máquina (o por túnel SSH) siempre; a través de Tailscale, solo
# estas cuentas (--usuario-tailscale). RED_ABIERTA es el modo --host 0.0.0.0, sin control de acceso.
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
TAILSCALE_USERS = set()
OPEN_NETWORK = False

# Qué se sabe del PC que lamina. Solo en memoria: cambia cada pocos segundos.
LEASE_SECONDS = 90
SLICER = {"visto": 0.0, "equipo": "", "programa": ""}
LEASES = {}                             # trabajo -> (hasta cuándo se espera noticias, equipo)
STARTED = time.monotonic()

# Hacia dónde mira el modelo: grados que se giran las vistas (no cambia el archivo).
FRONT_TURNS = (0, 90, 180, 270)


class StlError(ValueError):
    """El archivo no es un STL válido (mensaje apto para mostrar al usuario)."""


# ---------------------------------------------------------------- utilidades

def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def clean_text(value, limit=MAX_LABEL):
    """Texto libre para mostrar: sin caracteres de control, recortado."""
    value = "".join(ch for ch in str(value or "") if ch.isprintable())
    return " ".join(value.split())[:limit]


def clean_filename(name):
    """Nombre original solo como dato informativo; nunca se usa como ruta."""
    name = str(name or "").replace("\\", "/").rsplit("/", 1)[-1]
    return clean_text(name, MAX_LABEL) or "sin_nombre.stl"


def atomic_write_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def atomic_write_json(path, obj):
    atomic_write_bytes(path, json.dumps(obj, ensure_ascii=False, indent=2).encode("utf-8"))


# ---------------------------------------------------------- validación STL

def _check_vertex(x, y, z, bb):
    if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
        raise StlError("El STL contiene coordenadas no numéricas (NaN o infinito).")
    if x < bb[0]: bb[0] = x
    if y < bb[1]: bb[1] = y
    if z < bb[2]: bb[2] = z
    if x > bb[3]: bb[3] = x
    if y > bb[4]: bb[4] = y
    if z > bb[5]: bb[5] = z


def _parse_binary(data):
    n = struct.unpack_from("<I", data, 80)[0]
    bb = [math.inf, math.inf, math.inf, -math.inf, -math.inf, -math.inf]
    for rec in struct.iter_unpack("<12fH", memoryview(data)[84:]):
        _check_vertex(rec[3], rec[4], rec[5], bb)
        _check_vertex(rec[6], rec[7], rec[8], bb)
        _check_vertex(rec[9], rec[10], rec[11], bb)
    return n, bb


def _parse_ascii(data):
    if not data.isascii():
        raise StlError("No es un STL válido: no cuadra como binario y contiene "
                       "caracteres que no son ASCII.")
    # Se recorre palabra a palabra: un STL ASCII grande no cabe en memoria ya troceado.
    words = (m.group().decode("ascii") for m in re.finditer(rb"\S+", data))
    if next(words, "").lower() != "solid":
        raise StlError("No es un STL válido.")
    word = next(words, None)
    while word is not None and word.lower() not in ("facet", "endsolid"):
        word = next(words, None)            # nombre del sólido (opcional)
    bb = [math.inf, math.inf, math.inf, -math.inf, -math.inf, -math.inf]
    count = 0

    def check(got, expected):
        if got is None or got.lower() != expected:
            raise StlError(f"STL ASCII mal formado: se esperaba «{expected}» y aparece "
                           f"«{(got or 'fin de archivo')[:20]}» (triángulo {count + 1}).")

    def numbers():
        try:
            return float(next(words)), float(next(words)), float(next(words))
        except StopIteration:
            raise StlError("STL ASCII cortado a mitad de un triángulo.") from None
        except ValueError:
            raise StlError(f"STL ASCII con un número no válido (triángulo {count + 1}).") from None

    while word is not None and word.lower() == "facet":
        check(next(words, None), "normal")
        numbers()
        check(next(words, None), "outer")
        check(next(words, None), "loop")
        for _ in range(3):
            check(next(words, None), "vertex")
            _check_vertex(*numbers(), bb)
        check(next(words, None), "endloop")
        check(next(words, None), "endfacet")
        count += 1
        word = next(words, None)
    check(word, "endsolid")
    return count, bb


def validate_stl(data, max_bytes=None):
    """Comprueba que `data` es un STL (binario o ASCII) usable. Devuelve un resumen."""
    max_bytes = MAX_UPLOAD_BYTES if max_bytes is None else max_bytes
    size = len(data)
    if size > max_bytes:
        raise StlError(f"El archivo ocupa {size / 1048576:.1f} MB; el límite es "
                       f"{max_bytes / 1048576:.0f} MB.")
    if size == 0:
        raise StlError("El archivo está vacío.")
    is_binary = size >= 84 and 84 + struct.unpack_from("<I", data, 80)[0] * 50 == size
    if is_binary:
        fmt = "binario"
        count, bb = _parse_binary(data)
    elif data[:5].lower() == b"solid":
        fmt = "ASCII"
        count, bb = _parse_ascii(data)
    else:
        raise StlError("No es un STL válido: el tamaño no corresponde a un STL binario "
                       "y no empieza por «solid» (ASCII).")
    if count == 0:
        raise StlError("El STL no contiene ningún triángulo.")
    dims = [bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]]
    if max(dims) <= 0:
        raise StlError("El STL no tiene volumen ni superficie (todas las coordenadas iguales).")
    info = {"formato": fmt, "triangulos": count,
            "dimensiones_mm": [round(d, 2) for d in dims],
            "caja_min": [round(v, 3) for v in bb[:3]],
            "caja_max": [round(v, 3) for v in bb[3:]]}
    if max(dims) < 2:
        info["aviso"] = "Mide menos de 2 mm: ¿está exportado en metros o centímetros?"
    elif max(dims) > 1000:
        info["aviso"] = "Mide más de 1 m: ¿está exportado en otra unidad?"
    return info


def process_model(data, original_name=""):
    """Valida un archivo subido (STL o 3MF) y prepara lo necesario para verlo.

    Devuelve {"tipo": "stl"|"3mf", "info", "placas", "mallas"}; lanza StlError/Error3MF.
    El tipo se decide por el contenido (un 3MF es un ZIP), no por la extensión.
    """
    if len(data) > MAX_UPLOAD_BYTES:
        raise StlError(f"El archivo ocupa {len(data) / 1048576:.1f} MB; el límite es "
                       f"{MAX_UPLOAD_BYTES / 1048576:.0f} MB.")
    if data[:4] in (b"PK\x03\x04", b"PK\x05\x06"):
        r = lector3mf.leer_3mf(data, MAX_3MF_UNCOMPRESSED)
        return {"tipo": "3mf", "info": r["info"], "placas": r["placas"], "mallas": r["mallas"]}
    if original_name.lower().endswith(".3mf"):
        raise Error3MF("No es un 3MF válido: un 3MF es un archivo ZIP y este no lo es.")
    return {"tipo": "stl", "info": validate_stl(data), "placas": None, "mallas": None}


# ------------------------------------------------------- almacenamiento

def is_valid_order_id(oid):
    return oid == DEMO_ID or bool(REAL_ID_RE.match(oid or ""))


def order_dir(oid):
    if oid == DEMO_ID:
        return DEMO_DIR
    if not REAL_ID_RE.match(oid or ""):
        raise ValueError("Identificador de pedido no válido")
    return ORDERS_DIR / oid


def state_path(oid):
    return order_dir(oid) / "state.json"


def versions_dir(oid):
    return order_dir(oid) / "versions"


def log_path(oid):
    return order_dir(oid) / "aprobaciones.jsonl"


def save_state(state):
    atomic_write_json(state_path(state["order"]["id"]), state)


def migrate_old_layout():
    """La primera versión guardaba la demo directamente en data/. La mueve a data/demo/."""
    old_state = DATA / "state.json"
    if not old_state.exists() or DEMO_DIR.exists():
        return
    DEMO_DIR.mkdir(parents=True)
    for p in list(DATA.iterdir()):
        if p.name == "versions" or p.name == "state.json" or p.name.startswith("aprobaciones"):
            shutil.move(str(p), str(DEMO_DIR / p.name))
    state = json.loads((DEMO_DIR / "state.json").read_text(encoding="utf-8"))
    state["order"].setdefault("tipo", "demo")
    state["order"].setdefault("referencia", state["order"].pop("producto", DEMO_ORDER["referencia"]))
    save_state(state)
    print(f"Datos de la demo movidos a {DEMO_DIR}", flush=True)


def ensure_samples():
    if not (SAMPLES / "figura_v1.stl").exists() or not (SAMPLES / "figura_v2.stl").exists():
        import generate_samples
        generate_samples.main(SAMPLES)


def add_version(state, data, parsed, *, source, simulated, change_request, original_name):
    oid = state["order"]["id"]
    number = len(state["versions"]) + 1
    vid = f"v{number}"
    kind = parsed["tipo"]
    fname = f"{vid}.{kind}"                 # nombre interno: nunca depende del usuario
    placas = None
    if kind == "3mf":
        placas = []
        for pl in parsed["placas"]:
            pl = dict(pl)
            mesh = parsed["mallas"].get(pl["id"])
            if mesh is not None:            # malla de la vista previa, derivada del 3MF
                pl["archivo_vista"] = f"{vid}.placa-{pl['id']}.bin"
                pl["sha256_vista"] = sha256_bytes(mesh)
                atomic_write_bytes(versions_dir(oid) / pl["archivo_vista"], mesh)
            placas.append(pl)
    atomic_write_bytes(versions_dir(oid) / fname, data)
    version = {
        "id": vid,
        "numero": number,
        "archivo": fname,
        "nombre_original": original_name,
        "sha256": sha256_bytes(data),
        "tamano_bytes": len(data),
        "creada": now_iso(),
        "origen": source,
        "simulada": simulated,
        "cambio_solicitado": change_request,
        "tipo_archivo": kind,
        "stl": parsed["info"] if kind == "stl" else None,
        "modelo_3mf": parsed["info"] if kind == "3mf" else None,
        "placas": placas,
        "aprobacion": None,
    }
    if kind == "3mf":
        version["aprobaciones_placas"] = {}
    state["versions"].append(version)
    return version


def reset_demo():
    ensure_samples()
    if (DEMO_DIR / "versions").exists():
        shutil.rmtree(DEMO_DIR / "versions")
    log = log_path(DEMO_ID)
    if log.exists():
        log.rename(log.with_name(f"aprobaciones-{datetime.now():%Y%m%d-%H%M%S-%f}.jsonl"))
    state = {"order": dict(DEMO_ORDER), "versions": [], "eventos": []}
    data = (SAMPLES / "figura_v1.stl").read_bytes()
    add_version(state, data, {"tipo": "stl", "info": validate_stl(data, max_bytes=len(data))},
                source="modelo de ejemplo inicial", simulated=False,
                change_request=None, original_name="figura_v1.stl")
    state["eventos"].append({"fecha": now_iso(), "tipo": "pedido_creado",
                             "detalle": "Pedido demo creado con la versión v1"})
    save_state(state)
    return state


def load_state(oid):
    """Devuelve el estado del pedido o None si no existe (la demo se crea sola)."""
    path = state_path(oid)
    if not path.exists():
        return reset_demo() if oid == DEMO_ID else None
    with open(path, encoding="utf-8") as f:
        state = json.load(f)
    for v in state["versions"]:
        # Antes cada 3MF guardaba una sola aprobación; ahora hay una por placa.
        if v.get("tipo_archivo") == "3mf" and "aprobaciones_placas" not in v:
            old = v["aprobacion"]
            v["aprobaciones_placas"] = {old["placa"]["id"]: old} if old else {}
            refresh_approval(v)
    return state


def list_orders():
    ids = [DEMO_ID]
    if ORDERS_DIR.exists():
        ids += sorted((p.name for p in ORDERS_DIR.iterdir()
                       if REAL_ID_RE.match(p.name) and (p / "state.json").exists()), reverse=True)
    out = []
    for oid in ids:
        st = load_state(oid)
        r = summarize(st)
        o = st["order"]
        out.append({"id": oid, "tipo": o["tipo"], "referencia": o.get("referencia", ""),
                    "cliente": o.get("cliente", ""), "estado": r["estado"],
                    "cambios_pedidos": r["cambios_pedidos"], "archivado": bool(o.get("archivado")),
                    "version_vigente": r["version_vigente"], "versiones": len(st["versions"])})
    return out


def usable_plates(version):
    return [p for p in version.get("placas") or [] if not p.get("error")]


def refresh_approval(version):
    """Un 3MF está aprobado cuando lo están todas sus placas, salvo las que no se fabrican."""
    done = version["aprobaciones_placas"]
    skipped = version.get("placas_excluidas") or {}
    complete = done and all(p["id"] in done or p["id"] in skipped for p in usable_plates(version))
    version["aprobacion"] = max(done.values(), key=lambda r: r["aprobada_en"]) if complete else None


def plates_summary(version):
    """« (Placa 1)», « (10 placas)»… o vacío si es un STL."""
    done = version.get("aprobaciones_placas") or {}
    if not done:
        return ""
    if len(usable_plates(version)) == 1:
        return plate_label(version["aprobacion"])
    skipped = len(version.get("placas_excluidas") or {})
    text = f"{len(done)} placa{'s' if len(done) != 1 else ''}"
    return f" ({text}{f'; {skipped} no se fabrica' + ('n' if skipped != 1 else '') if skipped else ''})"


def plate_label(approval):
    pl = approval.get("placa") if approval else None
    return f" ({pl['nombre']})" if pl else ""


def backup_manifest():
    """Archivos que hacen falta para recuperar los pedidos reales, con su huella.

    La de los modelos es la que se apuntó al recibirlos, así que no hay que releerlos."""
    files = []
    ids = sorted(p.name for p in ORDERS_DIR.iterdir() if REAL_ID_RE.match(p.name)) if ORDERS_DIR.exists() else []
    for oid in ids:
        if not state_path(oid).exists():
            continue
        for path in (state_path(oid), log_path(oid)):
            if path.exists():
                files.append((oid, path.name, sha256_file(path)))
        for v in load_state(oid)["versions"]:
            files.append((oid, f"versions/{v['archivo']}", v["sha256"]))
            files += [(oid, f"versions/{p['archivo_vista']}", p["sha256_vista"])
                      for p in v.get("placas") or [] if p.get("archivo_vista")]
            files += [(oid, f"versions/{j['vista']['archivo']}", j["vista"]["sha256"])
                      for j in laminado.jobs(v).values() if j.get("vista")]
    listing = [{"pedido": o, "archivo": a, "sha256": h} for o, a, h in files]
    return {"huella": sha256_bytes(json.dumps(listing).encode()), "pedidos": len({f[0] for f in files}),
            "archivos": listing}


def summarize(state):
    """Estado calculado: el pedido solo está aprobado si la ÚLTIMA versión lo está."""
    latest = state["versions"][-1]
    approved = [v for v in state["versions"] if v["aprobacion"]]
    last_approved = approved[-1] if approved else None
    if latest["aprobacion"]:
        status = "aprobado"
        text = f"Aprobado: versión {latest['id']}{plates_summary(latest)} lista para fabricar"
    else:
        status = "pendiente"
        text = f"Pendiente de aprobación: versión {latest['id']}"
        needed = [p for p in usable_plates(latest) if p["id"] not in (latest.get("placas_excluidas") or {})]
        if len(needed) > 1:
            text += f" · {len(latest['aprobaciones_placas'])} de {len(needed)} placas aprobadas"
        if last_approved:
            text += f" (la última aprobada era {last_approved['id']}, ya no es la vigente)"
    demo = state["order"]["tipo"] == "demo"
    notes = latest.get("notas") or []
    if notes and not latest["aprobacion"]:
        text = f"Cambios pedidos en {latest['id']}: falta subir la revisión"
    return {
        "estado": status,
        "cambios_pedidos": bool(notes) and not latest["aprobacion"],
        "puede_anotar": not demo and not latest["aprobacion"],
        "texto_estado": text,
        "version_vigente": latest["id"],
        "ultima_aprobada": last_approved["id"] if last_approved else None,
        "puede_pedir_cambio": demo and len(state["versions"]) - 1 < len(SIMULATED_SAMPLES),
        "puede_subir_revision": not demo,
    }


# ------------------------------------------------------------- acciones

def create_order(data, parsed, original_name, referencia, cliente):
    ORDERS_DIR.mkdir(parents=True, exist_ok=True)
    while True:
        oid = f"P-{datetime.now():%Y%m%d}-{secrets.token_hex(3)}"
        try:
            (ORDERS_DIR / oid).mkdir()
            break
        except FileExistsError:
            continue
    state = {"order": {"id": oid, "tipo": "real",
                       "referencia": referencia or original_name,
                       "cliente": cliente,
                       "creado": now_iso()},
             "versions": [], "eventos": []}
    v = add_version(state, data, parsed, source=f"{parsed['tipo'].upper()} subido por ti", simulated=False,
                    change_request=None, original_name=original_name)
    state["eventos"].append({"fecha": v["creada"], "tipo": "pedido_creado",
                             "detalle": f"Pedido creado con «{original_name}» como v1 "
                                        f"(sha256 {v['sha256'][:12]}…). Pendiente de aprobación."})
    save_state(state)
    return state


def add_revision(state, data, parsed, original_name, nota):
    if state["order"]["tipo"] == "demo":
        return HTTPStatus.CONFLICT, {
            "error": "La demo no admite archivos propios: crea un pedido nuevo con tu STL o 3MF."}
    latest = state["versions"][-1]
    digest = sha256_bytes(data)
    if digest == latest["sha256"]:
        return HTTPStatus.CONFLICT, {
            "error": f"Este archivo es idéntico (mismo SHA-256) a la versión vigente {latest['id']}."}
    laminado.cancel(state, "Hay una revisión nueva.", now_iso())
    v = add_version(state, data, parsed, source=f"Revisión {parsed['tipo'].upper()} subida por ti",
                    simulated=False,
                    change_request=nota or None, original_name=original_name)
    detail = f"Revisión «{original_name}» → {v['id']} (sha256 {v['sha256'][:12]}…). "
    if latest["aprobacion"] or latest.get("aprobaciones_placas"):
        detail += f"La aprobación de {latest['id']} deja de ser vigente. "
    state["eventos"].append({"fecha": v["creada"], "tipo": "nueva_version",
                             "detalle": detail + "Queda pendiente de aprobación."})
    save_state(state)
    return HTTPStatus.CREATED, {"ok": True, "version": v}


LOCAL_USER = "propietario (acceso local)"


def approve(state, version_id, sha256, plate_id=None, user=LOCAL_USER):
    oid = state["order"]["id"]
    latest = state["versions"][-1]
    target = next((v for v in state["versions"] if v["id"] == version_id), None)
    if target is None:
        return HTTPStatus.NOT_FOUND, {"error": f"No existe la versión {version_id}"}
    if target is not latest:
        return HTTPStatus.CONFLICT, {
            "error": f"Solo se puede aprobar la versión vigente ({latest['id']}). "
                     f"Recarga la página: hay una versión más nueva."}
    if sha256 != target["sha256"]:
        return HTTPStatus.CONFLICT, {
            "error": "La huella del archivo no coincide con la que estás viendo. Recarga la página."}
    on_disk = sha256_file(versions_dir(oid) / target["archivo"])
    if on_disk != target["sha256"]:
        return HTTPStatus.CONFLICT, {
            "error": "El archivo en disco ha cambiado desde que se creó la versión. No se aprueba."}
    plate = None
    if target.get("tipo_archivo", "stl") == "3mf":
        if not plate_id:
            return HTTPStatus.BAD_REQUEST, {"error": "Indica qué placa del 3MF apruebas."}
        plate = next((p for p in target["placas"] if p["id"] == plate_id), None)
        if plate is None:
            return HTTPStatus.NOT_FOUND, {"error": f"La versión {version_id} no tiene la placa {plate_id}."}
        if plate.get("error"):
            return HTTPStatus.CONFLICT, {"error": f"No se puede aprobar {plate['nombre']}: {plate['error']}"}
        if sha256_file(versions_dir(oid) / plate["archivo_vista"]) != plate["sha256_vista"]:
            return HTTPStatus.CONFLICT, {
                "error": "La vista previa de esa placa ha cambiado en disco. No se aprueba."}
    elif plate_id:
        return HTTPStatus.BAD_REQUEST, {"error": "Un STL no tiene placas."}
    if plate and plate["id"] in (target.get("placas_excluidas") or {}):
        return HTTPStatus.CONFLICT, {
            "error": f"{plate['nombre']} está marcada como «no se fabrica». Inclúyela antes de aprobarla."}
    done = target["aprobaciones_placas"].get(plate["id"]) if plate else target["aprobacion"]
    if done:
        return HTTPStatus.OK, {"ok": True, "ya_aprobada": True, "aprobacion": done}
    record = {
        "accion": "aprobada",
        "pedido": oid,
        "tipo_pedido": state["order"]["tipo"],
        "version": target["id"],
        "archivo": target["archivo"],
        "tipo_archivo": target.get("tipo_archivo", "stl"),
        "nombre_original": target.get("nombre_original"),
        "sha256": on_disk,
        "placa": {"id": plate["id"], "nombre": plate["nombre"], "objetos": plate["objetos"],
                  "sha256_vista": plate["sha256_vista"]} if plate else None,
        "tamano_bytes": target["tamano_bytes"],
        "simulada": target["simulada"],
        "aprobada_en": now_iso(),
        "aprobada_por": user,
    }
    if plate:
        target["aprobaciones_placas"][plate["id"]] = record
        refresh_approval(target)
    else:
        target["aprobacion"] = record
    state["eventos"].append({"fecha": record["aprobada_en"], "tipo": "aprobada",
                             "detalle": f"Versión {target['id']}{plate_label(record)} aprobada "
                                        f"(sha256 {on_disk[:12]}…)"})
    save_state(state)
    append_log(oid, record)
    return HTTPStatus.OK, {"ok": True, "aprobacion": record}


def append_log(oid, record):
    with open(log_path(oid), "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def withdraw(state, version_id, sha256, reason, plate_id=None, user=LOCAL_USER):
    """Retira la aprobación de la versión vigente (de una placa, si es un 3MF).

    El registro conserva las dos anotaciones."""
    latest = state["versions"][-1]
    if version_id != latest["id"] or sha256 != latest["sha256"]:
        return HTTPStatus.CONFLICT, {
            "error": f"Solo se puede retirar la aprobación de la versión vigente ({latest['id']}). "
                     "Recarga la página."}
    done = latest.get("aprobaciones_placas")
    if done is None:
        old = latest["aprobacion"]
    else:
        if plate_id is None and len(done) > 1:
            return HTTPStatus.BAD_REQUEST, {"error": "Indica de qué placa retiras la aprobación."}
        plate_id = plate_id or next(iter(done), None)
        old = done.get(plate_id)
    if not old:
        return HTTPStatus.CONFLICT, {"error": f"La versión {latest['id']} no está aprobada."}
    record = {"accion": "retirada", "pedido": state["order"]["id"], "version": latest["id"],
              "sha256": latest["sha256"], "placa": old.get("placa"),
              "aprobada_en": old["aprobada_en"], "retirada_en": now_iso(), "retirada_por": user, "motivo": reason or None}
    latest.setdefault("aprobaciones_retiradas", []).append(record)
    if done is None:
        latest["aprobacion"] = None
    else:
        del done[plate_id]
        refresh_approval(latest)
        laminado.cancel(state, "Se ha retirado la aprobación de la placa.", now_iso(), plate_id)
    state["eventos"].append({"fecha": record["retirada_en"], "tipo": "aprobacion_retirada",
                             "detalle": f"Aprobación de {latest['id']}{plate_label(old)} retirada"
                                        + (f": «{reason}»" if reason else "")
                                        + ". Queda pendiente de aprobación."})
    save_state(state)
    append_log(state["order"]["id"], record)
    return HTTPStatus.OK, {"ok": True}


def skip_plate(state, version_id, sha256, plate_id, skip, user=LOCAL_USER):
    """Marca que una placa de la versión vigente no se fabrica (o la vuelve a incluir)."""
    latest = state["versions"][-1]
    if version_id != latest["id"] or sha256 != latest["sha256"]:
        return HTTPStatus.CONFLICT, {"error": f"La versión vigente es {latest['id']}. Recarga la página."}
    plate = next((p for p in usable_plates(latest) if p["id"] == plate_id), None)
    if plate is None or type(skip) is not bool:
        return HTTPStatus.BAD_REQUEST, {"error": "Placa no válida"}
    if skip and plate_id in latest["aprobaciones_placas"]:
        return HTTPStatus.CONFLICT, {"error": f"{plate['nombre']} está aprobada: retira antes su aprobación."}
    skipped = latest.setdefault("placas_excluidas", {})
    if skip == (plate_id in skipped):
        return HTTPStatus.OK, {"ok": True}
    if skip and len(skipped) + 1 >= len(usable_plates(latest)):
        return HTTPStatus.CONFLICT, {"error": "Tiene que quedar al menos una placa para fabricar."}
    record = {"accion": "placa_excluida" if skip else "placa_incluida", "pedido": state["order"]["id"],
              "version": latest["id"], "sha256": latest["sha256"],
              "placa": {"id": plate["id"], "nombre": plate["nombre"]}, "fecha": now_iso(), "por": user}
    if skip:
        skipped[plate_id] = record
    else:
        del skipped[plate_id]
    refresh_approval(latest)
    state["eventos"].append({"fecha": record["fecha"], "tipo": record["accion"],
                             "detalle": f"{plate['nombre']} de {latest['id']}: "
                                        + ("no se fabrica" if skip else "vuelve a incluirse")})
    save_state(state)
    append_log(state["order"]["id"], record)
    return HTTPStatus.OK, {"ok": True}


def add_note(state, version_id, text, plate_id=None):
    """Anota un cambio que hay que hacer en la versión vigente (no modifica el modelo)."""
    latest = state["versions"][-1]
    if state["order"]["tipo"] == "demo":
        return HTTPStatus.CONFLICT, {"error": "En la demo usa «Pedir cambio (simulado)»."}
    if version_id != latest["id"]:
        return HTTPStatus.CONFLICT, {"error": f"La versión vigente es {latest['id']}. Recarga la página."}
    if latest["aprobacion"]:
        return HTTPStatus.CONFLICT, {
            "error": f"{latest['id']} está aprobada: retira la aprobación antes de pedir cambios."}
    if not text:
        return HTTPStatus.BAD_REQUEST, {"error": "Escribe qué hay que cambiar."}
    note = {"fecha": now_iso(), "texto": text}
    plates = usable_plates(latest)
    plate = next((p for p in plates if p["id"] == plate_id), None)
    if plate and len(plates) > 1:
        note["placa"] = plate["nombre"]
    latest.setdefault("notas", []).append(note)
    state["eventos"].append({"fecha": note["fecha"], "tipo": "cambio_pedido",
                             "detalle": f"Cambio pedido en {latest['id']}"
                                        f"{' (' + note['placa'] + ')' if 'placa' in note else ''}: «{text}»"})
    save_state(state)
    return HTTPStatus.CREATED, {"ok": True, "nota": note}


def set_options(state, payload):
    """Ajustes que no tocan archivos ni aprobaciones: lado del frente y archivado."""
    order = state["order"]
    if "giro_frente" in payload:
        turn = payload["giro_frente"]
        if type(turn) is not int or turn not in FRONT_TURNS:
            return HTTPStatus.BAD_REQUEST, {"error": "El giro debe ser 0, 90, 180 o 270."}
        order["giro_frente"] = turn
    if "archivado" in payload:
        if order["tipo"] == "demo" or type(payload["archivado"]) is not bool:
            return HTTPStatus.BAD_REQUEST, {"error": "No se puede archivar ese pedido."}
        if bool(order.get("archivado")) != payload["archivado"]:
            order["archivado"] = payload["archivado"]
            if payload["archivado"]:
                laminado.cancel(state, "El pedido se ha archivado.", now_iso())
            state["eventos"].append({"fecha": now_iso(), "tipo": "archivado",
                                     "detalle": "Pedido archivado" if payload["archivado"]
                                     else "Pedido recuperado del archivo"})
    save_state(state)
    return HTTPStatus.OK, {"ok": True}


def request_change(state, text):
    if state["order"]["tipo"] != "demo":
        return HTTPStatus.CONFLICT, {
            "error": "En pedidos reales no hay cambios simulados: sube el STL corregido como revisión."}
    text = (text or "").strip()
    if not text:
        return HTTPStatus.BAD_REQUEST, {"error": "Escribe el cambio que quieres."}
    if len(text) > MAX_CHANGE_TEXT:
        return HTTPStatus.BAD_REQUEST, {"error": f"Máximo {MAX_CHANGE_TEXT} caracteres."}
    idx = len(state["versions"]) - 1
    if idx >= len(SIMULATED_SAMPLES):
        return HTTPStatus.CONFLICT, {
            "error": "La demo solo incluye una revisión simulada. "
                     "Usa «Reiniciar demo» para repetir el flujo."}
    data = (SAMPLES / SIMULATED_SAMPLES[idx]).read_bytes()
    version = add_version(state, data, {"tipo": "stl", "info": validate_stl(data, max_bytes=len(data))},
                          source="SIMULADO: modelo de ejemplo pregenerado (no se ha modificado nada con IA)",
                          simulated=True, change_request=clean_text(text, MAX_CHANGE_TEXT),
                          original_name=SIMULATED_SAMPLES[idx])
    state["eventos"].append({"fecha": version["creada"], "tipo": "nueva_version",
                             "detalle": f"Cambio pedido: «{version['cambio_solicitado']}» → "
                                        f"{version['id']} (simulada). Queda pendiente de aprobación."})
    save_state(state)
    return HTTPStatus.CREATED, {"ok": True, "version": version}


# ------------------------------------------------------------ laminado en el PC

PRICES_FILE = "precios.json"


def load_prices():
    try:
        return json.loads((DATA / PRICES_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def set_price(name, price):
    """Precio por kg de un filamento. Con None se vuelve al del perfil de Bambu Studio."""
    name = clean_text(name)
    if not name or not (price is None or (type(price) in (int, float) and 0 <= price <= 10000)):
        return HTTPStatus.BAD_REQUEST, {"error": "Escribe un precio por kilo válido."}
    prices = load_prices()
    prices.pop(name, None)
    if price is not None:
        prices[name] = round(float(price), 2)
    atomic_write_json(DATA / PRICES_FILE, prices)
    return HTTPStatus.OK, {"ok": True, "precios": prices}


def slicer_info():
    return {"conectado": bool(SLICER["visto"]) and time.monotonic() - SLICER["visto"] < LEASE_SECONDS,
            "programa": SLICER["programa"]}


def request_slicing(state, version_id, sha256, plate_id, user, again):
    latest = state["versions"][-1]
    old = laminado.jobs(latest).get(plate_id)
    try:
        job, new = laminado.request(state, version_id, sha256, plate_id, user, now_iso(), again is True)
    except ErrorLaminado as e:
        return HTTPStatus.CONFLICT, {"error": str(e)}
    if new:
        (old or {}).pop("vista", None)            # del resultado anterior se guardan los datos, no el dibujo
        save_state(state)
        if old:
            job_view_path(state, old).unlink(missing_ok=True)
    return (HTTPStatus.CREATED if new else HTTPStatus.OK), {"ok": True, "nuevo": new, "trabajo": job}


def next_job(computer, program):
    """Trabajo más antiguo sin hacer. También los que se quedaron a medias al apagarse un PC."""
    states = [load_state(o["id"]) for o in list_orders() if o["tipo"] == "real" and not o["archivado"]]
    if program and program != SLICER["programa"]:
        for st in states:
            if laminado.invalidate_other_program(st, program, now_iso()):
                save_state(st)
    SLICER.update(visto=time.monotonic(), equipo=computer, programa=program)
    now, queue = time.monotonic(), []
    for st in states:
        for job in laminado.jobs(st["versions"][-1]).values():
            until, owner = LEASES.get(job["id"], (STARTED + LEASE_SECONDS, job.get("equipo")))
            # Un PC que pide trabajo está libre: si tenía uno a medias, es que se reinició.
            if job["estado"] == "pendiente" or (job["estado"] == "en_curso" and (now > until or owner == computer)):
                queue.append((job["pedido_en"], job["id"], st, job))
    for _, _, st, job in sorted(queue, key=lambda q: q[:2]):
        taken = laminado.take(st, job, computer, now_iso())
        save_state(st)
        if taken:
            LEASES[job["id"]] = (now + LEASE_SECONDS, computer)
            v = st["versions"][-1]
            return {"id": job["id"], "pedido": st["order"]["id"], "version": v["id"], "sha256": v["sha256"],
                    "placa": int(job["placa"]), "referencia": st["order"]["referencia"]}
    return None


def find_job(job_id):
    m = laminado.JOB_RE.match(str(job_id))
    state = load_state(m.group(1)) if m else None
    if not state:
        return None, None
    return (state, laminado.find(state, job_id)[1])


def job_news(action, payload):
    """Noticias del PC sobre un trabajo. «seguir» es False si ya no hace falta: el PC lo para."""
    SLICER["visto"] = time.monotonic()
    state, job = find_job(payload.get("trabajo"))
    if not job:
        LEASES.pop(str(payload.get("trabajo")), None)
        return HTTPStatus.OK, {"ok": True, "seguir": False}
    if action == "latido":
        LEASES[job["id"]] = (time.monotonic() + LEASE_SECONDS, job.get("equipo"))
        return HTTPStatus.OK, {"ok": True, "seguir": True}
    if action == "error":
        laminado.fail(state, job, clean_text(payload.get("error"), 600) or "Error desconocido.", now_iso())
    else:
        try:
            result = laminado.clean_result(payload.get("resultado"))
        except ErrorLaminado as e:
            return HTTPStatus.UNPROCESSABLE_ENTITY, {"error": str(e)}
        view = job_view_path(state, job)
        if view.exists():
            job["vista"] = {"archivo": view.name, "sha256": sha256_file(view)}
        laminado.finish(state, job, result, now_iso())
    LEASES.pop(job["id"], None)
    save_state(state)
    return HTTPStatus.OK, {"ok": True, "seguir": False}


def job_view_path(state, job):
    return versions_dir(state["order"]["id"]) / f"{job['version']}.capas-{job['id'].rsplit('.', 1)[1]}.bin"


# ------------------------------------------------------------------ HTTP

CONTENT_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".stl": "model/stl",
                 ".bin": "application/octet-stream", ".png": "image/png",
                 ".webmanifest": "application/manifest+json"}

ORDER_PATH_RE = re.compile(r"^/api/pedidos/([A-Za-z0-9-]{1,40})(?:/([a-z]+))?$")
DOWNLOAD_PATH_RE = re.compile(r"^/archivos/([A-Za-z0-9-]{1,40})/(v\d{1,4})$")
BACKUP_PATH_RE = re.compile(r"^/api/copia/(P-\d{8}-[0-9a-f]{6})/"
                            r"(state\.json|aprobaciones\.jsonl|versions/v\d{1,4}\.(?:stl|3mf|placa-\d{1,4}\.bin|capas-[0-9a-f]{8}\.bin))$")
LAYERS_PATH_RE = re.compile(r"^/capas/(P-\d{8}-[0-9a-f]{6})/(v\d{1,4})/(\d{1,4})/([0-9a-f]{8})\.bin$")
MODEL_PATH_RE = re.compile(r"^/modelos/([A-Za-z0-9-]{1,40})/(v\d{1,4})(?:\.stl|/placa-(\d{1,4})\.bin)$")


# La página se lee una sola vez, al arrancar: si se actualiza el repositorio con el servidor en
# marcha, sigue sirviendo la suya en vez de mezclar una página nueva con un servidor antiguo.
PAGE = {p.name: p.read_bytes() for p in STATIC.iterdir() if p.is_file()}


class Handler(BaseHTTPRequestHandler):
    server_version = f"Revisor3D/{APP_VERSION}"
    timeout = 120                           # corta conexiones colgadas
    body_read = False

    def log_message(self, fmt, *args):
        print(f"[{now_iso()}] {self.address_string()} {fmt % args}", flush=True)

    def _headers(self, status, length, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        # Nada se carga desde fuera: ni CDNs, ni fuentes, ni analítica.
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; connect-src 'self'; img-src 'self' data:; "
                         "frame-ancestors 'none'; form-action 'none'")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def _send(self, status, body, ctype, extra=None):
        self._headers(status, len(body), ctype, extra)
        if self.command != "HEAD":
            self.wfile.write(body)

    def _discard_body(self):
        """Termina de recibir (sin guardarlo) lo que quede de una petición rechazada.

        Si se cierra la conexión a medio envío, el navegador pierde el mensaje de error."""
        try:
            left = min(int(self.headers.get("Content-Length", "0")), MAX_DISCARD)
            while left > 0:
                chunk = self.rfile.read(min(left, 1 << 16))
                if not chunk:
                    break
                left -= len(chunk)
        except (OSError, ValueError):
            pass
        self.close_connection = True

    def _json(self, status, obj):
        if self.command == "POST" and not self.body_read:
            self.body_read = True
            self._discard_body()
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"),
                   "application/json; charset=utf-8")

    def _file(self, path, extra=None):
        # Se envía por trozos: los modelos pueden ocupar cientos de MB.
        try:
            f = open(path, "rb")
        except OSError:
            return self._json(HTTPStatus.NOT_FOUND, {"error": "Falta el archivo en el servidor"})
        with f:
            self._headers(HTTPStatus.OK, os.fstat(f.fileno()).st_size,
                          CONTENT_TYPES.get(path.suffix, "application/octet-stream"), extra)
            if self.command != "HEAD":
                try:
                    shutil.copyfileobj(f, self.wfile, 1 << 20)
                except (BrokenPipeError, ConnectionResetError):
                    self.close_connection = True    # el navegador dejó de esperar la respuesta

    def _download(self, oid, version):
        """Descarga el archivo original, comprobando antes que sigue siendo el mismo."""
        path = versions_dir(oid) / version["archivo"]
        if not path.exists() or sha256_file(path) != version["sha256"]:
            return self._json(HTTPStatus.CONFLICT, {
                "error": "El archivo guardado ya no coincide con su SHA-256. No se descarga."})
        name = f"{oid}_{version['id']}_{version.get('nombre_original') or version['archivo']}"
        self._file(path, {"Content-Disposition":
                          f"attachment; filename=\"{oid}_{version['id']}{path.suffix}\"; "
                          f"filename*=UTF-8''{quote(name, safe='')}"})

    def do_HEAD(self):
        self.do_GET()

    user = LOCAL_USER

    def _allowed(self):
        """Comprueba quién pide la página. Responde y devuelve False si no puede entrar.

        `tailscale serve` reenvía las peticiones a 127.0.0.1 añadiendo la cuenta de quien llama en
        Tailscale-User-Login (y borra la que venga de fuera). Lo que llega sin pasar por Tailscale
        tiene que pedir localhost: así una web ajena no puede colarse con un dominio trucado."""
        self.user = LOCAL_USER
        if OPEN_NETWORK:
            return True
        login = self.headers.get("Tailscale-User-Login", "").strip().lower()
        forwarded = login or any(h.lower().startswith(("x-forwarded-", "tailscale-")) for h in self.headers)
        if forwarded:
            if login and login in TAILSCALE_USERS and "Tailscale-Funnel-Request" not in self.headers:
                self.user = f"{login} (Tailscale)"
                return True
        elif urlparse("//" + self.headers.get("Host", "")).hostname in LOOPBACK_HOSTS:
            if self.headers.get("X-Revisor-Canal") == "telegram":
                self.user = "propietario (Telegram)"
            return True
        self._json(HTTPStatus.FORBIDDEN, {
            "error": "Esta cuenta o dispositivo no tiene permiso para entrar en el Revisor 3D."})
        return False

    def do_GET(self):
        if not self._allowed():
            return
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            path = "/static/index.html"
        if path.startswith("/static/") and path[len("/static/"):] in PAGE:
            name = path[len("/static/"):]
            return self._send(HTTPStatus.OK, PAGE[name], CONTENT_TYPES.get(
                Path(name).suffix, "application/octet-stream"))
        if path == "/api/pedidos":
            with LOCK:
                orders = list_orders()
            return self._json(HTTPStatus.OK, {"pedidos": orders, "app": APP_VERSION, "precios": load_prices(),
                                              "limite_bytes": MAX_UPLOAD_BYTES,
                                              "limite_3mf_descomprimido": MAX_3MF_UNCOMPRESSED})
        m = ORDER_PATH_RE.match(path)
        if m and m.group(2) is None and is_valid_order_id(m.group(1)):
            with LOCK:
                state = load_state(m.group(1))
            if state:
                return self._json(HTTPStatus.OK, {**state, "resumen": summarize(state), "laminador": slicer_info()})
        if path == "/api/copia":
            with LOCK:
                manifest = backup_manifest()
            return self._json(HTTPStatus.OK, manifest)
        m = BACKUP_PATH_RE.match(path)
        if m:
            return self._file(order_dir(m.group(1)) / m.group(2))
        m = LAYERS_PATH_RE.match(path)
        if m:
            with LOCK:
                state = load_state(m.group(1))
            v = state and next((v for v in state["versions"] if v["id"] == m.group(2)), None)
            job = v and laminado.jobs(v).get(m.group(3))
            if job and job.get("vista") and job["id"].endswith(m.group(4)):
                return self._file(versions_dir(m.group(1)) / job["vista"]["archivo"])
        m = DOWNLOAD_PATH_RE.match(path)
        if m and is_valid_order_id(m.group(1)):
            with LOCK:
                state = load_state(m.group(1))
            v = state and next((v for v in state["versions"] if v["id"] == m.group(2)), None)
            if v:
                return self._download(m.group(1), v)
        m = MODEL_PATH_RE.match(path)
        if m and is_valid_order_id(m.group(1)):
            with LOCK:
                state = load_state(m.group(1))
            v = state and next((v for v in state["versions"] if v["id"] == m.group(2)), None)
            if v and m.group(3) is None and v.get("tipo_archivo", "stl") == "stl":
                return self._file(versions_dir(m.group(1)) / v["archivo"])
            if v and m.group(3) is not None and v.get("tipo_archivo") == "3mf":
                pl = next((p for p in v["placas"] if p["id"] == m.group(3)), None)
                if pl and pl.get("archivo_vista"):
                    return self._file(versions_dir(m.group(1)) / pl["archivo_vista"])
        self._json(HTTPStatus.NOT_FOUND, {"error": "No encontrado"})

    # -- lectura segura del cuerpo de la petición

    def _check_origin(self):
        origin = self.headers.get("Origin")
        return not origin or urlparse(origin).netloc == self.headers.get("Host")

    def _content_length(self, limit):
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return None, (HTTPStatus.LENGTH_REQUIRED, "Falta Content-Length")
        if length < 0:
            return None, (HTTPStatus.BAD_REQUEST, "Content-Length inválido")
        if length > limit:
            self.close_connection = True    # no leemos un cuerpo demasiado grande
            return None, (HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                          f"El archivo supera el límite de {limit / 1048576:.0f} MB")
        return length, None

    def _read_json(self, limit=MAX_JSON_BODY):
        # Exigir JSON + mismo origen: un formulario de otra web no puede aprobar nada.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return None, (HTTPStatus.BAD_REQUEST, "Se esperaba application/json")
        length, err = self._content_length(limit)
        if err:
            return None, err
        try:
            self.body_read = True
            data = json.loads(self.rfile.read(length) or b"{}")
        except (json.JSONDecodeError, UnicodeDecodeError):
            return None, (HTTPStatus.BAD_REQUEST, "JSON inválido")
        if not isinstance(data, dict):
            return None, (HTTPStatus.BAD_REQUEST, "JSON inválido")
        return data, None

    def _read_model(self, original_name):
        # application/octet-stream no es un tipo "simple": otra web no puede enviarlo sin
        # una petición previa CORS que este servidor nunca acepta.
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/octet-stream":
            return None, None, (HTTPStatus.UNSUPPORTED_MEDIA_TYPE,
                                "Se esperaba el archivo como application/octet-stream")
        length, err = self._content_length(MAX_UPLOAD_BYTES)
        if err:
            return None, None, err
        try:
            lector3mf.comprobar_memoria(length)
            self.body_read = True
            data = self.rfile.read(length)
            if len(data) != length:
                return None, None, (HTTPStatus.BAD_REQUEST, "Subida incompleta")
            with PROCESS_LOCK:
                parsed = process_model(data, original_name)
        except (StlError, Error3MF) as e:
            self.close_connection = True
            return None, None, (HTTPStatus.UNPROCESSABLE_ENTITY, str(e))
        except MemoryError:
            self.close_connection = True
            return None, None, (HTTPStatus.UNPROCESSABLE_ENTITY,
                                "El servidor se ha quedado sin memoria al preparar este modelo.")
        return data, parsed, None

    def do_POST(self):
        self.body_read = False
        if not self._allowed():
            return
        url = urlparse(self.path)
        path = url.path
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        if not self._check_origin():
            return self._json(HTTPStatus.FORBIDDEN, {"error": "Origen no permitido"})

        if path == "/api/pedidos":
            name = clean_filename(query.get("nombre"))
            data, parsed, err = self._read_model(name)
            if err:
                return self._json(err[0], {"error": err[1]})
            with LOCK:
                state = create_order(data, parsed, name,
                                     clean_text(query.get("referencia")),
                                     clean_text(query.get("cliente")))
            return self._json(HTTPStatus.CREATED, {"ok": True, "pedido": state["order"]["id"],
                                                   "version": state["versions"][0]})

        if path == "/api/demo/reiniciar":
            _, err = self._read_json()
            if err:
                return self._json(err[0], {"error": err[1]})
            with LOCK:
                reset_demo()
            return self._json(HTTPStatus.OK, {"ok": True})

        if path.startswith("/api/laminador/"):
            return self._slicer(path[len("/api/laminador/"):], query)

        if path == "/api/precios":
            payload, err = self._read_json()
            if err:
                return self._json(err[0], {"error": err[1]})
            with LOCK:
                status, body = set_price(payload.get("nombre"), payload.get("precio"))
            return self._json(status, body)

        m = ORDER_PATH_RE.match(path)
        if not m or not m.group(2) or not is_valid_order_id(m.group(1)):
            return self._json(HTTPStatus.NOT_FOUND, {"error": "No encontrado"})
        oid, action = m.group(1), m.group(2)

        if action == "revisiones":
            name = clean_filename(query.get("nombre"))
            data, parsed, err = self._read_model(name)
            if err:
                return self._json(err[0], {"error": err[1]})
            with LOCK:
                state = load_state(oid)
                if not state:
                    return self._json(HTTPStatus.NOT_FOUND, {"error": "No existe el pedido"})
                status, body = add_revision(state, data, parsed, name,
                                            clean_text(query.get("nota"), MAX_CHANGE_TEXT))
            return self._json(status, body)

        if action in ("aprobar", "cambio", "retirar", "nota", "ajustes", "excluir", "laminar", "nolaminar"):
            payload, err = self._read_json()
            if err:
                return self._json(err[0], {"error": err[1]})
            with LOCK:
                state = load_state(oid)
                if not state:
                    return self._json(HTTPStatus.NOT_FOUND, {"error": "No existe el pedido"})
                plate = payload.get("placa")
                plate = None if plate in (None, "") else str(plate)
                if plate is not None and not PLATE_ID_RE.match(plate):
                    return self._json(HTTPStatus.BAD_REQUEST, {"error": "Placa no válida"})
                if action == "aprobar":
                    vid = str(payload.get("version", ""))
                    if not VERSION_ID_RE.match(vid):
                        return self._json(HTTPStatus.BAD_REQUEST, {"error": "Versión no válida"})
                    status, body = approve(state, vid, str(payload.get("sha256", "")), plate, self.user)
                elif action == "retirar":
                    status, body = withdraw(state, str(payload.get("version", "")),
                                            str(payload.get("sha256", "")),
                                            clean_text(payload.get("motivo"), MAX_CHANGE_TEXT), plate, self.user)
                elif action == "laminar":
                    status, body = request_slicing(state, str(payload.get("version", "")),
                                                   str(payload.get("sha256", "")), plate, self.user,
                                                   payload.get("repetir"))
                elif action == "nolaminar":
                    if laminado.cancel(state, "Lo has cancelado tú.", now_iso(), plate or ""):
                        save_state(state)
                    status, body = HTTPStatus.OK, {"ok": True}
                elif action == "excluir":
                    status, body = skip_plate(state, str(payload.get("version", "")),
                                              str(payload.get("sha256", "")), plate, payload.get("excluir"), self.user)
                elif action == "nota":
                    status, body = add_note(state, str(payload.get("version", "")),
                                            clean_text(payload.get("texto"), MAX_CHANGE_TEXT), plate)
                elif action == "ajustes":
                    status, body = set_options(state, payload)
                else:
                    status, body = request_change(state, payload.get("texto"))
            return self._json(status, body)

        self._json(HTTPStatus.NOT_FOUND, {"error": "No encontrado"})


    def _slicer(self, action, query):
        """Lo que pide y manda el puente de Windows."""
        if action == "capas":
            if self.headers.get("Content-Type", "") != "application/octet-stream":
                return self._json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "Tipo de contenido no válido"})
            length, err = self._content_length(MAX_VIEW_BODY)
            if err:
                return self._json(err[0], {"error": err[1]})
            self.body_read = True
            data = self.rfile.read(length)
            try:
                laminado.check_view(data)
            except ErrorLaminado as e:
                return self._json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": str(e)})
            with LOCK:
                state, job = find_job(query.get("trabajo"))
                if job:
                    atomic_write_bytes(job_view_path(state, job), data)
            return self._json(HTTPStatus.OK, {"ok": True, "seguir": bool(job)})
        payload, err = self._read_json(MAX_RESULT_BODY)
        if err:
            return self._json(err[0], {"error": err[1]})
        if action == "siguiente":
            with LOCK:
                job = next_job(clean_text(payload.get("equipo"), 60), clean_text(payload.get("programa"), 40))
            return self._json(HTTPStatus.OK, {"trabajo": job})
        if action in ("latido", "error", "resultado"):
            with LOCK:
                status, body = job_news(action, payload)
            return self._json(status, body)
        self._json(HTTPStatus.NOT_FOUND, {"error": "No encontrado"})


def startup():
    with LOCK:
        DATA.mkdir(parents=True, exist_ok=True)
        migrate_old_layout()
        ensure_samples()
        load_state(DEMO_ID)


def main():
    global MAX_UPLOAD_BYTES, MAX_3MF_UNCOMPRESSED, OPEN_NETWORK
    ap = argparse.ArgumentParser(description="Revisor 3D (prototipo local)")
    ap.add_argument("--host", default="127.0.0.1",
                    help="Dirección de escucha (por defecto 127.0.0.1, solo esta máquina)")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--max-mb", type=int, default=MAX_UPLOAD_BYTES // 1048576,
                    help="Tamaño máximo de cada archivo subido (STL o 3MF), en MB (por defecto 500)")
    ap.add_argument("--max-3mf-mb", type=int, default=MAX_3MF_UNCOMPRESSED // 1048576,
                    help="Máximo de datos descomprimidos al leer un 3MF, en MB (por defecto 4096)")
    ap.add_argument("--usuario-tailscale", action="append", default=[], metavar="CUENTA",
                    help="Cuenta de Tailscale que puede entrar a través de «tailscale serve» (repetible)")
    ap.add_argument("--reset", action="store_true",
                    help="Reinicia solo el pedido demo y sale (no toca pedidos reales)")
    args = ap.parse_args()
    MAX_UPLOAD_BYTES = args.max_mb * 1048576
    MAX_3MF_UNCOMPRESSED = args.max_3mf_mb * 1048576
    if args.reset:
        startup()
        with LOCK:
            reset_demo()
        print(f"Pedido demo reiniciado en {DEMO_DIR}. Pedidos reales intactos en {ORDERS_DIR}.")
        return
    startup()
    TAILSCALE_USERS.update(u.strip().lower() for u in args.usuario_tailscale)
    if args.host not in LOOPBACK_HOSTS:
        OPEN_NETWORK = True
        print(f"AVISO: escuchando en {args.host}; cualquiera en esa red podrá abrir el revisor "
              "y aprobar versiones. Recomendado: 127.0.0.1 + Tailscale (instalar.py).", flush=True)
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as e:
        raise SystemExit(f"No se puede abrir el puerto {args.port}: {e.strerror}. Si ya hay otro "
                         "Revisor 3D en marcha, ciérralo con Ctrl+C en su ventana.")
    print(f"Revisor 3D escuchando en http://{args.host}:{args.port}  (datos: {DATA}, "
          f"límite por archivo: {args.max_mb} MB, 3MF descomprimido: {args.max_3mf_mb} MB)", flush=True)
    print("Prototipo sin conexiones externas. Ctrl+C para parar.", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nParado.")


if __name__ == "__main__":
    main()
