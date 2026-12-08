"""Pruebas del flujo de aprobación (solo biblioteca estándar).

    python3 -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = tempfile.mkdtemp(prefix="revisor3d-test-")
os.environ["REVISOR3D_DATA"] = TMP
sys.path.insert(0, str(ROOT))
import server  # noqa: E402


def call(base, path, body=None):
    req = urllib.request.Request(base + path)
    if body is not None:
        req.data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


class Flujo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.reset_state()
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()

    def setUp(self):
        call(self.base, "/api/reiniciar", {})

    def pedido(self):
        return call(self.base, "/api/pedido")[1]

    def test_flujo_completo(self):
        p = self.pedido()
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        v1 = p["versions"][0]

        st, r = call(self.base, "/api/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 200)
        self.assertEqual(r["aprobacion"]["sha256"], v1["sha256"])
        self.assertEqual(self.pedido()["resumen"]["estado"], "aprobado")

        st, r = call(self.base, "/api/cambio", {"texto": "corrige la nariz de perfil"})
        self.assertEqual(st, 201)
        v2 = r["version"]
        self.assertTrue(v2["simulada"])
        self.assertNotEqual(v2["sha256"], v1["sha256"])

        p = self.pedido()
        self.assertEqual(p["resumen"]["estado"], "pendiente")       # nueva versión => pendiente
        self.assertEqual(p["resumen"]["version_vigente"], "v2")
        self.assertEqual(p["resumen"]["ultima_aprobada"], "v1")
        self.assertIsNotNone(p["versions"][0]["aprobacion"])          # v1 sigue registrada

        st, _ = call(self.base, "/api/aprobar", {"version": "v2", "sha256": v2["sha256"]})
        self.assertEqual(st, 200)
        self.assertEqual(self.pedido()["resumen"]["estado"], "aprobado")

        log = (Path(TMP) / "aprobaciones.jsonl").read_text().splitlines()
        self.assertEqual([json.loads(l)["version"] for l in log], ["v1", "v2"])

    def test_no_aprueba_version_antigua(self):
        v1 = self.pedido()["versions"][0]
        call(self.base, "/api/cambio", {"texto": "x"})
        st, _ = call(self.base, "/api/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 409)
        self.assertEqual(self.pedido()["resumen"]["estado"], "pendiente")

    def test_no_aprueba_con_huella_distinta(self):
        st, _ = call(self.base, "/api/aprobar", {"version": "v1", "sha256": "0" * 64})
        self.assertEqual(st, 409)

    def test_no_aprueba_si_archivo_cambia_en_disco(self):
        v1 = self.pedido()["versions"][0]
        with open(Path(TMP) / "versions" / v1["archivo"], "ab") as f:
            f.write(b"x")
        st, _ = call(self.base, "/api/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 409)

    def test_cambio_vacio_y_segundo_cambio(self):
        self.assertEqual(call(self.base, "/api/cambio", {"texto": "  "})[0], 400)
        self.assertEqual(call(self.base, "/api/cambio", {"texto": "a"})[0], 201)
        self.assertEqual(call(self.base, "/api/cambio", {"texto": "b"})[0], 409)


if __name__ == "__main__":
    unittest.main()
