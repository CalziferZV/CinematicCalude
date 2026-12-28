"""Lector de archivos 3MF (Bambu Studio, Orca, Prusa y 3MF genéricos) para la vista previa.

Solo biblioteca estándar. Lee el ZIP en memoria (no extrae nada a disco) y devuelve,
por cada placa, la geometría en coordenadas del proyecto (milímetros, con la posición y la
orientación que tiene cada objeto en el archivo).

Qué se respeta:
  * unidades del modelo (micron, millimeter, centimeter, inch, foot, meter) -> mm
  * transformaciones de cada <item> de <build> y de cada <component> (anidadas)
  * referencias a otros archivos del paquete (extensión Production, p:path), como hace Bambu Studio
  * placas de Bambu Studio/Orca (Metadata/model_settings.config); si no hay, toda la escena
  * piezas que no se imprimen (modificadores, volúmenes negativos, bloqueadores/forzadores de
    soporte) se omiten, igual que los objetos de tipo "other"/"support"

Límites (para que un archivo malicioso no agote la memoria o el disco):
  * número de entradas del ZIP, bytes descomprimidos realmente leídos (contados al descomprimir,
    sin fiarse de lo que declara el ZIP), profundidad y número de componentes
  * no hay un máximo de triángulos: solo se para si el equipo se está quedando sin memoria
  * XML sin DOCTYPE ni entidades (evita «billion laughs» y entidades externas)
"""
import io
import math
import re
import struct
import sys
import zipfile
import zlib
import xml.etree.ElementTree as ET
from array import array
from itertools import compress
from xml.parsers import expat

UNITS_MM = {"micron": 0.001, "millimeter": 1.0, "centimeter": 10.0,
            "inch": 25.4, "foot": 304.8, "meter": 1000.0}

MAX_ENTRIES = 10000
MAX_MODEL_FILES = 2000
MAX_PLACEMENTS = 200_000       # colocaciones de piezas (evita bombas de componentes anidados)
MAX_COMPONENT_DEPTH = 16
MEMORY_RESERVE = 256 * 1024 * 1024   # memoria que siempre se deja libre para el sistema
MEMORY_CHECK_EVERY = 1 << 16         # cada cuántos elementos leídos se mira la memoria
MESH_MAGIC = b"R3DMESH1"
MAX_XML_DEPTH = 64
MAX_SMALL_XML = 16 * 1024 * 1024
CHUNK = 256 * 1024

PRINTABLE_SUBTYPES = {"normal_part", ""}
UNSUPPORTED_GEOMETRY = {"beamlattice": "rejillas de vigas (Beam Lattice)",
                        "displacementmesh": "mallas de desplazamiento",
                        "levelset": "superficies implícitas (level set)",
                        "volumedata": "datos volumétricos",
                        "slicestack": "pilas de cortes (Slice)"}

IDENTITY = (1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0)


class Error3MF(ValueError):
    """El 3MF no se puede usar (mensaje apto para mostrar al usuario)."""


# ------------------------------------------------------------ memoria disponible

def memoria_disponible():
    """Bytes de memoria disponibles según Linux, o None si no se puede saber."""
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return None


def comprobar_memoria(needed=0):
    free = memoria_disponible()
    if free is not None and free - needed < MEMORY_RESERVE:
        raise Error3MF(f"El servidor no tiene memoria libre suficiente para preparar este modelo "
                       f"(quedan {free / 1048576:.0f} MB). Cierra otros programas del servidor o "
                       "simplifica la malla.")


# ------------------------------------------------------------ lectura con límites

class _Budget:
    def __init__(self, max_bytes):
        self.max_bytes = max_bytes
        self.used = 0

    def take(self, n, name):
        self.used += n
        if self.used > self.max_bytes:
            raise Error3MF(f"Al descomprimir, el 3MF supera el límite de "
                           f"{self.max_bytes / 1048576:.0f} MB (al leer «{name}»). "
                           "Puede ser un archivo dañado o malicioso.")


