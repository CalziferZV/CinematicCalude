#!/usr/bin/env python3
"""Revisor 3D — prototipo local para revisar y aprobar figuras antes de fabricarlas.

Solo biblioteca estándar de Python 3 (sin pip, sin internet).
No se conecta a WhatsApp, Meshy, Rodin, Bambu Studio, impresoras ni a ningún
servicio externo: todo ocurre en esta máquina.

Uso:
    python3 server.py                      # http://127.0.0.1:8080
    python3 server.py --host 0.0.0.0       # accesible en la red local (ver README)
    python3 server.py --reset              # vuelve al estado inicial del pedido demo
"""
import argparse
import hashlib
import json
import os
import shutil
import tempfile
import threading
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE = Path(__file__).resolve().parent
STATIC = BASE / "static"
SAMPLES = BASE / "samples"
DATA = Path(os.environ.get("REVISOR3D_DATA", BASE / "data"))
VERSIONS_DIR = DATA / "versions"
STATE_FILE = DATA / "state.json"
APPROVAL_LOG = DATA / "aprobaciones.jsonl"

MAX_BODY = 16 * 1024
MAX_CHANGE_TEXT = 1000

# Pedido ficticio de demostración (datos inventados).
DEMO_ORDER = {
    "id": "DEMO-0001",
    "cliente": "Cliente ficticio (Ana Ejemplo)",
    "producto": "Figura personalizada 8 cm, resina gris",
    "descripcion": "Figura estilizada con moño y peana redonda, a partir de foto de referencia.",
    "nota": "Pedido y cliente inventados para probar el flujo. No hay datos reales.",
}

# Respuestas simuladas: cada cambio pedido produce la siguiente muestra de esta lista.
SIMULATED_SAMPLES = ["figura_v2.stl"]

LOCK = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def atomic_write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def ensure_samples():
    if not (SAMPLES / "figura_v1.stl").exists() or not (SAMPLES / "figura_v2.stl").exists():
        import generate_samples
        generate_samples.main(SAMPLES)


def add_version(state, sample_name, source, simulated, change_request):
    number = len(state["versions"]) + 1
    vid = f"v{number}"
    VERSIONS_DIR.mkdir(parents=True, exist_ok=True)
    dest = VERSIONS_DIR / f"{state['order']['id']}_{vid}.stl"
    shutil.copyfile(SAMPLES / sample_name, dest)
    version = {
        "id": vid,
        "numero": number,
        "archivo": dest.name,
        "sha256": sha256_file(dest),
        "tamano_bytes": dest.stat().st_size,
        "creada": now_iso(),
        "origen": source,
        "simulada": simulated,
        "cambio_solicitado": change_request,
        "aprobacion": None,
    }
    state["versions"].append(version)
    return version


def reset_state():
    ensure_samples()
    if VERSIONS_DIR.exists():
        shutil.rmtree(VERSIONS_DIR)
    state = {"order": dict(DEMO_ORDER), "versions": [], "eventos": []}
    add_version(state, "figura_v1.stl", "modelo de ejemplo inicial", False, None)
    state["eventos"].append({"fecha": now_iso(), "tipo": "pedido_creado",
                             "detalle": "Pedido demo creado con la versión v1"})
    atomic_write_json(STATE_FILE, state)
    if APPROVAL_LOG.exists():
        archived = APPROVAL_LOG.with_name(f"aprobaciones-{datetime.now():%Y%m%d-%H%M%S-%f}.jsonl")
        APPROVAL_LOG.rename(archived)
    return state


def load_state():
    if not STATE_FILE.exists():
        return reset_state()
    with open(STATE_FILE, encoding="utf-8") as f:
        return json.load(f)


def summarize(state):
    """Estado calculado: el pedido solo está aprobado si la ÚLTIMA versión lo está."""
    latest = state["versions"][-1]
    approved = [v for v in state["versions"] if v["aprobacion"]]
    last_approved = approved[-1] if approved else None
    if latest["aprobacion"]:
        status, text = "aprobado", f"Aprobado: versión {latest['id']} lista para fabricar"
    else:
        status = "pendiente"
        text = f"Pendiente de aprobación: versión {latest['id']}"
        if last_approved:
            text += f" (la última aprobada era {last_approved['id']}, ya no es la vigente)"
    return {
        "estado": status,
        "texto_estado": text,
        "version_vigente": latest["id"],
        "ultima_aprobada": last_approved["id"] if last_approved else None,
        "puede_pedir_cambio": len(state["versions"]) - 1 < len(SIMULATED_SAMPLES),
    }


