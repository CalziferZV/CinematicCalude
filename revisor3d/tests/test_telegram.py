"""Pruebas del mando por Telegram contra un Telegram simulado (no se conecta a Internet).

    python3 -m unittest discover -s tests -v
"""
import json
import re
import struct
import threading
import unittest
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

from apoyo import ROOT, TMP, Cliente, cube_ascii, figure_stl, server
import telegram_bot as tb
import vistas

TOKEN = "123456789:" + "A" * 35
YO, OTRO = 111, 222


class FalsoTelegram:
    """Lo justo de la API de bots: guarda lo enviado y entrega lo que se le encole."""

    def __init__(self):
        self.sent, self.queue, self.files, self.fail, self.n = [], [], {}, {}, 0
        self.waits = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a): pass

            def reply(self, code, body):
                self.send_response(code)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                self.reply(200, outer.files[self.path.rsplit("/", 1)[1]])

            def do_POST(self):
                raw = self.rfile.read(int(self.headers["Content-Length"]))
                method = self.path.rsplit("/", 1)[1]
                if self.headers["Content-Type"].startswith("multipart"):
                    edge = self.headers["Content-Type"].split("boundary=")[1].encode()
                    p = {}
                    for part in raw.split(b"--" + edge)[1:-1]:
                        head, _, body = part.partition(b"\r\n\r\n")
                        key = re.search(rb'name="(\w+)"', head)[1].decode()
                        p[key] = body[:-2] if key == "photo" else body[:-2].decode()
                    p["reply_markup"] = json.loads(p["reply_markup"])
                else:
                    p = json.loads(raw)
                if method in outer.fail:
                    code, extra = outer.fail.pop(method)
                    return self.reply(code, json.dumps({"ok": False, "description": "fallo", **extra}).encode())
                result = True
                if method == "getUpdates":
                    outer.waits.append(p["timeout"])
                    result = [u for u in outer.queue if u["update_id"] >= p["offset"]]
                elif method == "getMe":
                    result = {"username": "revisor_bot"}
                elif method == "getFile":
                    result = {"file_path": f"documents/{p['file_id']}"}
                elif method in ("sendMessage", "sendPhoto"):
                    outer.n += 1
                    outer.sent.append((method, p))
                    result = {"message_id": outer.n}
                self.reply(200, json.dumps({"ok": True, "result": result}).encode())

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def push(self, who=YO, chat=None, **kw):
        uid = len(self.queue) + 1
        origin = {"from": {"id": who}, "chat": {"id": chat or who, "type": "private"}}
        if "button" in kw:
            upd = {"callback_query": {"id": "1", "from": {"id": who}, "data": kw["button"],
                                      "message": {"chat": origin["chat"], "from": {"id": 999}}}}
        else:
            upd = {"message": {**origin, **kw}}
        self.queue.append({"update_id": uid, **upd})


