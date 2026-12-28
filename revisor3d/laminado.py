"""Trabajos de laminado: el iPhone los pide, el PC los hace y aquí se guarda qué vale y qué no.

Laminar solo calcula tiempos, gramos y capas. No autoriza a imprimir ni guarda G-code: del PC llegan
los datos y las trayectorias para verlas, con las que no se puede imprimir.

Un trabajo va unido a una versión (SHA-256), una placa aprobada y la versión de Bambu Studio. Deja de
valer si se sube otra revisión, se retira la aprobación, se archiva el pedido o cambia Bambu Studio.
Los ajustes de laminado viajan dentro del 3MF, así que cambiarlos es subir otra revisión.
"""
import math
import re
import secrets

JOB_RE = re.compile(r"^(P-\d{8}-[0-9a-f]{6})\.(v\d{1,4})\.(\d{1,4})\.([0-9a-f]{8})$")
ACTIVE = ("pendiente", "en_curso")
MAX_ATTEMPTS = 3
VIEW_MAGIC = b"R3DCAPA1"


class ErrorLaminado(Exception):
    """No se puede hacer lo que se pide (mensaje para mostrar)."""


def jobs(version):
    return version.get("laminados") or {}


def event(state, kind, when, text):
    state["eventos"].append({"fecha": when, "tipo": kind, "detalle": text})


def plate_name(version, pid):
    return next((p["nombre"] for p in version.get("placas") or [] if p["id"] == pid), f"Placa {pid}")


def check_allowed(state, version_id, sha256, pid):
    """La versión vigente, si esa placa está aprobada y se puede laminar."""
    v = state["versions"][-1]
    if state["order"].get("archivado"):
        raise ErrorLaminado("El pedido está archivado.")
    if version_id != v["id"] or sha256 != v["sha256"]:
        raise ErrorLaminado(f"La versión vigente es {v['id']}. Recarga la página.")
    if v.get("tipo_archivo") != "3mf":
        raise ErrorLaminado("Un STL no lleva perfiles de laminado: sube el proyecto .3mf de Bambu Studio.")
    if pid not in v["aprobaciones_placas"]:
        raise ErrorLaminado("Aprueba antes esa placa.")
    if pid == "0":
        raise ErrorLaminado("Esos objetos están fuera de las placas: Bambu Studio no los lamina.")
    return v


def request(state, version_id, sha256, pid, user, when, again=False):
    """Pide laminar una placa. Devuelve (trabajo, si es nuevo); nunca hay dos a la vez de la misma."""
    v = check_allowed(state, version_id, sha256, pid)
    old = jobs(v).get(pid)
    if old and (old["estado"] in ACTIVE or (old["estado"] == "hecho" and not old.get("invalidado") and not again)):
        return old, False
    job = {"id": f"{state['order']['id']}.{v['id']}.{pid}.{secrets.token_hex(4)}", "estado": "pendiente",
           "version": v["id"], "sha256": v["sha256"], "placa": pid, "pedido_en": when, "pedido_por": user,
           "intentos": 0}
    if old:
        v.setdefault("laminados_anteriores", []).append(old)
    v.setdefault("laminados", {})[pid] = job
    event(state, "laminado_pedido", when, f"Laminado pedido: {v['id']} · {plate_name(v, pid)}")
    return job, True


def cancel(state, reason, when, pid=None):
    """Cancela lo que esté en marcha e invalida lo ya hecho en la versión vigente (o en una placa)."""
    v, changed = state["versions"][-1], False
    for key, job in jobs(v).items():
        if pid is not None and key != pid:
            continue
        if job["estado"] in ACTIVE:
            job.update(estado="cancelado", motivo=reason, terminado_en=when)
            event(state, "laminado_cancelado", when, f"Laminado cancelado: {v['id']} · {plate_name(v, key)}. {reason}")
            changed = True
        elif job["estado"] == "hecho" and not job.get("invalidado"):
            job["invalidado"] = {"motivo": reason, "fecha": when}
            changed = True
    return changed


def invalidate_other_program(state, program, when):
    changed = False
    for key, job in jobs(state["versions"][-1]).items():
        if job["estado"] == "hecho" and not job.get("invalidado") and job["resultado"]["programa"] != program:
            job["invalidado"] = {"motivo": f"Bambu Studio ha cambiado a la versión {program}.", "fecha": when}
            changed = True
    return changed


def find(state, job_id):
    """(versión, trabajo) si ese trabajo sigue siendo el vigente y está en marcha; si no, (None, None)."""
    m = JOB_RE.match(job_id)
    v = state["versions"][-1]
    if not m or m.group(2) != v["id"] or state["order"].get("archivado"):
        return None, None
    job = jobs(v).get(m.group(3))
    if not job or job["id"] != job_id or job["estado"] != "en_curso" or m.group(3) not in v["aprobaciones_placas"]:
        return None, None
    return v, job