def approve(state, version_id, sha256):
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
    on_disk = sha256_file(VERSIONS_DIR / target["archivo"])
    if on_disk != target["sha256"]:
        return HTTPStatus.CONFLICT, {
            "error": "El archivo en disco ha cambiado desde que se creó la versión. No se aprueba."}
    if target["aprobacion"]:
        return HTTPStatus.OK, {"ok": True, "ya_aprobada": True, "aprobacion": target["aprobacion"]}
    record = {
        "pedido": state["order"]["id"],
        "version": target["id"],
        "archivo": target["archivo"],
        "sha256": on_disk,
        "simulada": target["simulada"],
        "aprobada_en": now_iso(),
        "aprobada_por": "propietario (prototipo local, sin usuarios)",
    }
    target["aprobacion"] = record
    state["eventos"].append({"fecha": record["aprobada_en"], "tipo": "aprobada",
                             "detalle": f"Versión {target['id']} aprobada (sha256 {on_disk[:12]}…)"})
    atomic_write_json(STATE_FILE, state)
    with open(APPROVAL_LOG, "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    return HTTPStatus.OK, {"ok": True, "aprobacion": record}


def request_change(state, text):
    text = (text or "").strip()
    if not text:
        return HTTPStatus.BAD_REQUEST, {"error": "Escribe el cambio que quieres."}
    if len(text) > MAX_CHANGE_TEXT:
        return HTTPStatus.BAD_REQUEST, {"error": f"Máximo {MAX_CHANGE_TEXT} caracteres."}
    idx = len(state["versions"]) - 1
    if idx >= len(SIMULATED_SAMPLES):
        return HTTPStatus.CONFLICT, {
            "error": "Este prototipo solo incluye una revisión simulada. "
                     "Usa «Reiniciar demo» para repetir el flujo."}
    version = add_version(state, SIMULATED_SAMPLES[idx],
                          "SIMULADO: modelo de ejemplo pregenerado (no se ha modificado nada con IA)",
                          True, text)
    state["eventos"].append({"fecha": version["creada"], "tipo": "nueva_version",
                             "detalle": f"Cambio pedido: «{text}» → {version['id']} (simulada). "
                                        f"Queda pendiente de aprobación."})
    atomic_write_json(STATE_FILE, state)
    return HTTPStatus.CREATED, {"ok": True, "version": version}


CONTENT_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".stl": "model/stl"}


class Handler(BaseHTTPRequestHandler):
    server_version = "Revisor3D/0.1"

    def log_message(self, fmt, *args):
        print(f"[{now_iso()}] {self.address_string()} {fmt % args}", flush=True)

    def _send(self, status, body, ctype, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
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
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status, obj):
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"),
                   "application/json; charset=utf-8")

    def _file(self, path):
        self._send(HTTPStatus.OK, path.read_bytes(),
                   CONTENT_TYPES.get(path.suffix, "application/octet-stream"))

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            return self._file(STATIC / "index.html")
        if path.startswith("/static/"):
            name = path[len("/static/"):]
            target = (STATIC / name).resolve()
            if target.parent == STATIC and target.is_file():
                return self._file(target)
        if path == "/api/pedido":
            with LOCK:
                state = load_state()
                return self._json(HTTPStatus.OK, {**state, "resumen": summarize(state)})
        if path.startswith("/modelos/") and path.endswith(".stl"):
            vid = path[len("/modelos/"):-4]
            with LOCK:
                state = load_state()
            v = next((v for v in state["versions"] if v["id"] == vid), None)
            if v:
                return self._file(VERSIONS_DIR / v["archivo"])
        self._json(HTTPStatus.NOT_FOUND, {"error": "No encontrado"})

    def _read_json(self):
        # Exigir JSON + mismo origen: un formulario de otra web no puede aprobar nada.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            return None, "Se esperaba application/json"
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != self.headers.get("Host"):
            return None, "Origen no permitido"
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None, "Content-Length inválido"
        if length > MAX_BODY:
            return None, "Petición demasiado grande"
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
        except (json.JSONDecodeError, UnicodeDecodeError):
            return None, "JSON inválido"
        if not isinstance(data, dict):
            return None, "JSON inválido"
        return data, None

    def do_POST(self):
        path = urlparse(self.path).path
        data, err = self._read_json()
        if err:
            return self._json(HTTPStatus.BAD_REQUEST, {"error": err})
        with LOCK:
            if path == "/api/aprobar":
                state = load_state()
                status, body = approve(state, str(data.get("version", "")),
                                       str(data.get("sha256", "")))
            elif path == "/api/cambio":
                state = load_state()
                status, body = request_change(state, data.get("texto"))
            elif path == "/api/reiniciar":
                reset_state()
                status, body = HTTPStatus.OK, {"ok": True}
            else:
                status, body = HTTPStatus.NOT_FOUND, {"error": "No encontrado"}
        self._json(status, body)


def main():
    ap = argparse.ArgumentParser(description="Revisor 3D (prototipo local)")
    ap.add_argument("--host", default="127.0.0.1",
                    help="Dirección de escucha (por defecto 127.0.0.1, solo esta máquina)")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--reset", action="store_true", help="Reinicia el pedido demo y sale")
    args = ap.parse_args()
    if args.reset:
        with LOCK:
            reset_state()
        print(f"Pedido demo reiniciado. Datos en {DATA}")
        return
    with LOCK:
        ensure_samples()
        load_state()
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Revisor 3D escuchando en http://{args.host}:{args.port}  (datos: {DATA})", flush=True)
    print("Prototipo sin conexiones externas. Ctrl+C para parar.", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nParado.")


if __name__ == "__main__":
    main()
