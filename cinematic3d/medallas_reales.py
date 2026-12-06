"""Medallas de Navidad con su geometría REAL (mallas de las placas 3MF del autor).

Las mallas salen de tools/load_placas.py (build/medallas/mallas/*.npz, en mm, la cara
de delante en +Z). Aquí se montan en Blender de pie, mirando a la cámara (-Y), con el
PLA del color de su placa: satinado, con las líneas de capa de la impresión en los
cantos y el patrón de la última capa en la cara de delante (solo se aprecian de cerca).

Escala de la escena: el aro (90 mm de diámetro) mide 2*UNIT, igual que los modelos
procedurales anteriores, para que todos los encuadres sigan valiendo.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import bpy
import numpy as np

from cinematic.core import ROOT
from cinematic.medallas import COLORS, PLATES

from .model import srgb

MALLAS = ROOT / "build" / "medallas" / "mallas"
UNIT = 0.04                 # radio del aro en la escena (m)
RING_MM = 45.0              # radio real del aro
MM = UNIT / RING_MM         # metros de escena por mm de la pieza
LAYER_MM = 0.2              # altura de capa
LINE_MM = 0.42              # ancho de línea de la última capa

_PLATE_COLOR = {p: c for p, c, _ in PLATES}


def load_index():
    idx = json.loads((MALLAS / "index.json").read_text())
    out = []
    for i, e in enumerate(sorted(idx, key=lambda e: (e["plate"], e["order"]))):
        out.append(dict(e, id=i, color=_PLATE_COLOR[e["plate"]]))
    return out


REAL = load_index() if (MALLAS / "index.json").exists() else []


def find(name, plate=None):
    for m in REAL:
        if m["name"] == name and (plate is None or m["plate"] == plate):
            return m
    raise KeyError(name)


def slug(m):
    import unicodedata
    s = unicodedata.normalize("NFKD", m["name"]).encode("ascii", "ignore").decode().lower()
    s = "".join(ch if ch.isalnum() else "_" for ch in s).strip("_")
    return f"p{m['plate']:02d}_{m['order']}_{s}"


# --------------------------------------------------------------------------- #
# material: PLA satinado con líneas de capa
# --------------------------------------------------------------------------- #
_MATS = {}


def pla_material(color_name, detail=True):
    key = (color_name, detail)
    if key in _MATS:
        return _MATS[key]
    m = bpy.data.materials.new(f"pla_{color_name}{'' if detail else '_liso'}")
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    b = N["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(COLORS[color_name])
    b.inputs["Roughness"].default_value = 0.36
    if "Specular IOR Level" in b.inputs:
        b.inputs["Specular IOR Level"].default_value = 0.5
    if "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = 0.06
        b.inputs["Coat Roughness"].default_value = 0.28
    if not detail:
        _MATS[key] = m
        return m

    def node(kind, x, y, **kw):
        n = N.new(kind)
        n.location = (x, y)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def math_(op, a, bval=None, x=0, y=0):
        n = node("ShaderNodeMath", x, y, operation=op)
        if isinstance(a, (int, float)):
            n.inputs[0].default_value = a
        else:
            L.new(a, n.inputs[0])
        if bval is not None:
            if isinstance(bval, (int, float)):
                n.inputs[1].default_value = bval
            else:
                L.new(bval, n.inputs[1])
        return n.outputs[0]

    tc = node("ShaderNodeTexCoord", -1400, 0)
    sep = node("ShaderNodeSeparateXYZ", -1200, 100)
    L.new(tc.outputs["Object"], sep.inputs[0])
    nsep = node("ShaderNodeSeparateXYZ", -1200, -200)
    L.new(tc.outputs["Normal"], nsep.inputs[0])
    # cantos: crestas redondeadas cada LAYER_MM en la altura de impresión (z local, mm)
    f = math_("FRACT", math_("DIVIDE", sep.outputs[2], LAYER_MM, -1000, 200), None, -850, 200)
    t = math_("SUBTRACT", math_("MULTIPLY", f, 2.0, -700, 200), 1.0, -550, 200)
    wall_h = math_("MULTIPLY", math_("SUBTRACT", 1.0, math_("MULTIPLY", t, t, -400, 200), -250, 200), 0.016, -100, 200)
    # cara de delante: líneas paralelas a 45 grados (última capa), muy suaves
    u = math_("DIVIDE", math_("ADD", sep.outputs[0], sep.outputs[1], -1000, 0), LINE_MM * math.sqrt(2), -850, 0)
    s = math_("SINE", math_("MULTIPLY", u, 2 * math.pi, -700, 0), None, -550, 0)
    top_h = math_("MULTIPLY", math_("ADD", s, 1.0, -400, 0), 0.0018, -250, 0)
    # mezcla según la normal local: |nz| ~ 0 canto, nz ~ 1 cara de delante
    nz = nsep.outputs[2]
    wall_w = math_("SUBTRACT", 1.0, math_("ABSOLUTE", nz, None, -1000, -200), -850, -200)
    wall_w = math_("POWER", wall_w, 4.0, -700, -200)
    top_w = math_("MAXIMUM", math_("MULTIPLY", nz, 1.0, -1000, -350), 0.0, -850, -350)
    top_w = math_("POWER", top_w, 8.0, -700, -350)
    h = math_("ADD", math_("MULTIPLY", wall_h, wall_w, 50, 150), math_("MULTIPLY", top_h, top_w, 50, -50), 200, 50)
    # el relieve de capa solo se ve de cerca: se desvanece con la distancia a la cámara
    # (de lejos sería más fino que un píxel y solo metería ruido y muaré)
    camd = node("ShaderNodeCameraData", -1000, -500)
    fade = node("ShaderNodeMapRange", -800, -500, clamp=True)
    L.new(camd.outputs["View Distance"], fade.inputs["Value"])
    fade.inputs["From Min"].default_value = 0.22
    fade.inputs["From Max"].default_value = 0.50
    fade.inputs["To Min"].default_value = 1.0
    fade.inputs["To Max"].default_value = 0.0
    h = math_("MULTIPLY", h, fade.outputs["Result"], 300, 50)
    bump = node("ShaderNodeBump", 400, 0)
    bump.inputs["Distance"].default_value = MM          # alturas en mm -> metros de escena
    bump.inputs["Strength"].default_value = 1.0
    L.new(h, bump.inputs["Height"])
    L.new(bump.outputs["Normal"], b.inputs["Normal"])
    _MATS[key] = m
    return m


# --------------------------------------------------------------------------- #
# objetos
# --------------------------------------------------------------------------- #
def build_real(m, bevel=True, detail=True, name=None):
    """Objeto de Blender con la malla real de la medalla m (de pie, mirando a -Y)."""
    d = np.load(MALLAS / m["file"])
    v = d["v"].astype(np.float64)
    t = d["t"]
    v[:, 2] -= 1.5                                    # gira sobre el centro de su grosor
    me = bpy.data.meshes.new(f"malla_{slug(m)}")
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", v.ravel())
    me.loops.add(t.size)
    me.loops.foreach_set("vertex_index", t.ravel())
    me.polygons.add(len(t))
    me.polygons.foreach_set("loop_start", np.arange(0, t.size, 3))
    me.polygons.foreach_set("loop_total", np.full(len(t), 3))
    me.update(calc_edges=True)
    me.validate()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(35))
    ob = bpy.data.objects.new(name or f"medalla_{slug(m)}", me)
    bpy.context.collection.objects.link(ob)
    if bevel:
        bv = ob.modifiers.new("canto", "BEVEL")       # canto ligeramente redondeado
        bv.width = 0.22                               # mm (espacio local)
        bv.segments = 2
        bv.limit_method = "ANGLE"
        bv.angle_limit = math.radians(50)
        bv.harden_normals = False
    me.materials.append(pla_material(m["color"], detail))
    ob.scale = (MM, MM, MM)
    ob.rotation_euler = (math.pi / 2, 0.0, 0.0)
    return ob
