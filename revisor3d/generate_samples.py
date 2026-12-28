#!/usr/bin/env python3
"""Genera los modelos 3D de ejemplo.

  figura_v1.stl  -> versión inicial: nariz demasiado larga y caída (se nota de perfil)
  figura_v2.stl  -> versión de ejemplo "corregida": nariz más corta y recta
  proyecto_v1.3mf, proyecto_v2.3mf -> los mismos modelos como proyecto con la estructura de
      Bambu Studio (piezas en 3D/Objects/, placas en Metadata/model_settings.config):
      placa 1 = figura (con un modificador que no se imprime), placa 2 = peana de repuesto.
      Son SINTÉTICOS: imitan la estructura, no los ha exportado Bambu Studio.

Son mallas de demostración hechas con primitivas solapadas (esferas, elipsoides,
cilindros). Sirven para ver y comparar, NO están preparadas para imprimir.

Ejes: Z hacia arriba, la figura mira hacia -Y (frente). Unidades: milímetros.
Solo usa la biblioteca estándar de Python.
"""
import math
import struct
import sys
import zipfile
from pathlib import Path

SEG = 40     # segmentos alrededor
RINGS = 20   # anillos de polo a polo


def rot_x(p, a):
    x, y, z = p
    c, s = math.cos(a), math.sin(a)
    return (x, y * c - z * s, y * s + z * c)


def rot_z(p, a):
    x, y, z = p
    c, s = math.cos(a), math.sin(a)
    return (x * c - y * s, x * s + y * c, z)


def ellipsoid(center, radii, tilt_x=0.0, rot=0.0, seg=SEG, rings=RINGS):
    """Elipsoide (o esfera) como lista de triángulos."""
    cx, cy, cz = center
    rx, ry, rz = radii
    grid = []
    for i in range(rings + 1):
        th = math.pi * i / rings
        row = []
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            p = (rx * math.sin(th) * math.cos(ph),
                 ry * math.sin(th) * math.sin(ph),
                 rz * math.cos(th))
            p = rot_z(rot_x(p, tilt_x), rot)
            row.append((p[0] + cx, p[1] + cy, p[2] + cz))
        grid.append(row)
    tris = []
    for i in range(rings):
        for j in range(seg):
            a = grid[i][j]
            b = grid[i][(j + 1) % seg]
            c = grid[i + 1][j]
            d = grid[i + 1][(j + 1) % seg]
            if i != 0:
                tris.append((a, c, b))
            if i != rings - 1:
                tris.append((b, c, d))
    return tris


def cylinder(center, r, h, seg=SEG):
    """Cilindro vertical con tapas; center = centro de la base."""
    cx, cy, cz = center
    ring = [(cx + r * math.cos(2 * math.pi * j / seg),
             cy + r * math.sin(2 * math.pi * j / seg)) for j in range(seg)]
    tris = []
    top, bot = (cx, cy, cz + h), (cx, cy, cz)
    for j in range(seg):
        x0, y0 = ring[j]
        x1, y1 = ring[(j + 1) % seg]
        a, b = (x0, y0, cz), (x1, y1, cz)
        c, d = (x0, y0, cz + h), (x1, y1, cz + h)
        tris += [(a, b, d), (a, d, c), (top, c, d), (bot, b, a)]
    return tris


def figure(nose_len, nose_droop_deg, nose_z):
    """Figura estilizada tipo 'busto con cuerpo' (~80 mm de alto)."""
    t = []
    t += cylinder((0, 0, 0), 22, 4)                         # peana
    t += ellipsoid((0, 0, 24), (15, 11, 20))                # cuerpo
    t += ellipsoid((-16, 0, 30), (4.5, 4.5, 13), tilt_x=0, rot=0)   # brazo izq.
    t += ellipsoid((16, 0, 30), (4.5, 4.5, 13))             # brazo der.
    t += ellipsoid((0, 0, 47), (6, 6, 5))                   # cuello
    t += ellipsoid((0, 0, 60), (12, 12, 13))                # cabeza
    t += ellipsoid((-12, 1, 61), (2.5, 4, 5))               # oreja izq.
    t += ellipsoid((12, 1, 61), (2.5, 4, 5))                # oreja der.
    t += ellipsoid((-4.5, -10.6, 63), (1.8, 1.2, 1.8))      # ojo izq.
    t += ellipsoid((4.5, -10.6, 63), (1.8, 1.2, 1.8))       # ojo der.
    t += ellipsoid((0, 9, 66), (11, 7, 7))                  # moño (espalda)
    # Nariz: elipsoide alargado hacia -Y, inclinado hacia abajo.
    droop = math.radians(nose_droop_deg)
    half = nose_len / 2
    cy = -11 - half * math.cos(droop) + 1.5
    cz = nose_z - half * math.sin(droop)
    t += ellipsoid((0, cy, cz), (2.4, half, 2.4), tilt_x=-droop)
    return t


def write_stl(path, tris, name):
    with open(path, "wb") as f:
        header = name.encode("ascii")[:80].ljust(80, b" ")
        f.write(header)
        f.write(struct.pack("<I", len(tris)))
        for a, b, c in tris:
            ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
            vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
            nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            f.write(struct.pack("<12fH", nx / ln, ny / ln, nz / ln,
                                *a, *b, *c, 0))


# ------------------------------------------------------------------ 3MF

NS_CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
NS_PROD = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06"
BED = 256.0                 # placa de 256 mm (serie X1/P1)
PLATE_STRIDE = BED * 1.2    # separación entre placas en la escena de Bambu Studio


