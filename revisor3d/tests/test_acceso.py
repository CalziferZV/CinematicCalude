"""Pruebas de quién puede entrar (Tailscale, localhost) y del instalador.

    python3 -m unittest discover -s tests -v
"""
import unittest
from unittest import mock

from apoyo import ROOT, Cliente, figure_stl, server
import instalar

DEMO = "/api/pedidos/DEMO-0001"
EQUIPO = "debian.red-prueba.ts.net:8093"


class Acceso(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def setUp(self):
        patcher = mock.patch.object(server, "TAILSCALE_USERS", {"yo@ejemplo.com"})
        patcher.start()
        self.addCleanup(patcher.stop)

    def pedir(self, path="/api/pedidos", body=None, **headers):
        import json
        import urllib.request
        req = urllib.request.Request(self.c.base + path, data=None if body is None else json.dumps(body).encode())
        if body is not None:
            req.add_header("Content-Type", "application/json")
        for k, v in headers.items():
            req.add_header(k.replace("_", "-"), v)
        return self.c._do(req)

    def test_local(self):
        self.assertEqual(self.pedir()[0], 200)
        self.assertEqual(self.pedir(Host="localhost:8093")[0], 200)

    def test_dominio_ajeno_que_apunta_a_esta_maquina(self):
        for host in ("web-mala.example:8093", EQUIPO, "192.168.1.10:8093", ""):
            self.assertEqual(self.pedir(Host=host)[0], 403, host)

    def test_tailscale_solo_cuentas_permitidas(self):
        via = {"Host": EQUIPO, "X_Forwarded_For": "100.64.0.9"}
        self.assertEqual(self.pedir(**via, Tailscale_User_Login="Yo@Ejemplo.com")[0], 200)
        self.assertEqual(self.pedir(**via, Tailscale_User_Login="otra@ejemplo.com")[0], 403)
        self.assertEqual(self.pedir(**via)[0], 403)                      # equipo sin cuenta (etiquetado)
        self.assertEqual(self.pedir(Host="localhost", X_Forwarded_For="100.64.0.9")[0], 403)
        self.assertEqual(self.pedir(**via, Tailscale_User_Login="yo@ejemplo.com",
                                    Tailscale_Funnel_Request="?1")[0], 403)
        for path in ("/", "/static/app.js", "/archivos/DEMO-0001/v1", "/modelos/DEMO-0001/v1.stl"):
            self.assertEqual(self.pedir(path, **via)[0], 403, path)

    def test_sin_cuentas_configuradas_no_entra_nadie_por_tailscale(self):
        with mock.patch.object(server, "TAILSCALE_USERS", set()):
            self.assertEqual(self.pedir(Host=EQUIPO, Tailscale_User_Login="yo@ejemplo.com")[0], 403)

    def test_la_aprobacion_dice_quien_la_hizo(self):
        st, r = self.c.upload("/api/pedidos", figure_stl(13, 35), nombre="a.stl")
        body = {"version": "v1", "sha256": r["version"]["sha256"]}
        url = f"/api/pedidos/{r['pedido']}"
        via = {"Host": EQUIPO, "Origin": f"http://{EQUIPO}", "X_Forwarded_For": "100.64.0.9"}
        self.assertEqual(self.pedir(url + "/aprobar", body, **via, Tailscale_User_Login="otra@ejemplo.com")[0], 403)
        self.assertEqual(self.pedir(url + "/aprobar", body, **{**via, "Origin": "http://web-mala.example"},
                                    Tailscale_User_Login="yo@ejemplo.com")[0], 403)
        st, r = self.pedir(url + "/aprobar", body, **via, Tailscale_User_Login="yo@ejemplo.com")
        self.assertEqual((st, r["aprobacion"]["aprobada_por"]), (200, "yo@ejemplo.com (Tailscale)"))


NEXTCLOUD = {"TCP": {"443": {"HTTPS": True}},
             "Web": {"debian.red.ts.net:443": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:11000"}}}},
             "AllowFunnel": {"debian.red.ts.net:443": True}}
NUESTRO = {"TCP": {"8093": {"HTTP": True}},
           "Web": {"debian.red.ts.net:8093": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:8093"}}}}}


class Instalador(unittest.TestCase):
    def test_separa_nextcloud_de_lo_nuestro(self):
        both = {k: {**NEXTCLOUD.get(k, {}), **NUESTRO.get(k, {})} for k in ("TCP", "Web", "AllowFunnel")}
        self.assertEqual(instalar.split_serve(both, 8093), (NUESTRO, NEXTCLOUD))
        self.assertEqual(instalar.split_serve({}, 8093), ({}, {}))
        self.assertEqual(instalar.split_serve({"TCP": None, "Web": None}, 8093), ({}, {}))

    def test_se_detiene_si_el_puerto_es_de_otro_o_es_publico(self):
        self.assertFalse(instalar.check_mine({}, 8093))
        self.assertTrue(instalar.check_mine(NUESTRO, 8093))
        for bad in (instalar.split_serve(NEXTCLOUD, 443)[0],
                    {**NUESTRO, "AllowFunnel": {"debian.red.ts.net:8093": True}},
                    {"TCP": {"8093": {"TCPForward": "127.0.0.1:22"}}}):
            with self.assertRaises(instalar.Fallo):
                instalar.check_mine(bad, 443 if "443" in bad["TCP"] else 8093)

    def test_identidad(self):
        me = {"DNSName": "debian.red.ts.net.", "UserID": 7}
        st = {"BackendState": "Running", "Self": me, "User": {"7": {"LoginName": "yo@ejemplo.com"}}}
        self.assertEqual(instalar.identity(st), ("debian.red.ts.net", "yo@ejemplo.com"))
        self.assertEqual(instalar.identity({**st, "Self": {**me, "Tags": ["tag:srv"]}})[1], "")
        for bad in ({**st, "BackendState": "Stopped"}, {**st, "Self": {"UserID": 7}}):
            with self.assertRaises(instalar.Fallo):
                instalar.identity(bad)

    def test_detecta_quien_escucha(self):
        import ipaddress
        import socket
        for host, private in (("127.0.0.1", True), ("0.0.0.0", False)):
            with socket.create_server((host, 0)) as srv:
                found = instalar.listeners(srv.getsockname()[1])
                self.assertEqual([str(ip) for ip in found], [host])
                self.assertEqual(instalar.is_private(found[0]), private)
        for ip, private in (("100.101.2.3", True), ("fd7a:115c:a1e0::5", True), ("192.168.1.10", False),
                            ("::", False), ("::1", True), ("100.1.2.3", False)):
            self.assertEqual(instalar.is_private(ipaddress.ip_address(ip)), private, ip)

    def test_el_servicio_solo_escucha_en_local(self):
        unit = instalar.unit_text(8093, ["yo@ejemplo.com"])
        self.assertIn('"--host" "127.0.0.1" "--port" "8093" "--usuario-tailscale" "yo@ejemplo.com"', unit)
        self.assertIn(f"WorkingDirectory={ROOT}", unit)
        # arrancar.sh reconoce el servicio por estas dos líneas
        script = (ROOT / "arrancar.sh").read_text()
        self.assertIn('WorkingDirectory=$aqui', script)
        self.assertIn('\\"--port\\" \\"$puerto\\"', script)


if __name__ == "__main__":
    unittest.main()
