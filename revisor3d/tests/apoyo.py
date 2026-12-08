"""Configuración común de las pruebas: datos en un directorio temporal y servidor en un puerto libre.

Se importa antes que `server` para que REVISOR3D_DATA apunte a un directorio temporal
y las pruebas nunca toquen data/ del repositorio.
"""
import json
import os
import struct
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.mkdtemp(prefix="revisor3d-test-"))
os.environ["REVISOR3D_DATA"] = str(TMP)
sys.path.insert(0, str(ROOT))

import server  # noqa: E402
import generate_samples  # noqa: E402

assert server.DATA == TMP, "las pruebas deben usar un directorio de datos temporal"


def stl_bytes(tris, name="prueba"):
    """STL binario a partir de una lista de triángulos ((x,y,z),(x,y,z),(x,y,z))."""
    path = TMP / f".tmp-{name}.stl"
    generate_samples.write_stl(path, tris, name)
    data = path.read_bytes()
    path.unlink()
    return data


def figure_stl(nose_len, droop, name="figura"):
    return stl_bytes(generate_samples.figure(nose_len, droop, 59), name)


def cube_ascii(size=10.0):
    v = [(0, 0, 0), (size, 0, 0), (size, size, 0), (0, size, 0),
         (0, 0, size), (size, 0, size), (size, size, size), (0, size, size)]
    faces = [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
             (1, 2, 6), (1, 6, 5), (2, 3, 7), (2, 7, 6), (3, 0, 4), (3, 4, 7)]
    out = ["solid cubo"]
    for f in faces:
        out.append("  facet normal 0 0 0\n    outer loop")
        out += [f"      vertex {v[i][0]:e} {v[i][1]:e} {v[i][2]:e}" for i in f]
        out.append("    endloop\n  endfacet")
    out.append("endsolid cubo")
    return "\n".join(out).encode("ascii")


class Cliente:
    def __init__(self):
        self.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def _do(self, req):
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def get(self, path):
        return self._do(urllib.request.Request(self.base + path))

    def post(self, path, body=None, headers=None):
        req = urllib.request.Request(self.base + path, method="POST",
                                     data=json.dumps(body or {}).encode())
        req.add_header("Content-Type", "application/json")
        for k, v in (headers or {}).items():
            req.add_header(k, v)
        return self._do(req)

    def upload(self, path, data, ctype="application/octet-stream", **params):
        from urllib.parse import urlencode
        url = self.base + path + ("?" + urlencode(params) if params else "")
        req = urllib.request.Request(url, method="POST", data=data)
        req.add_header("Content-Type", ctype)
        return self._do(req)


__all__ = ["server", "TMP", "stl_bytes", "figure_stl", "cube_ascii", "Cliente", "struct"]
