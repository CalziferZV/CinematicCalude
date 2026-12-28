"""Dibuja frente, perfil y espalda de un modelo en un PNG, sin gráfica ni dependencias.

Sirve para mandar las vistas por Telegram desde un servidor sin pantalla. Usa las mismas
orientaciones, escala común y colores que el visor web. Para que un modelo de más de un millón de
triángulos no tarde una eternidad, primero se averigua qué triángulo se ve en cada píxel y solo se
calcula el color de esos.
"""
import math
import re
import struct
import sys
import zlib
from array import array

PANEL = 400                  # lado de cada vista en el PNG final
SMOOTH = 2                   # se dibuja al doble y se reduce, para suavizar los bordes
BACKGROUND = (246, 247, 249)
CURRENT = (0.78, 0.62, 0.46)
OTHER = (0.31, 0.50, 0.82)   # la otra versión, al superponerlas
VIEWS = (0, 90, 180)         # frente, perfil, espalda (grados alrededor de Z)
_L = math.sqrt(0.35 ** 2 + 1 + 0.55 ** 2)
LIGHT = (0.35 / _L, -1 / _L, 0.55 / _L)


def _array(kind, data):
    a = array(kind)
    a.frombytes(data)
    if sys.byteorder != "little":
        a.byteswap()
    return a


