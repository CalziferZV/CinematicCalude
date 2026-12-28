"""Pruebas de 3MF: lectura (unidades, posición, orientación, placas), validación y aprobación.

    python3 -m unittest discover -s tests -v
"""
import io
import json
import math
import struct
import unittest
import zipfile
from array import array
from unittest import mock

from apoyo import ROOT, TMP, Cliente, figure_stl, server  # noqa: F401
import generate_samples as g
import lector3mf

NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"'
RELS = ('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Target="/3D/3dmodel.model" Id="r0" '
        'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
LIMIT = 64 * 1048576


def zip3mf(files, compress=zipfile.ZIP_DEFLATED):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compress) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def simple_3mf(objects_xml, items_xml, unit="millimeter", extra=None):
    model = (f'<?xml version="1.0" encoding="UTF-8"?><model unit="{unit}" {NS}>'
             f'<resources>{objects_xml}</resources><build>{items_xml}</build></model>')
    files = {"_rels/.rels": RELS, "3D/3dmodel.model": model}
    files.update(extra or {})
    return zip3mf(files)


def cube_obj(oid=1, size=10):
    return f'<object id="{oid}" type="model">{g.mesh_xml(g.box(0, 0, 0, size, size, size))}</object>'


def read(data):
    return lector3mf.leer_3mf(data, LIMIT)


def decode(mesh):
    """Malla indexada de la vista previa -> (vértices, índices)."""
    assert mesh[:8] == b"R3DMESH1"
    nv, nt = struct.unpack_from("<II", mesh, 8)
    assert len(mesh) == 16 + nv * 12 + nt * 12
    verts, faces = array("f"), array("I")
    verts.frombytes(mesh[16:16 + nv * 12])
    faces.frombytes(mesh[16 + nv * 12:])
    return verts, faces


def signed_volume(mesh):
    verts, faces = decode(mesh)
    vol = 0.0
    for i in range(0, len(faces), 3):
        (ax, ay, az), (bx, by, bz), (cx, cy, cz) = (verts[3 * k:3 * k + 3] for k in faces[i:i + 3])
        vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
    return vol


def sample(name):
    return (ROOT / "samples" / name).read_bytes()