def _chunks(zf, info, budget):
    try:
        with zf.open(info) as f:
            while True:
                chunk = f.read(CHUNK)
                if not chunk:
                    return
                budget.take(len(chunk), info.filename)
                yield chunk
    except (zipfile.BadZipFile, zlib.error, EOFError) as e:
        raise Error3MF(f"El ZIP del 3MF está dañado («{info.filename}»: {e}).")
    except NotImplementedError:
        raise Error3MF(f"«{info.filename}» usa un método de compresión no admitido.")


def _read_small(zf, info, budget, limit=MAX_SMALL_XML):
    if info.file_size > limit:
        raise Error3MF(f"«{info.filename}» es demasiado grande ({info.file_size} bytes).")
    data = bytearray()
    for chunk in _chunks(zf, info, budget):
        data += chunk
        if len(data) > limit:
            raise Error3MF(f"«{info.filename}» es demasiado grande.")
    return bytes(data)


def _safe_xml(data, name):
    head = data[:4096].lower()
    if b"<!doctype" in head or b"<!entity" in data.lower():
        raise Error3MF(f"«{name}» contiene declaraciones DOCTYPE/ENTITY, que no se admiten.")
    try:
        return ET.fromstring(data)
    except ET.ParseError as e:
        raise Error3MF(f"XML mal formado en «{name}»: {e}.")


def _local(tag):
    return tag.rsplit("}", 1)[-1].rsplit(" ", 1)[-1]


# ------------------------------------------------------------ transformaciones

def _parse_transform(text, unit_scale, where):
    if not text:
        return IDENTITY
    parts = text.split()
    if len(parts) != 12:
        raise Error3MF(f"Transformación no válida en {where}: se esperaban 12 números.")
    try:
        vals = [float(p) for p in parts]
    except ValueError:
        raise Error3MF(f"Transformación no válida en {where}: contiene algo que no es un número.")
    if not all(math.isfinite(v) for v in vals):
        raise Error3MF(f"Transformación no válida en {where}: contiene NaN o infinito.")
    for k in (9, 10, 11):                  # la traslación va en las unidades del archivo
        vals[k] *= unit_scale
    return tuple(vals)


def _compose(a, b):
    """Aplica primero `a` y después `b` (convención 3MF de vector fila: p' = p·M + t)."""
    out = [0.0] * 12
    for i in range(3):
        for j in range(3):
            out[i * 3 + j] = sum(a[i * 3 + k] * b[k * 3 + j] for k in range(3))
    for j in range(3):
        out[9 + j] = sum(a[9 + k] * b[k * 3 + j] for k in range(3)) + b[9 + j]
    return tuple(out)


def _det(m):
    return (m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
            + m[2] * (m[3] * m[7] - m[4] * m[6]))


# ------------------------------------------------------------ archivo .model

class _Model:
    def __init__(self):
        self.unit = "millimeter"
        self.objects = {}        # id -> dict
        self.items = []          # (objectid, transform, path)
        self.metadata = {}


class _Counters:
    def __init__(self):
        self.elements = 0
        self.files = 0
        self.placements = 0

    def tick(self):
        self.elements += 1
        if self.elements % MEMORY_CHECK_EVERY == 0:
            comprobar_memoria()


