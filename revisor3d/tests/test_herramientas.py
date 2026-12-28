"""Pruebas de las herramientas del pedido: retirar aprobación, anotar cambios, frente, archivar y descargar.

    python3 -m unittest discover -s tests -v
"""
import json
import re
import shutil
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request

from apoyo import ROOT, TMP, Cliente, cube_ascii, figure_stl, server


class Herramientas(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()
        cls.p1 = (ROOT / "samples" / "proyecto_v1.3mf").read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def crear(self, data=None, nombre="pieza.3mf"):
        st, r = self.c.upload("/api/pedidos", data or self.p1, nombre=nombre)
        self.assertEqual(st, 201, r)
        return f"/api/pedidos/{r['pedido']}", r["version"]

    def estado(self, url):
        return self.c.get(url)[1]

    def test_retirar_aprobacion_y_aprobar_otra_placa(self):
        url, v = self.crear()
        base = {"version": "v1", "sha256": v["sha256"]}
        self.assertEqual(self.c.post(f"{url}/retirar", base)[0], 409)               # aún no aprobada
        self.assertEqual(self.c.post(f"{url}/aprobar", {**base, "placa": "1"})[0], 200)
        self.assertEqual(self.c.post(f"{url}/retirar", {**base, "sha256": "0" * 64})[0], 409)
        self.assertEqual(self.c.post(f"{url}/retirar", {**base, "motivo": "placa equivocada"})[0], 200)
        p = self.estado(url)
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertIsNone(p["versions"][0]["aprobacion"])
        self.assertEqual(p["versions"][0]["aprobaciones_retiradas"][0]["motivo"], "placa equivocada")
        self.assertEqual(self.c.post(f"{url}/aprobar", {**base, "placa": "2"})[0], 200)
        log = [json.loads(x) for x in
               (TMP / "pedidos" / p["order"]["id"] / "aprobaciones.jsonl").read_text().splitlines()]
        self.assertEqual([(x["accion"], x["placa"]["id"]) for x in log],
                         [("aprobada", "1"), ("retirada", "1"), ("aprobada", "2")])
        self.assertEqual({x["sha256"] for x in log}, {v["sha256"]})

    def test_retirar_una_placa_y_excluir(self):
        url, v = self.crear()
        base = {"version": "v1", "sha256": v["sha256"]}
        for placa in ("1", "2"):
            self.c.post(f"{url}/aprobar", {**base, "placa": placa})
        self.assertEqual(self.c.post(f"{url}/retirar", base)[0], 400)               # hay dos: ¿cuál?
        self.assertEqual(self.c.post(f"{url}/excluir", {**base, "placa": "2", "excluir": True})[0], 409)
        self.assertEqual(self.c.post(f"{url}/retirar", {**base, "placa": "2"})[0], 200)
        p = self.estado(url)
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertEqual(list(p["versions"][0]["aprobaciones_placas"]), ["1"])
        # Al decir que la 2 no se fabrica, basta con la 1; al volver a incluirla, falta otra vez.
        self.assertEqual(self.c.post(f"{url}/excluir", {**base, "placa": "2", "excluir": True})[0], 200)
        p = self.estado(url)
        self.assertEqual(p["resumen"]["estado"], "aprobado")
        self.assertIn("1 no se fabrica", p["resumen"]["texto_estado"])
        self.assertEqual(self.c.post(f"{url}/aprobar", {**base, "placa": "2"})[0], 409)
        self.assertEqual(self.c.post(f"{url}/excluir", {**base, "placa": "2", "excluir": False})[0], 200)
        self.assertEqual(self.estado(url)["resumen"]["estado"], "pendiente")

    def test_excluir_no_aprueba_nada_por_si_solo(self):
        url, v = self.crear()
        base = {"version": "v1", "sha256": v["sha256"]}
        self.assertEqual(self.c.post(f"{url}/excluir", {**base, "placa": "1", "excluir": True})[0], 200)
        self.assertEqual(self.estado(url)["resumen"]["estado"], "pendiente")
        self.assertEqual(self.c.post(f"{url}/excluir", {**base, "placa": "2", "excluir": True})[0], 409)
        for bad in ({"placa": "9", "excluir": True}, {"placa": "2", "excluir": "si"}, {"excluir": True}):
            self.assertEqual(self.c.post(f"{url}/excluir", {**base, **bad})[0], 400)

    def test_aprobacion_antigua_de_una_placa(self):
        """Un pedido aprobado con la versión anterior conserva esa placa y pide las que faltan."""
        url, v = self.crear()
        oid = url.rsplit("/", 1)[1]
        self.c.post(f"{url}/aprobar", {"version": "v1", "sha256": v["sha256"], "placa": "1"})
        path = server.state_path(oid)
        raw = json.loads(path.read_text())
        old = raw["versions"][0].pop("aprobaciones_placas")["1"]
        raw["versions"][0]["aprobacion"] = old
        path.write_text(json.dumps(raw))
        p = self.estado(url)
        self.assertEqual(p["versions"][0]["aprobaciones_placas"], {"1": old})
        self.assertIn("1 de 2 placas", p["resumen"]["texto_estado"])
        # Si el proyecto solo tenía esa placa, sigue aprobado.
        raw["versions"][0]["placas"].pop()
        path.write_text(json.dumps(raw))
        self.assertEqual(self.estado(url)["resumen"]["estado"], "aprobado")

    def test_pagina_y_servidor_tienen_la_misma_version(self):
        js = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        self.assertIn(f'const APP = "{server.APP_VERSION}"', js)

    def test_no_retira_versiones_anteriores(self):
        url, v = self.crear(figure_stl(13, 35), "a.stl")
        base = {"version": "v1", "sha256": v["sha256"]}
        self.c.post(f"{url}/aprobar", base)
        self.c.upload(f"{url}/revisiones", figure_stl(7, 8), nombre="b.stl")
        self.assertEqual(self.c.post(f"{url}/retirar", base)[0], 409)
        self.assertIsNotNone(self.estado(url)["versions"][0]["aprobacion"])

    def test_anotar_cambios(self):
        url, v = self.crear(figure_stl(13, 35), "a.stl")
        self.assertEqual(self.c.post(f"{url}/nota", {"version": "v1", "texto": "  "})[0], 400)
        self.assertEqual(self.c.post(f"{url}/nota", {"version": "v1", "texto": "corrige la nariz"})[0], 201)
        p = self.estado(url)
        self.assertTrue(p["resumen"]["cambios_pedidos"])
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertEqual(p["versions"][0]["notas"][0]["texto"], "corrige la nariz")
        self.assertEqual(p["versions"][0]["sha256"], v["sha256"])                    # el archivo no cambia
        self.c.upload(f"{url}/revisiones", figure_stl(7, 8), nombre="b.stl")
        p = self.estado(url)
        self.assertFalse(p["resumen"]["cambios_pedidos"])                           # la revisión los atiende
        self.assertEqual(self.c.post(f"{url}/nota", {"version": "v1", "texto": "x"})[0], 409)
        self.c.post(f"{url}/aprobar", {"version": "v2", "sha256": p["versions"][1]["sha256"]})
        self.assertEqual(self.c.post(f"{url}/nota", {"version": "v2", "texto": "x"})[0], 409)
        self.assertEqual(self.c.post("/api/pedidos/DEMO-0001/nota", {"version": "v1", "texto": "x"})[0], 409)

    def test_frente_y_archivado_no_tocan_la_aprobacion(self):
        url, v = self.crear(figure_stl(13, 35), "a.stl")
        self.c.post(f"{url}/aprobar", {"version": "v1", "sha256": v["sha256"]})
        for bad in (45, "90", True, None):
            self.assertEqual(self.c.post(f"{url}/ajustes", {"giro_frente": bad})[0], 400)
        self.assertEqual(self.c.post(f"{url}/ajustes", {"giro_frente": 90, "archivado": True})[0], 200)
        p = self.estado(url)
        self.assertEqual((p["order"]["giro_frente"], p["order"]["archivado"]), (90, True))
        self.assertEqual(p["resumen"]["estado"], "aprobado")
        self.assertEqual(p["versions"][0]["sha256"], v["sha256"])
        row = next(x for x in self.c.get("/api/pedidos")[1]["pedidos"] if x["id"] == p["order"]["id"])
        self.assertTrue(row["archivado"])
        self.assertEqual(self.c.post("/api/pedidos/DEMO-0001/ajustes", {"archivado": True})[0], 400)

    def test_descargar_original_exacto(self):
        url, v = self.crear(nombre="Figura ñ \"rara\".3mf")
        oid = url.rsplit("/", 1)[1]
        with urllib.request.urlopen(f"{self.c.base}/archivos/{oid}/v1") as r:
            self.assertEqual(r.read(), self.p1)
            self.assertIn(f'filename="{oid}_v1.3mf"', r.headers["Content-Disposition"])
            self.assertIn("%C3%B1", r.headers["Content-Disposition"])
        with open(TMP / "pedidos" / oid / "versions" / "v1.3mf", "ab") as f:
            f.write(b"x")
        self.assertEqual(self.c.get(f"/archivos/{oid}/v1")[0], 409)
        self.assertEqual(self.c.get(f"/archivos/{oid}/v9")[0], 404)

    def test_copia_completa_y_recuperable(self):
        url, v = self.crear()
        oid = url.rsplit("/", 1)[1]
        self.c.post(f"{url}/aprobar", {"version": "v1", "sha256": v["sha256"], "placa": "1"})
        first = self.c.get("/api/copia")[1]
        self.assertEqual(self.c.get("/api/copia")[1]["huella"], first["huella"])      # sin cambios, misma huella
        mine = {a["archivo"]: a["sha256"] for a in first["archivos"] if a["pedido"] == oid}
        folder = TMP / "pedidos" / oid
        self.assertEqual(set(mine), {str(p.relative_to(folder)) for p in folder.rglob("*") if p.is_file()})
        for name, sha in mine.items():
            with urllib.request.urlopen(f"{self.c.base}/api/copia/{oid}/{name}") as r:
                self.assertEqual(server.sha256_bytes(r.read()), sha, name)
        self.c.post(f"{url}/ajustes", {"giro_frente": 90})
        self.assertNotEqual(self.c.get("/api/copia")[1]["huella"], first["huella"])
        for bad in ("../../state.json", "versions/../state.json", "versions/x.stl", "server.py"):
            self.assertEqual(self.c.get(f"/api/copia/{oid}/{bad}")[0], 404, bad)

    def test_pedido_guardado_con_la_version_anterior(self):
        """Los pedidos con la vista antigua (.bin sin cabecera) se siguen viendo y aprobando."""
        url, v = self.crear()
        oid = url.rsplit("/", 1)[1]
        old = b"\0" * 36
        (TMP / "pedidos" / oid / "versions" / "v1.placa-1.bin").write_bytes(old)
        state = server.load_state(oid)
        state["versions"][0]["placas"][0]["sha256_vista"] = server.sha256_bytes(old)
        server.save_state(state)
        with urllib.request.urlopen(f"{self.c.base}/modelos/{oid}/v1/placa-1.bin") as r:
            self.assertEqual(r.read(), old)
        self.assertEqual(self.c.post(f"{url}/aprobar",
                                     {"version": "v1", "sha256": v["sha256"], "placa": "1"})[0], 200)

    def test_stl_ascii_mal_formado(self):
        good = cube_ascii()
        for bad in (good[:-20], good[:200], good.replace(b"endloop", b"endlop", 1), b"solid \xc3\xb1"):
            with self.assertRaises(server.StlError):
                server.validate_stl(bad)
        self.assertEqual(server.validate_stl(good.upper())["triangulos"], 12)


class CierreDelAnterior(unittest.TestCase):
    def test_cierra_solo_el_revisor_de_esta_carpeta_y_puerto(self):
        fake = "import sys, time\nif '--fin' not in sys.argv: time.sleep(60)\n"
        procs = {}
        for folder in ("uno", "otro"):
            work = TMP / folder
            (work / "tests").mkdir(parents=True)
            (work / "tests" / "test_nada.py").write_text(
                "import unittest\nclass T(unittest.TestCase):\n    def test(self): pass\n")
            (work / "server.py").write_text(fake)
            shutil.copy(ROOT / "arrancar.sh", work)
        for name, folder, port in (("antiguo", "uno", "8093"), ("otro_puerto", "uno", "80930"),
                                   ("otra_carpeta", "otro", "8093")):
            procs[name] = subprocess.Popen([sys.executable, "server.py", "--port", port], cwd=TMP / folder,
                                           stderr=subprocess.DEVNULL)
        try:
            time.sleep(0.5)
            out = subprocess.run(["sh", "arrancar.sh", "--port", "8093", "--fin"], cwd=TMP / "uno",
                                 check=True, capture_output=True, text=True).stdout
            self.assertIn(f"(proceso {procs['antiguo'].pid})", out)
            procs["antiguo"].wait(5)
            self.assertIsNone(procs["otro_puerto"].poll())
            self.assertIsNone(procs["otra_carpeta"].poll())
        finally:
            for p in procs.values():
                p.kill()
                p.wait()


class PuenteWindows(unittest.TestCase):
    def test_formato_que_entiende_windows_powershell(self):
        """Sin la marca UTF-8, PowerShell 5.1 estropea los acentos; y toma las comillas tipográficas por normales."""
        for script in (ROOT / "windows").glob("*.ps1"):
            raw = script.read_bytes()
            self.assertTrue(raw.startswith(b"\xef\xbb\xbf"), script.name)
            self.assertEqual(raw.count(b"\n"), raw.count(b"\r\n"), script.name)
            self.assertIsNone(re.search("[\u2018-\u201f]", raw.decode("utf-8")), script.name)


class CopiaDeSeguridad(unittest.TestCase):
    def test_copia_independiente_y_solo_cinco(self):
        work = TMP / "arranque"
        (work / "tests").mkdir(parents=True)
        (work / "tests" / "test_nada.py").write_text(
            "import unittest\nclass T(unittest.TestCase):\n    def test(self): pass\n")
        (work / "server.py").write_text("import sys; print('OPCIONES', sys.argv[1:])")
        shutil.copy(ROOT / "arrancar.sh", work)
        (work / "data" / "p" / "versions").mkdir(parents=True)
        (work / "data" / "p" / "versions" / "v1.stl").write_text("modelo")
        log = work / "data" / "p" / "aprobaciones.jsonl"
        log.write_text("1\n")
        for i in range(7):
            (work / "copias" / f"20200101-00000{i}").mkdir(parents=True)
        out = subprocess.run(["sh", "arrancar.sh", "--port", "1"], cwd=work, check=True,
                             capture_output=True, text=True).stdout
        self.assertIn("OPCIONES ['--port', '1']", out)
        copies = sorted((work / "copias").iterdir())
        self.assertEqual(len(copies), 5)
        with open(log, "a") as f:
            f.write("2\n")
        self.assertEqual((copies[-1] / "p" / "aprobaciones.jsonl").read_text(), "1\n")
        self.assertEqual((copies[-1] / "p" / "versions" / "v1.stl").read_text(), "modelo")


if __name__ == "__main__":
    unittest.main()