class Lectura3MF(unittest.TestCase):
    def test_proyecto_tipo_bambu_dos_placas(self):
        r = read(sample("proyecto_v1.3mf"))
        self.assertEqual(r["info"]["placas"], 2)
        p1, p2 = r["placas"]
        self.assertEqual((p1["id"], p1["objetos"]), ("1", ["figura"]))
        self.assertEqual(p1["triangulos"], len(g.figure(13, 35, 59)))   # sin el modificador
        self.assertEqual(p1["piezas_omitidas"], 1)
        self.assertEqual(p1["dimensiones_mm"], [44.0, 44.0, 73.0])
        self.assertEqual(p1["caja_min"], [106.0, 106.0, 0.0])         # centrada en la placa de 256 mm
        self.assertEqual(p2["objetos"], ["peana_repuesto"])
        self.assertAlmostEqual(p2["caja_min"][0], g.PLATE_STRIDE + 106.0, places=2)
        self.assertEqual(len(decode(r["mallas"]["1"])[1]), p1["triangulos"] * 3)

    def test_unidades(self):
        # (unidad, lado del cubo y desplazamiento en esa unidad, factor a mm)
        for unit, size, factor in (("millimeter", 20, 1), ("centimeter", 2, 10),
                                   ("inch", 1, 25.4), ("micron", 20000, 0.001), ("meter", 0.02, 1000)):
            with self.subTest(unit):
                r = read(simple_3mf(cube_obj(size=size),
                                    f'<item objectid="1" transform="1 0 0 0 1 0 0 0 1 {size} 0 0"/>', unit))
                p = r["placas"][0]
                self.assertAlmostEqual(p["dimensiones_mm"][2], size * factor, places=2)
                self.assertAlmostEqual(p["caja_min"][0], size * factor, places=2)   # la traslación también

    def test_orientacion_y_espejo(self):
        rot = "0 1 0 -1 0 0 0 0 1 50 0 0"         # 90º alrededor de Z y desplazado 50 mm en X
        r = read(simple_3mf(f'<object id="1" type="model">{g.mesh_xml(g.box(0, 0, 0, 30, 10, 5))}</object>',
                            f'<item objectid="1" transform="{rot}"/>'))
        p = r["placas"][0]
        self.assertEqual(p["dimensiones_mm"], [10.0, 30.0, 5.0])
        self.assertEqual(p["caja_min"], [40.0, 0.0, 0.0])
        self.assertGreater(signed_volume(r["mallas"]["1"]), 0)
        mirror = "-1 0 0 0 1 0 0 0 1 0 0 0"
        r = read(simple_3mf(cube_obj(), f'<item objectid="1" transform="{mirror}"/>'))
        self.assertAlmostEqual(signed_volume(r["mallas"]["1"]), 1000, places=1)   # normales hacia fuera

    def test_componentes_anidados(self):
        objs = cube_obj(1) + ('<object id="2" type="model"><components>'
                              '<component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 10"/></components></object>')
        r = read(simple_3mf(objs, '<item objectid="2" transform="1 0 0 0 1 0 0 0 1 5 5 0"/>'))
        self.assertEqual(r["placas"][0]["caja_min"], [5.0, 5.0, 10.0])
        self.assertEqual(r["placas"][0]["nombre"], "Escena completa")

    def test_copias_del_mismo_objeto(self):
        r = read(simple_3mf(cube_obj(), '<item objectid="1"/>'
                            '<item objectid="1" transform="1 0 0 0 1 0 0 0 1 50 0 0"/>'))
        self.assertEqual(r["placas"][0]["dimensiones_mm"], [60.0, 10.0, 10.0])
        self.assertAlmostEqual(signed_volume(r["mallas"]["1"]), 2000, places=1)

    def test_vertices_sin_usar_no_cuentan_en_las_medidas(self):
        obj = cube_obj().replace("</vertices>", '<vertex x="900" y="900" z="900"/></vertices>')
        r = read(simple_3mf(obj, '<item objectid="1"/>'))
        self.assertEqual(r["placas"][0]["dimensiones_mm"], [10.0, 10.0, 10.0])

    def test_sin_limite_fijo_de_triangulos(self):
        self.assertFalse(hasattr(lector3mf, "MAX_TRIANGLES") or hasattr(lector3mf, "MAX_VERTICES"))

    def test_placa_vacia_explicada(self):
        cfg = ('<config><plate><metadata key="plater_id" value="1"/>'
               '<model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/>'
               '</model_instance></plate><plate><metadata key="plater_id" value="2"/>'
               '<metadata key="plater_name" value="Repuestos"/></plate></config>')
        r = read(simple_3mf(cube_obj(), '<item objectid="1"/>',
                            extra={"Metadata/model_settings.config": cfg}))
        p1, p2 = r["placas"]
        self.assertNotIn("error", p1)
        self.assertEqual(p2["nombre"], "Repuestos")
        self.assertEqual(p2["error"], "La placa está vacía.")
        self.assertNotIn("2", r["mallas"])