def leer_malla(data, is_stl=False):
    """(xs, ys, zs, índices) desde la malla de una placa o desde un STL."""
    if is_stl:
        n = struct.unpack_from("<I", data, 80)[0] if len(data) >= 84 else -1
        if 84 + n * 50 == len(data):
            pos = array("f", bytes(36 * n))
            for i, rec in enumerate(struct.iter_unpack("<12x9f2x", memoryview(data)[84:])):
                pos[i * 9:i * 9 + 9] = array("f", rec)
        else:
            pos = array("f", (float(v) for m in re.finditer(rb"(?i)vertex\s+(\S+)\s+(\S+)\s+(\S+)", data)
                              for v in m.groups()))
        idx = None
    elif data[:8] == b"R3DMESH1":
        nv, nt = struct.unpack_from("<II", data, 8)
        pos, idx = _array("f", data[16:16 + nv * 12]), _array("I", data[16 + nv * 12:])
    else:                                    # vista guardada por versiones anteriores
        pos, idx = _array("f", data), None
    return pos[0::3], pos[1::3], pos[2::3], idx or range(len(pos) // 3)


def _box(mesh):
    return [(min(a), max(a)) for a in mesh[:3]]


def _frames(meshes):
    """Misma escala para todas; mismo centro si ocupan la misma zona (igual que el visor web)."""
    boxes = [_box(m) for m in meshes]
    side = lambda b: max(hi - lo for lo, hi in b) or 1.0
    union = [(min(b[k][0] for b in boxes), max(b[k][1] for b in boxes)) for k in range(3)]
    biggest = max(map(side, boxes))
    apart = side(union) > 1.5 * biggest
    scale = 0.9 / (biggest if apart else side(union))
    middle = lambda b: [(lo + hi) / 2 for lo, hi in b]
    return [(middle(b if apart else union), scale) for b in boxes]


def _draw_view(meshes, frames, degrees, size):
    """Lista de píxeles (r, g, b) de una vista, de size×size."""
    turn = round(degrees / 90) % 4
    depth = array("f", [math.inf]) * (size * size)
    winner = array("q", [-1]) * (size * size)
    projected = []
    for layer, (mesh, (center, scale)) in enumerate(zip(meshes, frames)):
        xs, ys, zs, idx = mesh
        # Girar múltiplos de 90° es solo intercambiar ejes: (horizontal, profundidad).
        h, hs, d, ds = ((xs, 1, ys, 1), (ys, -1, xs, 1), (xs, -1, ys, -1), (ys, 1, xs, -1))[turn]
        hc, dc = (center[0], center[1]) if turn % 2 == 0 else (center[1], center[0])
        k = scale * size
        px = [(v - hc) * hs * k + size / 2 for v in h]
        py = [size / 2 - (v - center[2]) * k for v in zs]
        pd = [(v - dc) * ds * k + layer * 1.5 for v in d]      # la vigente gana donde coinciden
        projected.append((px, py, pd))
        ix, iy = [int(v) for v in px], [int(v) for v in py]
        base = layer << 40
        for t, (a, b, c) in enumerate(zip(idx[0::3], idx[1::3], idx[2::3])):
            xa, xb, xc, ya, yb, yc = ix[a], ix[b], ix[c], iy[a], iy[b], iy[c]
            if xa == xb == xc and ya == yb == yc:              # cabe en un píxel: lo normal en mallas densas
                p, z = ya * size + xa, pd[a]
                if z < depth[p]:
                    depth[p], winner[p] = z, base + t
                continue
            ax, ay, bx, by, cx, cy = px[a], py[a], px[b], py[b], px[c], py[c]
            area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            za, zb, zc = pd[a], pd[b], pd[c]
            # Los vértices siempre se pintan, para que no queden agujeros entre triángulos finos.
            for x, y, z in ((xa, ya, za), (xb, yb, zb), (xc, yc, zc)):
                p = y * size + x
                if z < depth[p]:
                    depth[p], winner[p] = z, base + t
            if abs(area) < 1e-9:
                continue
            zx = ((zb - za) * (cy - ay) - (zc - za) * (by - ay)) / area      # pendiente de profundidad
            zy = ((zc - za) * (bx - ax) - (zb - za) * (cx - ax)) / area
            edges = ((ax, ay, bx, by), (bx, by, cx, cy), (cx, cy, ax, ay))
            for y in range(max(0, min(ya, yb, yc)), min(size - 1, max(ya, yb, yc)) + 1):
                mid = y + 0.5
                left, right = math.inf, -math.inf
                for x0, y0, x1, y1 in edges:
                    if (y0 <= mid) != (y1 <= mid):
                        x = x0 + (mid - y0) * (x1 - x0) / (y1 - y0)
                        if x < left: left = x
                        if x > right: right = x
                if left > right:
                    continue
                first, last = max(0, math.ceil(left - 0.5)), min(size - 1, math.floor(right - 0.5))
                z = za + (first + 0.5 - ax) * zx + (mid - ay) * zy
                for p in range(y * size + first, y * size + last + 1):
                    if z < depth[p]:
                        depth[p], winner[p] = z, base + t
                    z += zx
    colors, out = {-1: BACKGROUND}, []
    for w in winner:
        c = colors.get(w)
        if c is None:
            layer, t = w >> 40, w & ((1 << 40) - 1)
            px, py, pd = projected[layer]
            idx = meshes[layer][3]
            a, b, c = idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]
            # Ejes de la vista: x a la derecha, y hacia dentro, z arriba.
            ux, uy, uz = px[b] - px[a], pd[b] - pd[a], py[a] - py[b]
            vx, vy, vz = px[c] - px[a], pd[c] - pd[a], py[a] - py[c]
            nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            if ny > 0:
                length = -length
            nx, ny, nz = nx / length, ny / length, nz / length
            shade = 0.28 + 0.72 * max(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2], 0.0)
            rim = (1 - abs(ny)) ** 3 * 0.12
            c = colors[w] = tuple(min(255, int(255 * (v * shade + rim))) for v in (OTHER if layer else CURRENT))
        out.append(c)
    return out


def _reduce(pixels, size, factor):
    """Filas de bytes RGB, promediando bloques de factor×factor."""
    rows = []
    n = factor * factor
    for y in range(0, size, factor):
        row = bytearray()
        lines = [pixels[(y + j) * size:(y + j + 1) * size] for j in range(factor)]
        for x in range(0, size, factor):
            block = [p for line in lines for p in line[x:x + factor]]
            row += bytes(sum(p[k] for p in block) // n for k in range(3))
        rows.append(bytes(row))
    return rows


def _png(rows, width):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, len(rows), 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + r for r in rows), 6)) + chunk(b"IEND", b""))


def dibujar(meshes, turn=0, panel=PANEL):
    """PNG con frente, perfil y espalda. Con dos mallas, la segunda asoma en azul donde sobresale."""
    frames = _frames(meshes)
    size = panel * SMOOTH
    views = [_reduce(_draw_view(meshes, frames, v + turn, size), size, SMOOTH) for v in VIEWS]
    gap = bytes((217, 221, 228)) * 2
    rows = [gap.join(r) for r in zip(*views)]
    return _png(rows, panel * len(VIEWS) + 2 * (len(VIEWS) - 1))
