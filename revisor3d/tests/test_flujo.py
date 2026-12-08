"""Pruebas del flujo de la demo (pedido ficticio y cambio simulado).

    python3 -m unittest discover -s tests -v
"""
import json
import unittest

from apoyo import TMP, Cliente, server

DEMO = "/api/pedidos/DEMO-0001"


class FlujoDemo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def setUp(self):
        self.assertEqual(self.c.post("/api/demo/reiniciar")[0], 200)

    def pedido(self):
        return self.c.get(DEMO)[1]

    def test_flujo_completo(self):
        p = self.pedido()
        self.assertEqual(p["order"]["tipo"], "demo")
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        v1 = p["versions"][0]

        st, r = self.c.post(f"{DEMO}/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 200)
        self.assertEqual(r["aprobacion"]["sha256"], v1["sha256"])
        self.assertEqual(self.pedido()["resumen"]["estado"], "aprobado")

        st, r = self.c.post(f"{DEMO}/cambio", {"texto": "corrige la nariz de perfil"})
        self.assertEqual(st, 201)
        v2 = r["version"]
        self.assertTrue(v2["simulada"])
        self.assertNotEqual(v2["sha256"], v1["sha256"])

        p = self.pedido()
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertEqual(p["resumen"]["version_vigente"], "v2")
        self.assertEqual(p["resumen"]["ultima_aprobada"], "v1")
        self.assertIsNotNone(p["versions"][0]["aprobacion"])

        self.assertEqual(self.c.post(f"{DEMO}/aprobar", {"version": "v2", "sha256": v2["sha256"]})[0], 200)
        self.assertEqual(self.pedido()["resumen"]["estado"], "aprobado")

        log = (TMP / "demo" / "aprobaciones.jsonl").read_text().splitlines()
        self.assertEqual([json.loads(l)["version"] for l in log], ["v1", "v2"])

    def test_no_aprueba_version_antigua(self):
        v1 = self.pedido()["versions"][0]
        self.c.post(f"{DEMO}/cambio", {"texto": "x"})
        st, _ = self.c.post(f"{DEMO}/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 409)
        self.assertEqual(self.pedido()["resumen"]["estado"], "pendiente")

    def test_no_aprueba_con_huella_distinta(self):
        st, _ = self.c.post(f"{DEMO}/aprobar", {"version": "v1", "sha256": "0" * 64})
        self.assertEqual(st, 409)

    def test_no_aprueba_si_archivo_cambia_en_disco(self):
        v1 = self.pedido()["versions"][0]
        with open(TMP / "demo" / "versions" / v1["archivo"], "ab") as f:
            f.write(b"x")
        st, _ = self.c.post(f"{DEMO}/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        self.assertEqual(st, 409)

    def test_cambio_vacio_y_segundo_cambio(self):
        self.assertEqual(self.c.post(f"{DEMO}/cambio", {"texto": "  "})[0], 400)
        self.assertEqual(self.c.post(f"{DEMO}/cambio", {"texto": "a"})[0], 201)
        self.assertEqual(self.c.post(f"{DEMO}/cambio", {"texto": "b"})[0], 409)

    def test_demo_no_admite_stl_propio(self):
        from apoyo import cube_ascii
        st, _ = self.c.upload(f"{DEMO}/revisiones", cube_ascii())
        self.assertEqual(st, 409)

    def test_rechaza_otro_origen_y_tipo(self):
        st, _ = self.c.post(f"{DEMO}/aprobar", {}, headers={"Origin": "http://evil.example"})
        self.assertEqual(st, 403)
        st, _ = self.c.upload(f"{DEMO}/aprobar", b"{}", ctype="text/plain")
        self.assertEqual(st, 400)


if __name__ == "__main__":
    unittest.main()