def _parse_model(zf, info, path, budget, counters):
    counters.files += 1
    if counters.files > MAX_MODEL_FILES:
        raise Error3MF("El 3MF referencia demasiados archivos de modelo.")
    model = _Model()
    scale = [1.0]
    stack = []
    cur = [None]
    meta = [None, []]
    where = f"«{info.filename}»"

    def doctype(*_a):
        raise Error3MF(f"{where} contiene DOCTYPE, que no se admite.")

    def start(name, attrs):
        local = name.rsplit(" ", 1)[-1]
        stack.append(local)
        if len(stack) > MAX_XML_DEPTH:
            raise Error3MF(f"{where} tiene demasiados niveles de anidamiento.")
        obj = cur[0]
        if local == "vertex" and obj is not None:
            try:
                x, y, z = float(attrs["x"]), float(attrs["y"]), float(attrs["z"])
            except (KeyError, ValueError):
                raise Error3MF(f"Vértice no válido en el objeto {obj['id']} de {where}.")
            if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
                raise Error3MF(f"El objeto {obj['id']} de {where} tiene coordenadas NaN o infinitas.")
            s = scale[0]
            obj["verts"].extend((x * s, y * s, z * s))
            counters.tick()
        elif local == "triangle" and obj is not None:
            try:
                obj["tris"].extend((int(attrs["v1"]), int(attrs["v2"]), int(attrs["v3"])))
            except (KeyError, ValueError, OverflowError):
                raise Error3MF(f"Triángulo no válido en el objeto {obj['id']} de {where}.")
            counters.tick()
        elif local == "component" and obj is not None:
            oid = attrs.get("objectid", "")
            ref = next((v for k, v in attrs.items() if k.rsplit(" ", 1)[-1] == "path"), None)
            obj["comps"].append((oid, _parse_transform(attrs.get("transform"), scale[0],
                                                       f"un componente de {where}"),
                                 _norm_path(ref) if ref else path))
        elif local == "item" and len(stack) >= 2 and stack[-2] == "build":
            oid = attrs.get("objectid", "")
            ref = next((v for k, v in attrs.items() if k.rsplit(" ", 1)[-1] == "path"), None)
            model.items.append((oid, _parse_transform(attrs.get("transform"), scale[0],
                                                      f"la placa de construcción de {where}"),
                                _norm_path(ref) if ref else path))
        elif local == "object":
            obj = {"id": attrs.get("id", ""), "type": attrs.get("type", "model"),
                   "name": attrs.get("name", ""), "verts": array("d"), "tris": array("I"),
                   "comps": [], "unsupported": set()}
            if attrs.get("slicestackid"):
                obj["unsupported"].add("slicestack")
            cur[0] = obj
        elif local in UNSUPPORTED_GEOMETRY and obj is not None:
            obj["unsupported"].add(local)
        elif local == "model" and len(stack) == 1:
            unit = attrs.get("unit", "millimeter")
            if unit not in UNITS_MM:
                raise Error3MF(f"Unidad desconocida «{unit[:20]}» en {where}.")
            model.unit = unit
            scale[0] = UNITS_MM[unit]
        elif local == "metadata" and len(stack) == 2:
            meta[0] = attrs.get("name", "")
            meta[1] = []

    def end(name):
        local = stack.pop()
        if local == "object" and cur[0] is not None:
            obj = cur[0]
            nv = len(obj["verts"]) // 3
            if obj["tris"] and max(obj["tris"]) >= nv:
                raise Error3MF(f"El objeto {obj['id']} de {where} tiene triángulos que apuntan a "
                               "vértices inexistentes.")
            model.objects[obj["id"]] = obj
            cur[0] = None
        elif local == "metadata" and meta[0] is not None:
            model.metadata[meta[0]] = "".join(meta[1]).strip()[:200]
            meta[0] = None

    def chars(text):
        if meta[0] is not None:
            meta[1].append(text)

    p = expat.ParserCreate(namespace_separator=" ")
    p.StartDoctypeDeclHandler = doctype
    p.EntityDeclHandler = doctype
    p.StartElementHandler = start
    p.EndElementHandler = end
    p.CharacterDataHandler = chars
    p.buffer_text = True
    try:
        for chunk in _chunks(zf, info, budget):
            p.Parse(chunk, False)
        p.Parse(b"", True)
    except expat.ExpatError as e:
        raise Error3MF(f"XML mal formado en {where}: {expat.ErrorString(e.code)} "
                       f"(línea {e.lineno}).")
    return model


def _norm_path(p):
    return p.lstrip("/")


# ------------------------------------------------------------ placas (Bambu/Orca)

