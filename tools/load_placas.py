"""Lee las placas de impresión de las medallas de Navidad (3MF de Bambu Studio).

Cada placa trae varias medallas: un objeto con nombre "NN Nombre · Nk" (posición en la
placa, nombre grabado y diseño) que referencia la malla real de la pieza. Este módulo
extrae cada medalla a un .npz (vértices en mm, triángulos) centrado en su aro, para
usar la geometría exacta en los renders.

Uso:
    python -I tools/load_placas.py <carpeta_con_los_3mf> build/medallas/mallas
"""
from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path

import numpy as np

_OBJ = re.compile(rb'<object id="(\d+)"[^>]*name="([^"]*)"[^>]*>(.*?)</object>', re.S)
_COMP = re.compile(rb'<component objectid="(\d+)"([^>]*)/>')
_VERT = re.compile(rb'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"')
_TRI = re.compile(rb'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"')
_ITEM = re.compile(rb'<item objectid="(\d+)"([^>]*)/>')
_NAME = re.compile(r"^(\d+)\s+(.+?)\s*·\s*N(\d)\s*$")


def _transform(attrs: bytes):
    m = re.search(rb'transform="([^"]+)"', attrs)
    if not m:
        return np.eye(4)
    v = [float(x) for x in m.group(1).split()]
    t = np.eye(4)
    t[:3, :3] = np.array(v[:9]).reshape(3, 3).T    # 3MF: filas = ejes (vector fila)
    t[:3, 3] = v[9:12]
    return t


def read_plate(path: Path):
    """Devuelve [(orden, nombre, diseño, vértices mm (N,3), triángulos (M,3))]."""
    data = zipfile.ZipFile(path).read("3D/3dmodel.model")
    meshes, groups = {}, {}
    for m in _OBJ.finditer(data):
        oid, name, body = int(m.group(1)), m.group(2).decode("utf-8"), m.group(3)
        if b"<mesh>" in body:
            v = np.array(_VERT.findall(body), dtype=np.float64)
            t = np.array(_TRI.findall(body), dtype=np.int64)
            meshes[oid] = (v, t)
        else:
            comps = [(int(c.group(1)), _transform(c.group(2))) for c in _COMP.finditer(body)]
            groups[oid] = (name, comps)
    out = []
    for oid, (name, comps) in groups.items():
        mm = _NAME.match(name)
        if not mm:
            raise ValueError(f"{path.name}: nombre inesperado {name!r}")
        vs, ts, base = [], [], 0
        for cid, tr in comps:
            v, t = meshes[cid]
            v = v @ tr[:3, :3].T + tr[:3, 3]
            vs.append(v)
            ts.append(t + base)
            base += len(v)
        out.append((int(mm.group(1)), mm.group(2).strip(), int(mm.group(3)),
                    np.vstack(vs), np.vstack(ts)))
    out.sort(key=lambda r: r[0])
    return out


def ring_center(v):
    """Centro y radio del aro: el ancho de la pieza es el diámetro del aro y su punto
    más bajo es el borde inferior (la anilla y el lazo sobresalen solo por arriba)."""
    xy = v[:, :2]
    x0, x1 = xy[:, 0].min(), xy[:, 0].max()
    r = (x1 - x0) / 2
    return np.array([(x0 + x1) / 2, xy[:, 1].min() + r]), float(r)


def main(argv):
    src, dst = Path(argv[0]), Path(argv[1])
    dst.mkdir(parents=True, exist_ok=True)
    index = []
    for p in sorted(src.glob("Placa_*.3mf")):
        plate = int(re.search(r"Placa_(\d+)", p.name).group(1))
        for order, name, design, v, t in read_plate(p):
            c, rad = ring_center(v)
            v = v.copy()
            v[:, 0] -= c[0]
            v[:, 1] -= c[1]
            v[:, 2] -= v[:, 2].min()
            f = dst / f"p{plate:02d}_{order}.npz"
            np.savez_compressed(f, v=v.astype(np.float32), t=t.astype(np.int32))
            ext = v.max(0) - v.min(0)
            index.append(dict(plate=plate, order=order, name=name, design=design, file=f.name,
                              radius_mm=round(rad, 3), size_mm=[round(float(x), 2) for x in ext],
                              verts=int(len(v)), tris=int(len(t))))
            print(f"placa {plate:02d} #{order} {name} N{design}: {len(v)} v, {len(t)} t, "
                  f"r={rad:.2f} mm, tamaño {ext.round(2)}", flush=True)
    (dst / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1))
    print(f"{len(index)} medallas")


if __name__ == "__main__":
    main(sys.argv[1:])
