"""Pruebas de los avisos contra un ntfy simulado (no se conecta a Internet).

    python3 -m unittest discover -s tests -v
"""
import json
import re
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from apoyo import TMP, Cliente, figure_stl, server
import avisos


class Avisos(unittest.TestCase):
    def setUp(self):
        server.startup()
        self.c = Cliente()
        self.addCleanup(self.c.close)
        self.got, self.fail = [], []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a): pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                code = outer.fail.pop() if outer.fail else 200
                if code == 200:
                    outer.got.append(body)
                self.send_response(code)
                self.send_header("Content-Length", "0")
                self.end_headers()

        srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        home = TMP / f"av-{id(self)}"
        for target, name, value in ((avisos, "SERVER", f"http://127.0.0.1:{srv.server_address[1]}"),
                                    (avisos, "STATE", home / "estado.json"), (avisos, "CONFIG", home / "c.json")):
            p = mock.patch.object(target, name, value)
            p.start()
            self.addCleanup(p.stop)
        p = mock.patch("builtins.print")
        p.start()
        self.addCleanup(p.stop)
        self.cfg = {"canal": avisos.new_topic(), "url": "http://debian.red.ts.net:8093",
                    "port": int(self.c.base.rsplit(":", 1)[1])}
        self.viejo = self.crear()
        self.a = avisos.Avisador(self.cfg)
        self.a.step()

    def crear(self):
        return self.c.upload("/api/pedidos", figure_stl(13, 35), nombre="Secreto.stl", referencia="Boda Marta",
                             cliente="Marta")[1]["pedido"]

    def test_avisa_una_vez_y_sin_datos_del_cliente(self):
        self.assertEqual(self.got, [], "lo que ya había no se avisa")
        oid = self.crear()
        self.c.post(f"/api/pedidos/{oid}/nota", {"version": "v1", "texto": "nota privada"})
        self.a.step()
        self.a.step()
        avisos.Avisador(self.cfg).step()                 # tampoco al reiniciar
        self.assertEqual(len(self.got), 1)
        self.assertEqual(self.got[0]["click"], f"http://debian.red.ts.net:8093/#{oid}")
        self.assertEqual(set(self.got[0]), {"topic", "title", "message", "click"})
        self.assertIsNone(re.search("Boda|Marta|Secreto|privada", json.dumps(self.got)))

    def test_revision_avisa_y_aprobar_no(self):
        sha = self.c.get(f"/api/pedidos/{self.viejo}")[1]["versions"][0]["sha256"]
        self.c.post(f"/api/pedidos/{self.viejo}/aprobar", {"version": "v1", "sha256": sha})
        self.a.step()
        self.assertEqual(self.got, [])
        self.c.upload(f"/api/pedidos/{self.viejo}/revisiones", figure_stl(7, 8), nombre="b.stl")
        self.a.step()
        self.assertIn("v2", self.got[0]["message"])

    def test_sin_conexion_se_avisa_despues(self):
        self.crear()
        self.fail = [503]
        with self.assertRaises(avisos.ErrorAviso):
            self.a.step()
        self.a.step()
        self.assertEqual(len(self.got), 1)
        self.crear()
        self.fail = [400]                                # rechazo definitivo: no se queda en bucle
        self.a.step()
        self.a.step()
        self.assertEqual(len(self.got), 1)

    def test_canal_imposible_de_adivinar(self):
        names = {avisos.new_topic() for _ in range(50)}
        self.assertEqual(len(names), 50)
        self.assertTrue(all(re.fullmatch(r"r3d(-[a-z2-9]{4}){4}", n) for n in names))


if __name__ == "__main__":
    unittest.main()