def _read_config(zf, names, budget):
    """Devuelve (placas, objetos) de Metadata/model_settings.config, o (None, {}) si no existe."""
    info = names.get("metadata/model_settings.config")
    if info is None:
        return None, {}
    root = _safe_xml(_read_small(zf, info, budget), info.filename)
    objects = {}
    for o in root.iter():
        if _local(o.tag) != "object":
            continue
        oid = o.get("id", "")
        name = next((m.get("value", "") for m in o if _local(m.tag) == "metadata"
                     and m.get("key") == "name"), "")
        parts = {}
        for part in o:
            if _local(part.tag) == "part":
                parts[part.get("id", "")] = part.get("subtype", "normal_part")
        objects[oid] = {"name": name, "parts": parts}
    plates = []
    for pl in root.iter():
        if _local(pl.tag) != "plate":
            continue
        meta = {m.get("key"): m.get("value", "") for m in pl if _local(m.tag) == "metadata"}
        instances = []
        for mi in pl:
            if _local(mi.tag) != "model_instance":
                continue
            mm = {m.get("key"): m.get("value", "") for m in mi if _local(m.tag) == "metadata"}
            instances.append((mm.get("object_id", ""), mm.get("instance_id", "0")))
        pid = re.sub(r"\D", "", meta.get("plater_id", "")) or str(len(plates) + 1)
        plates.append({"id": pid[:4], "nombre": (meta.get("plater_name") or "").strip()[:80],
                       "instancias": instances})
    return (plates or None), objects


# ------------------------------------------------------------ función principal