class Invalidos3MF(unittest.TestCase):
    def assertRejected(self, data, *words, limit=LIMIT):
        with self.assertRaises(lector3mf.Error3MF) as cm:
            lector3mf.leer_3mf(data, limit)
        msg = str(cm.exception)
        for w in words:
            self.assertIn(w, msg)
        return msg

    def test_rechazos(self):
        self.assertRejected(b"PK\x03\x04 no es un zip de verdad", "ZIP")
        self.assertRejected(zip3mf({"hola.txt": "x"}), "falta el modelo 3D")
        self.assertRejected(zip3mf({"Metadata/plate_1.gcode": "G28"}), "laminado", "G-code")
        self.assertRejected(simple_3mf("", ""), "<build> vacío")
        self.assertRejected(simple_3mf(cube_obj(), '<item objectid="9"/>'), "no existe")
        self.assertRejected(simple_3mf(cube_obj(), '<item objectid="1"/>', unit="parsec"), "Unidad desconocida")
        self.assertRejected(simple_3mf(
            '<object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices>'
            '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>',
            '<item objectid="1"/>'), "vértices inexistentes")
        self.assertRejected(simple_3mf(
            '<object id="1"><mesh><vertices><vertex x="nan" y="0" z="0"/></vertices></mesh></object>',
            '<item objectid="1"/>'), "NaN")
        self.assertRejected(simple_3mf(cube_obj(), '<item objectid="1" transform="1 0 0"/>'), "Transformación")
        self.assertRejected(simple_3mf(
            '<object id="1"><components><component objectid="1"/></components></object>',
            '<item objectid="1"/>'), "ciclo")
        self.assertRejected(simple_3mf(
            '<object id="1"><mesh><vertices/><triangles/>'
            '<beamlattice xmlns="http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02"/></mesh></object>',
            '<item objectid="1"/>'), "no contiene geometría compatible", "Beam Lattice")
        self.assertRejected(simple_3mf('<object id="1" type="model"><mesh><vertices/><triangles/></mesh></object>',
                                       '<item objectid="1"/>'), "no contienen mallas")
        # Proyecto en el que todo son modificadores
        broken = zip3mf({**{n: zipfile.ZipFile(io.BytesIO(sample("proyecto_v1.3mf"))).read(n)
                            for n in zipfile.ZipFile(io.BytesIO(sample("proyecto_v1.3mf"))).namelist()},
                         "Metadata/model_settings.config":
                             zipfile.ZipFile(io.BytesIO(sample("proyecto_v1.3mf")))
                             .read("Metadata/model_settings.config").replace(b"normal_part", b"modifier_part")})
        self.assertRejected(broken, "no se imprimen")

    def test_xml_peligroso(self):
        bomb = ('<?xml version="1.0"?><!DOCTYPE m [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>'
                f'<model {NS}><resources/><build/></model>')
        self.assertRejected(zip3mf({"_rels/.rels": RELS, "3D/3dmodel.model": bomb}), "DOCTYPE")
        ext = RELS.replace('<?xml version="1.0"?>',
                           '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>')
        self.assertRejected(zip3mf({"_rels/.rels": ext, "3D/3dmodel.model": "<model/>"}), "DOCTYPE")
        self.assertRejected(zip3mf({"_rels/.rels": RELS, "3D/3dmodel.model": "<model><resources>"}), "XML mal formado")

    def test_limite_descomprimido_zip_bomba(self):
        # ~40 MB de espacios comprimen a unos pocos KB: se corta al pasar del límite.
        pad = " " * (40 * 1048576)
        data = zip3mf({"_rels/.rels": RELS,
                       "3D/3dmodel.model": f'<model {NS}><resources>{cube_obj()}</resources>{pad}'
                                           '<build><item objectid="1"/></build></model>'})
        self.assertLess(len(data), 200_000)
        msg = self.assertRejected(data, "descomprimir", limit=8 * 1048576)
        self.assertIn("8 MB", msg)
        self.assertEqual(read(data)["info"]["placas"], 1)     # con límite suficiente, se acepta

    def test_bomba_de_componentes(self):
        # Cada objeto coloca 20 copias del anterior: 20^6 piezas desde un archivo diminuto.
        objs = cube_obj(1)
        for i in range(2, 8):
            copies = f'<component objectid="{i - 1}"/>' * 20
            objs += f'<object id="{i}"><components>{copies}</components></object>'
        with mock.patch.object(lector3mf, "MAX_PLACEMENTS", 5000):
            self.assertRejected(simple_3mf(objs, '<item objectid="7"/>'), "demasiadas copias")

    def test_poca_memoria_se_explica(self):
        with mock.patch.object(lector3mf, "memoria_disponible", return_value=100 * 1048576):
            self.assertRejected(simple_3mf(cube_obj(), '<item objectid="1"/>'), "memoria libre")
        with mock.patch.object(lector3mf, "memoria_disponible", return_value=None):
            read(simple_3mf(cube_obj(), '<item objectid="1"/>'))      # sin dato, no bloquea

    def test_cifrado(self):
        data = bytearray(simple_3mf(cube_obj(), '<item objectid="1"/>'))
        i = data.find(b"PK\x01\x02")            # marcar la primera entrada como cifrada
        struct.pack_into("<H", data, i + 8, struct.unpack_from("<H", data, i + 8)[0] | 1)
        self.assertRejected(bytes(data), "cifrado")