class Mando(unittest.TestCase):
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
        self.t = FalsoTelegram()
        self.addCleanup(self.t.httpd.server_close)
        self.addCleanup(self.t.httpd.shutdown)
        home = TMP / f"tg-{id(self)}"
        for name, value in (("API", self.t.base), ("CONFIG", home / "telegram.json"),
                            ("STATE", home / "estado.json"), ("CACHE", home / "cache")):
            p = mock.patch.object(tb, name, value)
            p.start()
            self.addCleanup(p.stop)
        for p in (mock.patch.object(vistas, "PANEL", 40), mock.patch("builtins.print")):
            p.start()
            self.addCleanup(p.stop)
        vistas.dibujar.__defaults__ = (0, 40)            # imágenes pequeñas: pruebas rápidas
        self.addCleanup(setattr, vistas.dibujar, "__defaults__", (0, 400))
        self.cfg = {"token": TOKEN, "user_id": YO, "chat_id": YO, "url": "http://debian.red.ts.net:8093",
                    "port": int(self.c.base.rsplit(":", 1)[1])}
        for o in self.c.get("/api/pedidos")[1]["pedidos"][1:]:       # cada prueba empieza sin pedidos a la vista
            self.c.post(f"/api/pedidos/{o['id']}/ajustes", {"archivado": True})
        self.bot = tb.Bot(self.cfg)
        self.bot.step(0)

    def crear(self, data=None, name="figura.3mf"):
        oid = self.c.upload("/api/pedidos", data or self.p1, nombre=name, referencia="Boda <Ana>")[1]["pedido"]
        self.bot.step(0)
        return oid

    def enviar(self, **kw):
        """Manda algo al bot y devuelve lo que ha contestado."""
        start = len(self.t.sent)
        self.t.push(**kw)
        self.bot.step(0)
        return self.t.sent[start:]

    @staticmethod
    def boton(msg, text):
        rows = msg[1]["reply_markup"]["inline_keyboard"]
        return next(b["callback_data"] for r in rows for b in r if text in b["text"])

    def pedido(self, oid):
        return self.c.get(f"/api/pedidos/{oid}")[1]

    def test_solo_atiende_al_propietario(self):
        oid = self.crear()
        v = self.pedido(oid)["versions"][0]
        order = f"A:{oid}:v1:1:{v['sha256'][:10]}"
        self.assertEqual(self.enviar(who=OTRO, text="/pedidos"), [])
        self.assertEqual(self.enviar(who=OTRO, button=order), [])
        self.assertEqual(self.enviar(who=YO, chat=-500, button=order), [])       # yo, pero en un grupo
        self.assertEqual(self.pedido(oid)["versions"][0]["aprobaciones_placas"], {})

    def test_aprobar_placa_por_placa(self):
        oid = self.crear()
        lista = self.enviar(text="/pedidos")[0]
        ficha = self.enviar(button=self.boton(lista, "Boda"))[0]
        self.assertEqual(ficha[0], "sendPhoto")
        self.assertTrue(ficha[1]["photo"].startswith(b"\x89PNG"))
        self.assertIn("Boda &lt;Ana&gt;", ficha[1]["caption"])
        self.assertIn(f"http://debian.red.ts.net:8093/#{oid}", ficha[1]["caption"])
        pregunta = self.enviar(button=self.boton(ficha, "Aprobar"))[0]
        v = self.pedido(oid)["versions"][0]
        self.assertIn(v["sha256"], pregunta[1]["text"])                          # huella completa antes de confirmar
        self.assertEqual(v["aprobaciones_placas"], {})                            # preguntar no aprueba
        self.enviar(button="x")
        self.assertEqual(self.pedido(oid)["versions"][0]["aprobaciones_placas"], {})
        siguiente = self.enviar(button=self.boton(pregunta, "Sí"))
        self.assertEqual(len(siguiente), 1, "no debe avisarme de lo que acabo de hacer")
        self.assertIn("Placa 2", siguiente[0][1]["caption"])
        rec = self.pedido(oid)["versions"][0]["aprobaciones_placas"]["1"]
        self.assertEqual((rec["sha256"], rec["aprobada_por"]), (v["sha256"], "propietario (Telegram)"))
        fin = self.enviar(button=self.boton(self.enviar(button=self.boton(siguiente[0], "Aprobar"))[0], "Sí"))
        self.assertIn("Aprobado", fin[0][1]["text"])
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "aprobado")
        # Retirar una
        ficha = self.enviar(button=f"s:{oid}:2")[0]
        self.enviar(button=self.boton(self.enviar(button=self.boton(ficha, "Retirar"))[0], "Sí"))
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "pendiente")

    def test_un_boton_antiguo_no_aprueba_la_version_nueva(self):
        oid = self.crear()
        ficha = self.t.sent[-1]
        self.c.upload(f"/api/pedidos/{oid}/revisiones", self.p2, nombre="v2.3mf")
        r = self.enviar(button=self.boton(ficha, "Aprobar"))
        self.assertIn("la versión vigente ya es v2", r[0][1]["text"])
        r = self.enviar(button=self.boton(ficha, "Aprobar").replace("a:", "A:", 1))
        self.assertIn("la versión vigente ya es v2", r[0][1]["text"])
        self.assertEqual(self.pedido(oid)["versions"][1]["aprobaciones_placas"], {})

    def test_pedir_cambio_y_mandar_la_revision(self):
        oid = self.crear()
        pide = self.enviar(button=self.boton(self.t.sent[-1], "Pedir un cambio"))[0]
        self.assertTrue(pide[1]["reply_markup"]["force_reply"])
        self.enviar(text="corrige la nariz", reply_to_message={"message_id": self.t.n})
        nota = self.pedido(oid)["versions"][0]["notas"][0]
        self.assertEqual((nota["texto"], nota["placa"]), ("corrige la nariz", "Placa 1"))
        self.t.files["F1"] = self.p2
        doc = {"file_id": "F1", "file_name": "figura v2.3mf", "file_size": len(self.p2)}
        pregunta = self.enviar(document=doc, caption="nariz corta")[0]
        r = self.enviar(button=self.boton(pregunta, "Revisión de Boda"))
        self.assertIn("Revisión v2 guardada", r[-1][1]["caption"])
        self.assertEqual(len(r), 2, "no debe avisar dos veces")
        p = self.pedido(oid)
        self.assertEqual((p["resumen"]["estado"], p["versions"][1]["cambio_solicitado"]), ("pendiente", "nariz corta"))
        self.assertEqual(p["versions"][1]["sha256"], server.sha256_bytes(self.p2))
        self.assertIn("v1", self.enviar(button=self.boton(r[-1], "Comparar"))[0][1]["caption"])
        # El mismo botón no sube el archivo dos veces
        self.assertIn("ya se ha usado", self.enviar(button=self.boton(pregunta, "Revisión de Boda"))[0][1]["text"])
        self.assertEqual(len(self.pedido(oid)["versions"]), 2)

    def test_archivos_que_no_valen(self):
        big = {"file_id": "x", "file_name": "a.3mf", "file_size": 21 * 1024 * 1024}
        self.assertIn("20 MB", self.enviar(document=big)[0][1]["text"])
        self.assertIn(".3mf", self.enviar(document={"file_id": "x", "file_name": "a.pdf"})[0][1]["text"])
        self.t.files["F2"] = b"basura"
        q = self.enviar(document={"file_id": "F2", "file_name": "malo.3mf", "file_size": 6})[0]
        self.assertIn("No es un 3MF válido", self.enviar(button=self.boton(q, "Pedido nuevo"))[-1][1]["text"])

    def test_avisa_de_lo_hecho_en_otro_sitio(self):
        oid = self.crear(figure_stl(13, 35), "a.stl")
        self.assertIn("versión nueva", self.t.sent[-1][1]["caption"])
        v = self.pedido(oid)["versions"][0]
        self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v1", "sha256": v["sha256"]})
        n = len(self.t.sent)
        self.t.fail["sendMessage"] = (502, {})                                   # Telegram caído: se avisa después
        with self.assertRaises(tb.ErrorTelegram):
            self.bot.step(0)
        self.bot.step(0)
        self.bot.step(0)
        self.assertEqual(len(self.t.sent), n + 1)
        self.assertIn("aprobada", self.t.sent[-1][1]["text"])
        # Al reiniciar el bot no repite nada
        tb.Bot(self.cfg).step(0)
        self.assertEqual(len(self.t.sent), n + 1)

    def test_el_token_no_sale_en_los_errores_y_se_guarda_privado(self):
        self.t.fail["getUpdates"] = (429, {"parameters": {"retry_after": 7}})
        with self.assertRaises(tb.ErrorTelegram) as cm:
            self.bot.step(0)
        self.assertEqual(cm.exception.retry, 7)
        with mock.patch.object(tb, "API", "http://127.0.0.1:9"), self.assertRaises(tb.ErrorTelegram) as cm:
            self.bot.step(0)
        self.assertNotIn("AAAA", repr(cm.exception) + str(cm.exception.__cause__))
        self.t.fail["getUpdates"] = (401, {})
        self.assertEqual(self.bot.run(), tb.BAD_TOKEN)
        tb.write_private(tb.CONFIG, self.cfg)
        self.assertEqual(tb.CONFIG.stat().st_mode & 0o777, 0o600)

    def test_espera_en_telegram_en_vez_de_preguntar_sin_parar(self):
        self.bot.step(10)
        self.assertEqual(self.t.waits[-1], 10)

    def test_emparejar_con_codigo(self):
        with mock.patch.object(tb.secrets, "token_hex", return_value="abcd1234"):
            self.t.push(who=OTRO, text="/start")
            self.t.push(who=OTRO, text="FFFF0000")
            self.t.push(who=YO, text=" abcd1234 ")
            user, chat, offset = tb.pair(tb.Telegram(TOKEN), seconds=5)
        self.assertEqual((user["id"], chat, offset), (YO, YO, 4))