def leer_3mf(data, max_descomprimido):
    """Lee un 3MF. Devuelve {"info", "placas", "mallas"}; lanza Error3MF si no sirve.

    mallas[id_placa] = malla indexada en mm, little-endian: "R3DMESH1", nº de vértices y nº de
    triángulos (uint32), vértices (3 float32) e índices (3 uint32 por triángulo).
    """
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, zipfile.LargeZipFile, ValueError, OSError):
        raise Error3MF("No es un 3MF válido: no se puede abrir como archivo ZIP.")
    infos = zf.infolist()
    if len(infos) > MAX_ENTRIES:
        raise Error3MF(f"El 3MF contiene demasiados archivos ({len(infos)}).")
    for i in infos:
        if i.flag_bits & 0x1:
            raise Error3MF("El 3MF está cifrado con contraseña; no se puede leer.")
    names = {i.filename.lower(): i for i in infos}
    budget = _Budget(max_descomprimido)
    has_gcode = any(re.fullmatch(r"metadata/plate_\d+\.gcode", n) for n in names)

    # 1) Modelo raíz, indicado en _rels/.rels (si no, la ruta estándar).
    root_path = "3D/3dmodel.model"
    rels = names.get("_rels/.rels")
    if rels is not None:
        root = _safe_xml(_read_small(zf, rels, budget), rels.filename)
        for r in root:
            if r.get("Type", "").endswith("/3dmodel") and r.get("Target"):
                root_path = _norm_path(r.get("Target"))
                break
    if root_path.lower() not in names:
        if has_gcode:
            raise Error3MF("Este 3MF es un archivo laminado (solo G-code) y no incluye el modelo 3D. "
                           "En Bambu Studio usa «Archivo > Guardar proyecto» o «Exportar > "
                           "Exportar todos los objetos como 3MF».")
        raise Error3MF("No es un 3MF válido: falta el modelo 3D (3D/3dmodel.model).")

    counters = _Counters()
    models = {}

    def get_model(path):
        key = path.lower()
        if key not in models:
            info = names.get(key)
            if info is None:
                raise Error3MF(f"El 3MF referencia «{path[:80]}», que no está en el archivo.")
            models[key] = _parse_model(zf, info, info.filename, budget, counters)
        return models[key]

    root_model = get_model(root_path)
    config_plates, config_objects = _read_config(zf, names, budget)

    # 2) Recorrido de cada item de la placa de construcción.
    def gather(path, oid, transform, depth, visiting, skip_parts, out, notes):
        counters.placements += 1
        if counters.placements > MAX_PLACEMENTS:
            raise Error3MF("El 3MF coloca demasiadas copias de piezas; puede estar dañado o ser malicioso.")
        if depth > MAX_COMPONENT_DEPTH:
            raise Error3MF("Los componentes del 3MF están anidados demasiado profundamente.")
        key = (path.lower(), oid)
        if key in visiting:
            raise Error3MF("El 3MF tiene componentes que se referencian a sí mismos (ciclo).")
        obj = get_model(path).objects.get(oid)
        if obj is None:
            raise Error3MF(f"El 3MF referencia el objeto {oid[:20]}, que no existe.")
        if obj["type"] in ("other", "support", "solidsupport"):
            notes["omitidos"] += 1
            return
        notes["no_compatibles"].update(obj["unsupported"])
        if obj["tris"]:
            out.append((obj, transform))
        for cid, ctrans, cpath in obj["comps"]:
            if depth == 0 and skip_parts and skip_parts.get(cid, "normal_part") not in PRINTABLE_SUBTYPES:
                notes["omitidos"] += 1
                continue
            gather(cpath, cid, _compose(ctrans, transform), depth + 1,
                   visiting | {key}, None, out, notes)

    items = []
    seen = {}
    for oid, trans, path in root_model.items:
        n = seen.get(oid, 0)
        seen[oid] = n + 1
        items.append({"oid": oid, "inst": str(n), "transform": trans, "path": path})
    if not items:
        if has_gcode:
            raise Error3MF("Este 3MF es un archivo laminado (G-code) y su placa de construcción "
                           "está vacía: no incluye el modelo 3D.")
        raise Error3MF("El 3MF no tiene ningún objeto en la placa de construcción (<build> vacío).")

    # 3) Agrupar items por placa.
    if config_plates:
        plates = []
        assigned = set()
        for pl in config_plates:
            chosen = []
            for oid, inst in pl["instancias"]:
                match = [i for i in items if i["oid"] == oid and i["inst"] == inst]
                if not match:                       # instancia no localizable: todo el objeto
                    match = [i for i in items if i["oid"] == oid]
                for m in match:
                    if id(m) not in {id(c) for c in chosen}:
                        chosen.append(m)
                        assigned.add(id(m))
            plates.append({"id": pl["id"], "nombre": pl["nombre"] or f"Placa {pl['id']}",
                           "items": chosen})
        rest = [i for i in items if id(i) not in assigned]
        if rest:
            plates.append({"id": "0", "nombre": "Objetos fuera de las placas", "items": rest})
    else:
        plates = [{"id": "1", "nombre": "Escena completa", "items": items}]

    # 4) Geometría de cada placa, en mm y coordenadas del proyecto.
    result_plates, meshes = [], {}
    used_ids = set()
    for pl in plates:
        pid = pl["id"]
        while pid in used_ids:
            pid = str(int(pid) + 100)
        used_ids.add(pid)
        verts, faces = array("f"), array("I")
        notes = {"omitidos": 0, "no_compatibles": set()}
        names_in_plate = []
        for it in pl["items"]:
            cfg = config_objects.get(it["oid"], {})
            robj = get_model(it["path"]).objects.get(it["oid"])
            label = cfg.get("name") or (robj or {}).get("name") or f"objeto {it['oid']}"
            names_in_plate.append(label[:80])
            pieces = []
            gather(it["path"], it["oid"], it["transform"], 0, frozenset(),
                   cfg.get("parts"), pieces, notes)
            for obj, m in pieces:
                _append_mesh(verts, faces, obj, m)
        entry = {"id": pid, "nombre": pl["nombre"], "objetos": names_in_plate,
                 "triangulos": len(faces) // 3, "piezas_omitidas": notes["omitidos"]}
        if len(faces):
            bb = _bounds(verts, faces)
            if not all(math.isfinite(v) for v in bb):
                raise Error3MF(f"La placa {pid} tiene coordenadas fuera de rango tras aplicar las "
                               "transformaciones.")
            dims = [bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]]
            entry.update({"dimensiones_mm": [round(d, 2) for d in dims],
                          "caja_min": [round(v, 2) for v in bb[:3]],
                          "caja_max": [round(v, 2) for v in bb[3:]]})
            if max(dims) <= 0:
                entry["error"] = "Su geometría no tiene volumen (todos los puntos coinciden)."
            elif max(dims) < 2:
                entry["aviso"] = "Mide menos de 2 mm: ¿unidades correctas?"
            elif max(dims) > 1000:
                entry["aviso"] = "Mide más de 1 m: ¿unidades correctas?"
            if "error" not in entry:
                meshes[pid] = _mesh_bytes(verts, faces)
        else:
            entry["error"] = _empty_reason(pl, notes)
        result_plates.append(entry)

    usable = [p for p in result_plates if "error" not in p]
    if not usable:
        reasons = "; ".join(f"{p['nombre']}: {p['error']}" for p in result_plates)
        extra = " Además es un archivo laminado (G-code)." if has_gcode else ""
        raise Error3MF(f"El 3MF no contiene geometría compatible para revisar. {reasons}{extra}")

    info = {"formato": "3MF", "unidad": root_model.unit,
            "aplicacion": root_model.metadata.get("Application", "")[:80],
            "placas": len(result_plates), "placas_con_geometria": len(usable),
            "triangulos": sum(p["triangulos"] for p in usable),
            "con_gcode": has_gcode,
            "descomprimido_bytes": budget.used}
    return {"info": info, "placas": result_plates, "mallas": meshes}


