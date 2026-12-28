"""Pruebas del laminado: qué se puede pedir, duplicados, PC apagado, errores e invalidación.

El PC se simula con las mismas peticiones que hace windows/puente.ps1.

    python3 -m unittest discover -s tests -v
"""
import json
import struct
import unittest
import urllib.request
from unittest import mock

from apoyo import ROOT, TMP, Cliente, figure_stl, server

VISTA = b"R3DCAPA1" + struct.pack("<II", 1, 2) + struct.pack("<fI", 0.2, 0) + struct.pack("<4h2B", 0, 0, 60, 60, 2, 42) * 2
BUENO = {"programa": "02.09.02.65", "tiempo_s": 3366.0, "gramos": 6.35, "capas": 256, "tiempo_modelo_s": 2957,
         "ajustes_sha256": "a" * 64, "gcode_sha256": "b" * 64, "avisos": ["<b>ojo</b>"], "tipos": [], "perfiles": [],
         "filamentos": [{"id": "1", "nombre": "PLA Basic", "tipo": "PLA", "color": "#00AE42", "gramos": 6.35}]}


class Laminado(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()
        cls.p1 = (ROOT / "samples" / "proyecto_v1.3mf").read_bytes()
        cls.p2 = (ROOT / "samples" / "proyecto_v2.3mf").read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def setUp(self):
        for o in self.c.get("/api/pedidos")[1]["pedidos"][1:]:       # cola vacía en cada prueba
            self.c.post(f"/api/pedidos/{o['id']}/ajustes", {"archivado": True})
        server.SLICER.update(visto=0.0, programa="", equipo="")
        server.LEASES.clear()
        self.oid = self.c.upload("/api/pedidos", self.p1, nombre="a.3mf")[1]["pedido"]
        self.url = f"/api/pedidos/{self.oid}"
        self.base = {"version": "v1", "sha256": self.version()["sha256"], "placa": "1"}
        self.c.post(f"{self.url}/aprobar", self.base)

    def version(self, n=-1):
        return self.c.get(self.url)[1]["versions"][n]

    def pedir(self, **kw):
        return self.c.post(f"{self.url}/laminar", {**self.base, **kw})

    def pc(self, action, **body):
        if action == "siguiente":
            body = {"equipo": "PC", "programa": "02.09.02.65", **body}
        return self.c.post(f"/api/laminador/{action}", body)

    def tomar(self, **kw):
        return self.pc("siguiente", **kw)[1]["trabajo"]

    def laminar(self):
        self.pedir()
        t = self.tomar()
        st, r = self.pc("resultado", trabajo=t["id"], resultado=BUENO)
        self.assertEqual(st, 200, r)
        return self.version()["laminados"]["1"]

    def test_solo_placas_aprobadas_de_la_version_vigente(self):
        self.assertEqual(self.pedir(placa="2")[0], 409)                    # placa sin aprobar
        self.assertEqual(self.pedir(sha256="0" * 64)[0], 409)
        self.assertEqual(self.pedir(placa="7")[0], 409)
        self.assertIsNone(self.tomar())
        stl = self.c.upload("/api/pedidos", figure_stl(13, 35), nombre="a.stl")[1]
        body = {"version": "v1", "sha256": stl["version"]["sha256"]}
        self.c.post(f"/api/pedidos/{stl['pedido']}/aprobar", body)
        st, r = self.c.post(f"/api/pedidos/{stl['pedido']}/laminar", body)
        self.assertEqual(st, 409)
        self.assertIn("STL", r["error"])

    def test_sin_duplicados_y_resultado_unido_a_su_archivo(self):
        first, second = self.pedir(), self.pedir()
        self.assertEqual((first[0], second[0]), (201, 200))
        self.assertEqual(first[1]["trabajo"]["id"], second[1]["trabajo"]["id"])
        self.assertFalse(self.c.get(self.url)[1]["laminador"]["conectado"])       # PC apagado: queda en cola
        t = self.tomar()
        self.assertEqual((t["placa"], t["sha256"], t["version"]), (1, self.base["sha256"], "v1"))
        self.assertTrue(self.c.get(self.url)[1]["laminador"]["conectado"])
        self.assertEqual(self.pedir()[1]["trabajo"]["estado"], "en_curso")        # tampoco mientras lamina
        self.assertIsNone(self.tomar(equipo="OTRO"))                             # ni otro PC a la vez
        self.assertTrue(self.pc("latido", trabajo=t["id"])[1]["seguir"])
        st, r = self.c.upload("/api/laminador/capas", VISTA, trabajo=t["id"])
        self.assertEqual((st, r["seguir"]), (200, True))
        self.pc("resultado", trabajo=t["id"], resultado=BUENO)
        job = self.version()["laminados"]["1"]
        self.assertEqual((job["estado"], job["sha256"], job["resultado"]["tiempo_s"]), ("hecho", self.base["sha256"], 3366.0))
        short = job["id"].rsplit(".", 1)[1]
        with urllib.request.urlopen(f"{self.c.base}/capas/{self.oid}/v1/1/{short}.bin") as r:
            self.assertEqual(r.read(), VISTA)
        self.assertEqual(self.c.get(f"/capas/{self.oid}/v1/1/00000000.bin")[0], 404)
        self.assertEqual(self.pedir()[0], 200)                                   # hecho: no se repite solo
        self.assertEqual(self.pedir(repetir=True)[0], 201)
        v = self.version()
        self.assertEqual((v["laminados"]["1"]["estado"], len(v["laminados_anteriores"])), ("pendiente", 1))
        self.assertFalse(list((TMP / "pedidos" / self.oid / "versions").glob("*.capas-*")))
        self.assertEqual(self.c.get(self.url)[1]["resumen"]["estado"], "pendiente")   # laminar no aprueba nada

    def test_retirar_archivar_o_revisar_cancela_e_invalida(self):
        self.pedir()
        t = self.tomar()
        self.c.post(f"{self.url}/retirar", self.base)
        self.assertEqual(self.version()["laminados"]["1"]["estado"], "cancelado")
        self.assertFalse(self.pc("latido", trabajo=t["id"])[1]["seguir"])            # el PC lo para
        self.pc("resultado", trabajo=t["id"], resultado=BUENO)                       # y si llega tarde, no entra
        self.assertNotIn("resultado", self.version()["laminados"]["1"])
        self.assertEqual(self.pedir()[0], 409)
        self.c.post(f"{self.url}/aprobar", self.base)
        self.assertNotIn("invalidado", self.laminar())
        self.c.post(f"{self.url}/ajustes", {"archivado": True})
        self.c.post(f"{self.url}/ajustes", {"archivado": False})
        self.assertIn("archivado", self.version()["laminados"]["1"]["invalidado"]["motivo"])
        self.assertNotIn("invalidado", self.laminar())
        self.c.upload(f"{self.url}/revisiones", self.p2, nombre="b.3mf")
        self.assertIn("revisión", self.version(0)["laminados"]["1"]["invalidado"]["motivo"])
        self.assertNotIn("laminados", self.version())

    def test_resultado_de_una_version_antigua(self):
        self.pedir()
        t = self.tomar()
        self.c.upload(f"{self.url}/revisiones", self.p2, nombre="b.3mf")
        self.pc("resultado", trabajo=t["id"], resultado=BUENO)
        self.assertEqual(self.version(0)["laminados"]["1"]["estado"], "cancelado")
        self.assertIsNone(self.tomar())

    def test_pc_que_se_apaga_a_medias(self):
        self.pedir()
        first = self.tomar()["id"]
        self.assertIsNone(self.tomar(equipo="OTRO"))
        with mock.patch.object(server.time, "monotonic", return_value=server.time.monotonic() + 1000):
            self.assertEqual(self.tomar(equipo="OTRO")["id"], first)                # sin noticias: lo coge otro
        self.assertEqual(self.tomar(equipo="OTRO")["id"], first)                    # o el mismo al reiniciarse
        self.assertIsNone(self.tomar(equipo="OTRO"))                               # tras 3 intentos, se rinde
        self.assertIn("3 veces", self.version()["laminados"]["1"]["error"])

    def test_errores_y_resultados_que_no_valen(self):
        self.pedir()
        t = self.tomar()["id"]
        for bad in ({"tiempo_s": 0}, {"gramos": None}, {"gramos": "6"}, {"capas": 0}, {"gcode_sha256": ""},
                    {"tiempo_s": True}, {"programa": ""}):
            self.assertEqual(self.pc("resultado", trabajo=t, resultado={**BUENO, **bad})[0], 422, bad)
        self.assertEqual(self.c.upload("/api/laminador/capas", VISTA[:-1], trabajo=t)[0], 422)
        self.assertEqual(self.version()["laminados"]["1"]["estado"], "en_curso")
        self.pc("error", trabajo=t, error="No cabe en la placa")
        self.assertEqual(self.version()["laminados"]["1"]["error"], "No cabe en la placa")
        self.assertEqual(self.pedir()[0], 201)                                       # se puede reintentar
        self.assertFalse(self.pc("latido", trabajo="../../x")[1]["seguir"])

    def test_cambio_de_bambu_studio(self):
        self.laminar()
        self.tomar()
        self.assertNotIn("invalidado", self.version()["laminados"]["1"])
        self.tomar(programa="02.10.00.00")
        self.assertIn("02.10.00.00", self.version()["laminados"]["1"]["invalidado"]["motivo"])

    def test_precios(self):
        self.assertEqual(self.c.post("/api/precios", {"nombre": "PLA Basic", "precio": 19.9})[1]["precios"], {"PLA Basic": 19.9})
        self.assertEqual(self.c.get("/api/pedidos")[1]["precios"], {"PLA Basic": 19.9})
        for bad in (-1, "9", True, float("inf")):
            self.assertEqual(self.c.post("/api/precios", {"nombre": "PLA", "precio": bad})[0], 400)
        self.assertEqual(self.c.post("/api/precios", {"nombre": "PLA Basic", "precio": None})[1]["precios"], {})

    def test_nada_de_imprimir(self):
        """Ni botones de imprimir ni G-code guardado o servido."""
        page = (ROOT / "static" / "index.html").read_text() + (ROOT / "static" / "app.js").read_text()
        self.assertNotRegex(page, r'"(Imprimir|Enviar a la impresora)')
        self.laminar()
        self.assertFalse([p for p in TMP.rglob("*") if "gcode" in p.name.lower() and "pedidos" in p.parts])


if __name__ == "__main__":
    unittest.main()