class Vistas(unittest.TestCase):
    def pixels(self, png, width, height):
        i, data = 8, b""
        while i < len(png):
            n, kind = struct.unpack_from(">I4s", png, i)
            data += png[i + 8:i + 8 + n] if kind == b"IDAT" else b""
            i += 12 + n
        raw = zlib.decompress(data)
        return lambda x, y: tuple(raw[y * (3 * width + 1) + 1 + 3 * x:][:3])

    def test_cubo_y_superposicion(self):
        cube = vistas.leer_malla(cube_ascii(20), is_stl=True)
        at = self.pixels(vistas.dibujar([cube], panel=40), 124, 40)
        self.assertEqual(at(0, 0), vistas.BACKGROUND)
        for panel in range(3):                       # el cubo llena el 90 % de cada vista
            self.assertEqual(at(panel * 42 + 1, 20), vistas.BACKGROUND)
            for x, y in ((4, 4), (20, 20), (35, 35)):
                self.assertNotEqual(at(panel * 42 + x, y), vistas.BACKGROUND, (panel, x, y))
        blue = lambda c: c[2] > c[0]
        small = vistas.leer_malla(cube_ascii(12), is_stl=True)
        at = self.pixels(vistas.dibujar([small, cube], panel=40), 124, 40)
        self.assertFalse(blue(at(10, 30)))           # coinciden: manda la vigente
        self.assertTrue(blue(at(30, 10)))            # sobresale la otra


if __name__ == "__main__":
    unittest.main()