def _append_mesh(verts, faces, obj, m):
    """Añade una pieza ya colocada: vértices transformados e índices desplazados."""
    v, tris = obj["verts"], obj["tris"]
    comprobar_memoria(3 * (len(v) + len(tris)) * 4)
    base = len(verts) // 3
    if base + len(v) // 3 > 0xFFFFFFFF:
        raise Error3MF("La placa tiene más vértices de los que admite el formato de la vista previa.")
    xs, ys, zs = v[0::3], v[1::3], v[2::3]
    placed = array("f", bytes(4 * len(v)))
    for k in range(3):
        a, b, c, t = m[k], m[3 + k], m[6 + k], m[9 + k]
        try:
            placed[k::3] = array("f", (x * a + y * b + z * c + t for x, y, z in zip(xs, ys, zs)))
        except OverflowError:
            raise Error3MF("Coordenadas fuera de rango tras aplicar las transformaciones.")
    verts.extend(placed)
    idx = array("I", (i + base for i in tris)) if base else array("I", tris)
    if _det(m) < 0:                         # espejo: invertir el orden para conservar las normales
        idx[1::3], idx[2::3] = idx[2::3], idx[1::3]
    faces.extend(idx)


def _bounds(verts, faces):
    """Caja que ocupa la malla, contando solo los vértices que usa algún triángulo."""
    used = bytearray(len(verts) // 3)
    for i in faces:
        used[i] = 1
    lo, hi = [], []
    for k in range(3):
        axis = array("f", compress(verts[k::3], used))
        lo.append(min(axis))
        hi.append(max(axis))
    return lo + hi


def _mesh_bytes(verts, faces):
    header = MESH_MAGIC + struct.pack("<II", len(verts) // 3, len(faces) // 3)
    if sys.byteorder != "little":
        verts, faces = array("f", verts), array("I", faces)
        verts.byteswap()
        faces.byteswap()
    return b"".join((header, memoryview(verts), memoryview(faces)))


def _empty_reason(plate, notes):
    if not plate["items"]:
        return "La placa está vacía."
    if notes["no_compatibles"]:
        kinds = ", ".join(sorted(UNSUPPORTED_GEOMETRY[k] for k in notes["no_compatibles"]))
        return f"Sus objetos usan geometría no compatible con la vista previa ({kinds})."
    if notes["omitidos"]:
        return ("Solo contiene piezas que no se imprimen (modificadores, volúmenes negativos o "
                "soportes).")
    return "Sus objetos no contienen mallas de triángulos."
