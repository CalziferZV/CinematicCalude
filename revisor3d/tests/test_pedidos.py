"""Pruebas de pedidos reales: subir STL propios, validarlos y aprobar revisiones.

    python3 -m unittest discover -s tests -v
"""
import json
import math
import struct
import unittest

from apoyo import TMP, Cliente, cube_ascii, figure_stl, server, stl_bytes


class PedidosReales(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()
        cls.v1 = figure_stl(13, 35, "cliente_v1")
        cls.v2 = figure_stl(7, 8, "cliente_v2")

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def crear(self, data=None, **params):
        params.setdefault("nombre", "figura_cliente.stl")
        st, r = self.c.upload("/api/pedidos", data or self.v1, **params)
        self.assertEqual(st, 201, r)
        return r["pedido"]

    def pedido(self, oid):
        st, p = self.c.get(f"/api/pedidos/{oid}")
        self.assertEqual(st, 200)
        return p

    def test_subir_dos_stl_y_aprobar_cada_version(self):
        oid = self.crear(referencia="Figura boda", cliente="Cliente real")
        p = self.pedido(oid)
        self.assertEqual(p["order"]["tipo"], "real")
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        v1 = p["versions"][0]
        self.assertEqual(v1["archivo"], "v1.stl")
        self.assertEqual(v1["nombre_original"], "figura_cliente.stl")
        self.assertEqual(v1["stl"]["formato"], "binario")
        stored = TMP / "pedidos" / oid / "versions" / "v1.stl"
        self.assertEqual(stored.read_bytes(), self.v1)           # se guarda el archivo exacto
        self.assertEqual(server.sha256_file(stored), v1["sha256"])

        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar",
                                     {"version": "v1", "sha256": v1["sha256"]})[0], 200)
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "aprobado")

        st, r = self.c.upload(f"/api/pedidos/{oid}/revisiones", self.v2,
                              nombre="figura_cliente_corregida.stl", nota="nariz más corta")
        self.assertEqual(st, 201, r)
        v2 = r["version"]
        self.assertEqual(v2["id"], "v2")
        self.assertFalse(v2["simulada"])
        self.assertEqual(v2["cambio_solicitado"], "nariz más corta")
        self.assertNotEqual(v2["sha256"], v1["sha256"])

        # La revisión invalida la aprobación anterior: el pedido vuelve a pendiente.
        p = self.pedido(oid)
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertEqual(p["resumen"]["version_vigente"], "v2")
        self.assertEqual(p["resumen"]["ultima_aprobada"], "v1")
        # v1 ya no se puede (re)aprobar como vigente.
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar",
                                     {"version": "v1", "sha256": v1["sha256"]})[0], 409)

        st, r = self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v2", "sha256": v2["sha256"]})
        self.assertEqual(st, 200)
        self.assertEqual(r["aprobacion"]["sha256"], v2["sha256"])
        self.assertEqual(r["aprobacion"]["nombre_original"], "figura_cliente_corregida.stl")
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "aprobado")

        log = [json.loads(l) for l in
               (TMP / "pedidos" / oid / "aprobaciones.jsonl").read_text().splitlines()]
        self.assertEqual([(a["version"], a["sha256"]) for a in log],
                         [("v1", v1["sha256"]), ("v2", v2["sha256"])])

        # Los modelos se sirven por id de pedido y versión.
        st, _ = self.c.get(f"/modelos/{oid}/v9.stl")
        self.assertEqual(st, 404)

    def test_stl_ascii_aceptado(self):
        oid = self.crear(cube_ascii(20), nombre="cubo.stl")
        v1 = self.pedido(oid)["versions"][0]
        self.assertEqual(v1["stl"]["formato"], "ASCII")
        self.assertEqual(v1["stl"]["triangulos"], 12)
        self.assertEqual(v1["stl"]["dimensiones_mm"], [20, 20, 20])

    def test_rechaza_archivos_invalidos(self):
        before = sorted(p.name for p in (TMP / "pedidos").iterdir()) if (TMP / "pedidos").exists() else []
        truncated = self.v1[:-7]
        nan = bytearray(stl_bytes([((0, 0, 0), (1, 0, 0), (0, 1, 0))]))
        struct.pack_into("<f", nan, 84 + 12, math.nan)
        cases = {
            "texto cualquiera": b"esto no es un STL",
            "binario cortado": truncated,
            "vacío": b"",
            "ASCII sin triángulos": b"solid vacio\nendsolid vacio\n",
            "ASCII mal formado": b"solid x\nfacet normal 0 0 0\nouter loop\nvertex 1 2\nendsolid x",
            "ASCII número inválido": cube_ascii().replace(b"vertex", b"vertex abc", 1),
            "coordenada NaN": bytes(nan),
            "todo en un punto": stl_bytes([((1, 1, 1), (1, 1, 1), (1, 1, 1))]),
            "binario con 0 triángulos": b"\0" * 84,
            "PNG renombrado": b"\x89PNG\r\n\x1a\n" + b"\0" * 200,
        }
        for label, data in cases.items():
            with self.subTest(label):
                st, r = self.c.upload("/api/pedidos", data, nombre="malo.stl")
                self.assertIn(st, (400, 411, 422), r)
                self.assertIn("error", r)
        after = sorted(p.name for p in (TMP / "pedidos").iterdir()) if (TMP / "pedidos").exists() else []
        self.assertEqual(before, after, "un archivo inválido no debe crear pedidos")

        # Revisión inválida: no crea versión ni toca la aprobación.
        oid = self.crear()
        v1 = self.pedido(oid)["versions"][0]
        self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        st, _ = self.c.upload(f"/api/pedidos/{oid}/revisiones", b"basura", nombre="x.stl")
        self.assertEqual(st, 422)
        p = self.pedido(oid)
        self.assertEqual(len(p["versions"]), 1)
        self.assertEqual(p["resumen"]["estado"], "aprobado")

    def test_limite_de_tamano(self):
        old = server.MAX_UPLOAD_BYTES
        server.MAX_UPLOAD_BYTES = len(self.v1) - 1
        try:
            st, r = self.c.upload("/api/pedidos", self.v1, nombre="grande.stl")
            self.assertEqual(st, 413, r)
        finally:
            server.MAX_UPLOAD_BYTES = old
        with self.assertRaises(server.StlError):
            server.validate_stl(self.v1, max_bytes=100)

    def test_tipo_de_contenido_obligatorio(self):
        st, _ = self.c.upload("/api/pedidos", self.v1, ctype="multipart/form-data; boundary=x")
        self.assertEqual(st, 415)
        st, _ = self.c.upload("/api/pedidos", self.v1, ctype="text/plain")
        self.assertEqual(st, 415)

    def test_revision_identica_rechazada(self):
        oid = self.crear()
        st, _ = self.c.upload(f"/api/pedidos/{oid}/revisiones", self.v1, nombre="igual.stl")
        self.assertEqual(st, 409)

    def test_nombres_internos_seguros(self):
        oid = self.crear(nombre="../../etc/passwd\x00\n.stl", referencia="<script>x</script>")
        v1 = self.pedido(oid)["versions"][0]
        self.assertEqual(v1["archivo"], "v1.stl")
        self.assertEqual(v1["nombre_original"], "passwd.stl")
        files = sorted(p.relative_to(TMP / "pedidos" / oid).as_posix()
                       for p in (TMP / "pedidos" / oid).rglob("*") if p.is_file())
        self.assertEqual(files, ["state.json", "versions/v1.stl"])
        self.assertRegex(oid, r"^P-\d{8}-[0-9a-f]{6}$")
        for bad in ("../demo", "P-1-x", "DEMO-0001/../x", "p-20261208-abcdef"):
            with self.subTest(bad):
                st, _ = self.c.get(f"/api/pedidos/{bad}")
                self.assertEqual(st, 404)
        self.assertEqual(self.c.get("/modelos/../state.json")[0], 404)

    def test_demo_y_reales_separados(self):
        oid = self.crear()
        self.assertTrue((TMP / "pedidos" / oid / "state.json").exists())
        self.assertFalse((TMP / "demo" / "pedidos").exists())
        self.assertEqual(self.c.post("/api/demo/reiniciar")[0], 200)
        self.assertTrue((TMP / "pedidos" / oid / "state.json").exists(), "reiniciar la demo no toca pedidos reales")
        st, lista = self.c.get("/api/pedidos")
        tipos = {p["id"]: p["tipo"] for p in lista["pedidos"]}
        self.assertEqual(tipos["DEMO-0001"], "demo")
        self.assertEqual(tipos[oid], "real")
        # La demo no acepta STL y los reales no aceptan cambios simulados.
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/cambio", {"texto": "nariz"})[0], 409)