def indexed(tris):
    """Malla indexada (vértices únicos + índices) a partir de triángulos sueltos."""
    index, verts, faces = {}, [], []
    for t in tris:
        f = []
        for p in t:
            key = (round(p[0], 5), round(p[1], 5), round(p[2], 5))
            if key not in index:
                index[key] = len(verts)
                verts.append(key)
            f.append(index[key])
        faces.append(f)
    return verts, faces


def mesh_xml(tris, scale=1.0):
    verts, faces = indexed(tris)
    out = ["<mesh><vertices>"]
    out += [f'<vertex x="{x * scale:.5f}" y="{y * scale:.5f}" z="{z * scale:.5f}"/>' for x, y, z in verts]
    out.append("</vertices><triangles>")
    out += [f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in faces]
    out.append("</triangles></mesh>")
    return "\n".join(out)


def transform_str(tx, ty, tz=0.0):
    return f"1 0 0 0 1 0 0 0 1 {tx:.3f} {ty:.3f} {tz:.3f}"


def write_3mf_bambu(path, plates, title="Proyecto demo"):
    """plates = [[{"name", "parts": [(name, tris, subtype)], "x", "y"}...], ...] (una lista por placa)."""
    files = {}
    resources, build, cfg_objects, cfg_plates = [], [], [], []
    obj_id = 1
    for p_idx, plate in enumerate(plates):
        ox = (p_idx % 2) * PLATE_STRIDE       # placa 1 en x=0, placa 2 a su derecha
        instances = []
        for o in plate:
            sub = f"3D/Objects/object_{obj_id}.model"
            parts_xml, comps, cfg_parts = [], [], []
            for k, (pname, tris, subtype) in enumerate(o["parts"], start=1):
                parts_xml.append(f'<object id="{k}" type="model">{mesh_xml(tris)}</object>')
                comps.append(f'<component p:path="/{sub}" objectid="{k}" transform="{transform_str(0, 0)}"/>')
                cfg_parts.append(f'<part id="{k}" subtype="{subtype}"><metadata key="name" value="{pname}"/></part>')
            files[sub] = (f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" '
                          f'xmlns="{NS_CORE}" xmlns:p="{NS_PROD}" requiredextensions="p">'
                          f'<resources>{"".join(parts_xml)}</resources><build/></model>')
            top = obj_id + 1000
            resources.append(f'<object id="{top}" type="model"><components>{"".join(comps)}</components></object>')
            build.append(f'<item objectid="{top}" transform="{transform_str(ox + o["x"], o["y"])}" printable="1"/>')
            cfg_objects.append(f'<object id="{top}"><metadata key="name" value="{o["name"]}"/>{"".join(cfg_parts)}</object>')
            instances.append(f'<model_instance><metadata key="object_id" value="{top}"/>'
                             f'<metadata key="instance_id" value="0"/></model_instance>')
            obj_id += 1
        cfg_plates.append(f'<plate><metadata key="plater_id" value="{p_idx + 1}"/>'
                          f'<metadata key="plater_name" value=""/>{"".join(instances)}</plate>')
    files["3D/3dmodel.model"] = (
        f'<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="{NS_CORE}" '
        f'xmlns:p="{NS_PROD}" requiredextensions="p">'
        f'<metadata name="Application">Revisor3D-ejemplo (estructura tipo BambuStudio)</metadata>'
        f'<metadata name="Title">{title}</metadata>'
        f'<resources>{"".join(resources)}</resources><build>{"".join(build)}</build></model>')
    files["Metadata/model_settings.config"] = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<config>' + "".join(cfg_objects) + "".join(cfg_plates) + "</config>")
    files["_rels/.rels"] = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
        'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
    files["[Content_Types].xml"] = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
        '<Default Extension="config" ContentType="text/xml"/></Types>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name in ["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"] + \
                    sorted(n for n in files if n.startswith("3D/Objects/")) + ["Metadata/model_settings.config"]:
            zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, files[name])


def box(x0, y0, z0, x1, y1, z1):
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
         (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    f = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
         (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]
    return [(v[a], v[b], v[c]) for a, b, c in f]


def bambu_project(nose_len, droop, nose_z):
    """Proyecto de 2 placas: figura (+ modificador) en la placa 1, peana de repuesto en la 2."""
    figura = {"name": "figura", "x": BED / 2, "y": BED / 2,
              "parts": [("figura", figure(nose_len, droop, nose_z), "normal_part"),
                        ("modificador_relleno", box(-8, -8, 10, 8, 8, 40), "modifier_part")]}
    peana = {"name": "peana_repuesto", "x": BED / 2, "y": BED / 2,
             "parts": [("peana", cylinder((0, 0, 0), 22, 4), "normal_part")]}
    return [[figura], [peana]]


def main(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    # v1: nariz larga (13 mm) y caída 35º -> defecto visible de perfil
    write_stl(out / "figura_v1.stl", figure(13, 35, 59),
              "Pedido demo - figura v1 (nariz larga y caida)")
    # v2: nariz corta (7 mm) y casi recta -> "corrección" de ejemplo
    write_stl(out / "figura_v2.stl", figure(7, 8, 58.5),
              "Pedido demo - figura v2 (nariz corregida, EJEMPLO)")
    write_3mf_bambu(out / "proyecto_v1.3mf", bambu_project(13, 35, 59), "Pedido demo v1")
    write_3mf_bambu(out / "proyecto_v2.3mf", bambu_project(7, 8, 58.5), "Pedido demo v2")
    print(f"Modelos de ejemplo escritos en {out.resolve()}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "samples")