def take(state, job, computer, when):
    """El PC empieza un trabajo. Tras varios intentos interrumpidos, se da por fallido."""
    if job["intentos"] >= MAX_ATTEMPTS:
        fail(state, job, f"El PC se ha interrumpido {MAX_ATTEMPTS} veces mientras laminaba.", when)
        return False
    job.update(estado="en_curso", intentos=job["intentos"] + 1, empezado_en=when, equipo=computer)
    return True


def fail(state, job, message, when):
    v = state["versions"][-1]
    job.update(estado="error", error=message, terminado_en=when)
    event(state, "laminado_error", when, f"No se ha podido laminar {v['id']} · {plate_name(v, job['placa'])}: {message}")


def finish(state, job, result, when):
    v = state["versions"][-1]
    job.update(estado="hecho", resultado=result, terminado_en=when)
    event(state, "laminado_hecho", when, f"Laminado listo: {v['id']} · {plate_name(v, job['placa'])}")


# ------------------------------------------------------------ lo que manda el PC

def _text(value, limit=200):
    return " ".join("".join(c for c in str(value or "") if c.isprintable() or c == " ").split())[:limit]


def _number(value, name, minimum=0.0, required=False):
    if value is None and not required:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < minimum:
        raise ErrorLaminado(f"El resultado del PC no trae un valor válido de {name}.")
    return value


def clean_result(data):
    """Se queda solo con los campos esperados. Sin tiempo, gramos y capas de verdad, no hay resultado."""
    if not isinstance(data, dict):
        raise ErrorLaminado("Resultado no válido.")
    out = {
        "programa": _text(data.get("programa"), 40),
        "tiempo_s": _number(data.get("tiempo_s"), "tiempo", 1, True),
        "tiempo_modelo_s": _number(data.get("tiempo_modelo_s"), "tiempo del modelo"),
        "gramos": _number(data.get("gramos"), "gramos", 0.001, True),
        "capas": _number(data.get("capas"), "capas", 1, True),
        "cambios_filamento": _number(data.get("cambios_filamento"), "cambios de filamento"),
        "ajustes_comprobados": _number(data.get("ajustes_comprobados"), "ajustes"),
    }
    for key in ("ajustes_sha256", "gcode_sha256"):
        out[key] = str(data.get(key) or "")
        if not re.fullmatch(r"[0-9a-f]{64}", out[key]):
            raise ErrorLaminado("Al resultado del PC le falta una huella.")
    if not out["programa"]:
        raise ErrorLaminado("El resultado del PC no dice con qué versión se ha hecho.")
    lists = {k: data.get(k) if isinstance(data.get(k), list) else [] for k in ("filamentos", "tipos", "avisos", "perfiles")}
    out["filamentos"] = [{
        "id": _text(f.get("id"), 10), "nombre": _text(f.get("nombre"), 120), "tipo": _text(f.get("tipo"), 30),
        "color": f.get("color") if re.fullmatch(r"#[0-9A-Fa-f]{6}", str(f.get("color"))) else "",
        "gramos": _number(f.get("gramos"), "gramos", 0, True), "metros": _number(f.get("metros"), "metros"),
        "gramos_modelo": _number(f.get("gramos_modelo"), "gramos"), "precio_perfil": _number(f.get("precio_perfil"), "precio"),
    } for f in lists["filamentos"][:32] if isinstance(f, dict)]
    out["tipos"] = [{"nombre": _text(t.get("nombre"), 40), "segundos": _number(t.get("segundos"), "tiempo", 0, True)}
                    for t in lists["tipos"][:40] if isinstance(t, dict)]
    out["perfiles"] = [{"nombre": _text(p.get("nombre"), 40), "valor": _text(p.get("valor"), 160)}
                       for p in lists["perfiles"][:30] if isinstance(p, dict)]
    out["avisos"] = [_text(a, 400) for a in lists["avisos"][:30]]
    return out


def check_view(data):
    """Comprueba el archivo de trayectorias: cabecera, tabla de capas y tramos de 10 bytes."""
    if len(data) < 16 or data[:8] != VIEW_MAGIC:
        raise ErrorLaminado("Vista de capas no válida.")
    layers, segments = int.from_bytes(data[8:12], "little"), int.from_bytes(data[12:16], "little")
    if not layers or not segments or len(data) != 16 + layers * 8 + segments * 10:
        raise ErrorLaminado("Vista de capas no válida.")