class Migracion(unittest.TestCase):
    def test_mueve_demo_antigua_a_data_demo(self):
        import shutil
        import tempfile
        from pathlib import Path
        tmp = Path(tempfile.mkdtemp(prefix="revisor3d-mig-"))
        (tmp / "versions").mkdir()
        (tmp / "versions" / "DEMO-0001_v1.stl").write_bytes(b"x")
        (tmp / "aprobaciones.jsonl").write_text("{}\n")
        (tmp / "state.json").write_text(json.dumps({"order": {"id": "DEMO-0001", "producto": "Figura"},
                                                    "versions": [], "eventos": []}))
        saved = server.DATA, server.DEMO_DIR, server.ORDERS_DIR
        server.DATA, server.DEMO_DIR, server.ORDERS_DIR = tmp, tmp / "demo", tmp / "pedidos"
        try:
            server.migrate_old_layout()
        finally:
            server.DATA, server.DEMO_DIR, server.ORDERS_DIR = saved
        self.assertFalse((tmp / "state.json").exists())
        self.assertTrue((tmp / "demo" / "versions" / "DEMO-0001_v1.stl").exists())
        self.assertTrue((tmp / "demo" / "aprobaciones.jsonl").exists())
        st = json.loads((tmp / "demo" / "state.json").read_text())
        self.assertEqual(st["order"]["tipo"], "demo")
        self.assertEqual(st["order"]["referencia"], "Figura")
        shutil.rmtree(tmp)


if __name__ == "__main__":
    unittest.main()