class Pedidos3MF(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.startup()
        cls.c = Cliente()
        cls.v1 = sample("proyecto_v1.3mf")
        cls.v2 = sample("proyecto_v2.3mf")

    @classmethod
    def tearDownClass(cls):
        cls.c.close()

    def pedido(self, oid):
        return self.c.get(f"/api/pedidos/{oid}")[1]

    def test_3mf_valido_revision_y_aprobacion_por_placa(self):
        st, r = self.c.upload("/api/pedidos", self.v1, nombre="Proyecto boda.3mf", referencia="3MF")
        self.assertEqual(st, 201, r)
        oid = r["pedido"]
        v1 = self.pedido(oid)["versions"][0]
        self.assertEqual((v1["tipo_archivo"], v1["archivo"]), ("3mf", "v1.3mf"))
        self.assertEqual([p["id"] for p in v1["placas"]], ["1", "2"])
        stored = TMP / "pedidos" / oid / "versions" / "v1.3mf"
        self.assertEqual(stored.read_bytes(), self.v1)                    # 3MF original intacto
        self.assertEqual(v1["sha256"], server.sha256_bytes(self.v1))

        # La malla de cada placa se sirve para el visor y coincide con su huella.
        st_mesh = self.c.httpd  # noqa: F841
        import urllib.request
        with urllib.request.urlopen(f"{self.c.base}/modelos/{oid}/v1/placa-1.bin") as resp:
            mesh = resp.read()
        self.assertEqual(len(decode(mesh)[1]), v1["placas"][0]["triangulos"] * 3)
        self.assertEqual(server.sha256_bytes(mesh), v1["placas"][0]["sha256_vista"])
        self.assertEqual(self.c.get(f"/modelos/{oid}/v1.stl")[0], 404)   # un 3MF no se sirve como STL

        ok = {"version": "v1", "sha256": v1["sha256"]}
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar", ok)[0], 400)            # falta la placa
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar", {**ok, "placa": "7"})[0], 404)
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar", {**ok, "placa": "../1"})[0], 400)
        st, r = self.c.post(f"/api/pedidos/{oid}/aprobar", {**ok, "placa": "1"})
        self.assertEqual(st, 200, r)
        rec = r["aprobacion"]
        self.assertEqual((rec["sha256"], rec["placa"]["id"], rec["tipo_archivo"]), (v1["sha256"], "1", "3mf"))
        self.assertEqual(rec["placa"]["objetos"], ["figura"])
        # Con una de las dos placas, la versión sigue pendiente; se aprueba al completar las dos.
        p = self.pedido(oid)
        self.assertEqual(p["resumen"]["estado"], "pendiente")
        self.assertIn("1 de 2 placas", p["resumen"]["texto_estado"])
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar", {**ok, "placa": "2"})[0], 200)
        p = self.pedido(oid)
        self.assertEqual(p["resumen"]["estado"], "aprobado")
        self.assertIn("2 placas", p["resumen"]["texto_estado"])

        # Revisión: vuelve a pendiente y la aprobación de v1 deja de valer.
        st, r = self.c.upload(f"/api/pedidos/{oid}/revisiones", self.v2, nombre="Proyecto boda v2.3mf",
                              nota="nariz corregida")
        self.assertEqual(st, 201, r)
        v2 = r["version"]
        p = self.pedido(oid)
        self.assertEqual((p["resumen"]["estado"], p["resumen"]["version_vigente"]), ("pendiente", "v2"))
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar", {**ok, "placa": "1"})[0], 409)
        st, r = self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v2", "sha256": v2["sha256"], "placa": "1"})
        self.assertEqual(st, 200, r)
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "pendiente")   # falta la placa 2 de v2
        self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v2", "sha256": v2["sha256"], "placa": "2"})
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "aprobado")
        log = [json.loads(l) for l in (TMP / "pedidos" / oid / "aprobaciones.jsonl").read_text().splitlines()]
        self.assertEqual([(a["version"], a["sha256"], a["placa"]["id"]) for a in log],
                         [(v, server.sha256_bytes(d), placa) for v, d in (("v1", self.v1), ("v2", self.v2))
                          for placa in ("1", "2")])

    def test_mezcla_stl_y_3mf(self):
        st, r = self.c.upload("/api/pedidos", figure_stl(13, 35), nombre="figura.stl")
        oid = r["pedido"]
        v1 = self.pedido(oid)["versions"][0]
        self.assertEqual(self.c.post(f"/api/pedidos/{oid}/aprobar",
                                     {"version": "v1", "sha256": v1["sha256"], "placa": "1"})[0], 400)
        self.c.post(f"/api/pedidos/{oid}/aprobar", {"version": "v1", "sha256": v1["sha256"]})
        st, r = self.c.upload(f"/api/pedidos/{oid}/revisiones", self.v2, nombre="ahora.3mf")
        self.assertEqual(st, 201, r)
        self.assertEqual(self.pedido(oid)["resumen"]["estado"], "pendiente")

    def test_3mf_invalido_rechazado_sin_crear_nada(self):
        before = set((TMP / "pedidos").iterdir()) if (TMP / "pedidos").exists() else set()
        for label, data, name in (("no es zip", b"solid? no", "x.3mf"),
                                  ("zip sin modelo", zip3mf({"a.txt": "a"}), "x.3mf"),
                                  ("solo gcode", zip3mf({"Metadata/plate_1.gcode": "G1"}), "x.gcode.3mf")):
            with self.subTest(label):
                st, r = self.c.upload("/api/pedidos", data, nombre=name)
                self.assertEqual(st, 422, r)
                self.assertTrue(r["error"])
        after = set((TMP / "pedidos").iterdir()) if (TMP / "pedidos").exists() else set()
        self.assertEqual(before, after)
        # Revisión inválida sobre un pedido existente: no añade versión.
        st, r = self.c.upload("/api/pedidos", self.v1, nombre="ok.3mf")
        oid = r["pedido"]
        st, r = self.c.upload(f"/api/pedidos/{oid}/revisiones", zip3mf({"a.txt": "a"}), nombre="mal.3mf")
        self.assertEqual(st, 422)
        self.assertIn("falta el modelo 3D", r["error"])
        self.assertEqual(len(self.pedido(oid)["versions"]), 1)

    def test_limite_descomprimido_en_servidor(self):
        old = server.MAX_3MF_UNCOMPRESSED
        server.MAX_3MF_UNCOMPRESSED = 64 * 1024
        try:
            st, r = self.c.upload("/api/pedidos", self.v1, nombre="grande.3mf")
            self.assertEqual(st, 422)
            self.assertIn("descomprimir", r["error"])
        finally:
            server.MAX_3MF_UNCOMPRESSED = old


if __name__ == "__main__":
    unittest.main()
