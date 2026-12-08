#!/usr/bin/env python3
"""Genera los dos modelos 3D de ejemplo (STL binario) del pedido ficticio.

  figura_v1.stl  -> versión inicial: nariz demasiado larga y caída (se nota de perfil)
  figura_v2.stl  -> versión de ejemplo "corregida": nariz más corta y recta

Son mallas de demostración hechas con primitivas solapadas (esferas, elipsoides,
cilindros). Sirven para ver y comparar, NO están preparadas para imprimir.

Ejes: Z hacia arriba, la figura mira hacia -Y (frente). Unidades: milímetros.
Solo usa la biblioteca estándar de Python.
"""
import math
import struct
import sys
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


def main(out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    # v1: nariz larga (13 mm) y caída 35º -> defecto visible de perfil
    write_stl(out / "figura_v1.stl", figure(13, 35, 59),
              "Pedido demo - figura v1 (nariz larga y caida)")
    # v2: nariz corta (7 mm) y casi recta -> "corrección" de ejemplo
    write_stl(out / "figura_v2.stl", figure(7, 8, 58.5),
              "Pedido demo - figura v2 (nariz corregida, EJEMPLO)")
    print(f"Modelos de ejemplo escritos en {out.resolve()}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "samples")
