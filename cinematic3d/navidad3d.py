"""Planos 3D de la medalla protagonista (Elena, N3 roja) en penumbra.

Cada plano empieza a oscuras y una luz estrecha y cálida (un foco rasante) va
descubriendo una parte de la medalla: los cantos, las capas de la impresión y las
sombras del relieve; el resto queda en negro, apenas perfilado por los contraluces. En
el último plano la cámara se aleja hasta dejarla de frente en el centro y la luz
principal barre la medalla entera: ahí empieza la onda (cinematic3d/navidad_revela.py),
con la misma cámara, las mismas luces y la misma exposición.

La medalla es la malla real de la placa 25 (tools/load_placas.py); fondo transparente
(Cycles, profundidad de campo real) para componerla en cinematic/navidad.py.

Planos (vertical 1080x1920, 24 fps; tiempos en cinematic/navidad_tiempo.py):
  nombre   0.0- 3.0 s  la luz recorre "Elena" de izquierda a derecha, muy de cerca
  lazo     3.0- 6.0 s  la luz aparece por la derecha y descubre el corazón y el lazo
  flor     6.0-12.0 s  la luz cruza la flor de Pascua; sin corte, la cámara se aleja y
                       la luz principal descubre la medalla entera, de frente y centrada

Uso:
    python -m cinematic3d.navidad3d build/navidad/hero prueba [plano:t,...] [ancho]
    python -m cinematic3d.navidad3d build/navidad/hero todo
"""
from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

from cinematic import navidad_tiempo as NT

from . import medallas_reales as MR
from . import studio as S

RES = (1080, 1920)
FPS = NT.FPS
HERO = MR.find("Elena", 25)        # geometría real de su placa 3MF
U = MR.UNIT
FINAL_DIST = NT.D0                 # de frente y centrada: el aro ocupa 560 px de alto
LENS = 100
# exposición con un paso de margen: los brillos no se recortan en el PNG y el montaje
# aplica la curva (cinematic/navidad.py)
EXPOSURE = -2.45
FRONT = -1.5 * MR.MM               # cara de delante de la medalla
SHOTS = NT.SHOTS
FLOR_HOLD = 2.4                    # segundos sobre la flor antes de alejarse

# equipo de luces de la pared (el que tiene la medalla al final y durante la onda)
KEY = dict(loc=(-0.17, -0.22, 0.17), energy=5.5, size=0.10)
RIG = {"principal": KEY["energy"], "relleno": 1.6, "contraluz_d": 7.0, "contraluz_i": 5.0}
WORLD = 0.5
# penumbra: el contraluz de la derecha solo perfila el canto y el de la izquierda queda
# casi apagado; en el nombre, los dos casi apagados (rozarían de gris las hojas de
# arriba, desenfocadas en primer término). Casi no hay luz ambiente.
RIM_DARK = {"nombre": {"contraluz_d": 0.0, "contraluz_i": 0.0},
            "lazo": {"contraluz_d": 0.12, "contraluz_i": 0.02},
            "flor": {"contraluz_d": 0.12, "contraluz_i": 0.02}}
WORLD_DARK = 0.02
# el foco que descubre la medalla en los planos a oscuras
HAZ_E = 22.0
HAZ_COLOR = (1.0, 0.80, 0.58)


def frames(shot):
    return int(round(SHOTS[shot] * FPS))


def ease(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def ease_io(u):
    """Entrada y salida más suaves que smoothstep (quíntica)."""
    u = min(max(u, 0.0), 1.0)
    return u * u * u * (u * (u * 6 - 15) + 10)


def lin(t, a, b):
    return min(max((t - a) / (b - a), 0.0), 1.0)


def lerp(a, b, u):
    if isinstance(a, (int, float)):
        return a + (b - a) * u
    return tuple(x + (y - x) * u for x, y in zip(a, b))


def add(a, b):
    return tuple(x + y for x, y in zip(a, b))


def lights(haz=False):
    """Luz de vela cálida en diagonal, relleno frío muy tenue y dos contraluces que
    perfilan los cantos impresos; con haz=True, además el foco estrecho de los planos a
    oscuras."""
    S.area_light("principal", KEY["loc"], (0, 0, 0), KEY["energy"], KEY["size"], color=(1.0, 0.84, 0.66))
    S.area_light("relleno", (0.32, -0.34, -0.12), (0, 0, 0), RIG["relleno"], 0.45, color=(0.84, 0.90, 1.0))
    S.area_light("contraluz_d", (0.22, 0.24, 0.12), (0, 0, 0), RIG["contraluz_d"], 0.12, color=(1.0, 0.88, 0.72))
    S.area_light("contraluz_i", (-0.22, 0.26, 0.16), (0, 0, 0), RIG["contraluz_i"], 0.12, color=(1.0, 0.82, 0.66))
    if haz:
        S.spot_light("haz", (-0.2, -0.2, 0.2), (0, 0, 0), 0.0, angle=8, blend=0.5, color=HAZ_COLOR,
                     radius=0.005)


def quality(sc, spp):
    """Ajustes de Cycles comunes a todos los planos de Navidad (mismo sombreado y ruido
    en la protagonista y en la onda)."""
    cy = sc.cycles
    cy.samples = spp
    cy.adaptive_threshold = 0.05
    cy.adaptive_min_samples = 8
    cy.max_bounces = 3
    cy.diffuse_bounces = 1
    cy.glossy_bounces = 2
    cy.transmission_bounces = 0
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "16"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = EXPOSURE


def build(spp=16):
    S.reset()
    sc = S.render_settings(res=RES, samples=spp, transparent=True)
    quality(sc, spp)
    S.world((10, 8, 7), WORLD)
    lights(haz=True)
    ob = MR.build_real(HERO)
    cam = S.camera("cam", (0, -FINAL_DIST, 0), (0, 0, 0), lens=LENS, fstop=8.0)
    return sc, ob, cam


def orbit(tgt, dist, az, el):
    """Cámara a una distancia del objetivo, girada az grados (positivo: a la derecha) y
    elevada el grados; la medalla mira a -Y."""
    a, e = math.radians(az), math.radians(el)
    return (tgt[0] + dist * math.cos(e) * math.sin(a),
            tgt[1] - dist * math.cos(e) * math.cos(a),
            tgt[2] + dist * math.sin(e))


def pose(shot, t):
    """(cámara, objetivo, foco, diafragma, giro de la medalla) en el segundo t del plano."""
    if shot == "nombre":      # recorre el nombre de izquierda a derecha, muy cerca y en oblicuo
        u = t / SHOTS[shot]
        e = lerp(u, ease(u), 0.5)
        tgt = lerp((-0.48 * U, FRONT, -0.07 * U), (0.34 * U, FRONT, -0.03 * U), e)
        cam = (tgt[0] + 0.036, -0.106 + 0.004 * e, tgt[2] - 0.013)
        return cam, tgt, tgt, 5.0, -18.0 + 6.0 * e
    if shot == "lazo":        # el lazo y los colgantes, desde abajo y con un giro lento
        u = t / SHOTS[shot]
        e = lerp(u, ease(u), 0.5)
        tgt = lerp((0.04 * U, FRONT, 0.78 * U), (0.20 * U, FRONT, 0.62 * U), e)
        cam = orbit(tgt, 0.15, 26 - 18 * e, -13 + 4 * e)
        return cam, tgt, tgt, 4.0, 12.0 - 7.0 * e
    # flor: primer plano de la flor de Pascua y, sin corte, alejamiento hasta el centro
    h, p = flor_phase(t)
    tgt1 = lerp((-0.30 * U, FRONT, -0.60 * U), (0.02 * U, FRONT, -0.64 * U), h)
    d1, az1, el1 = 0.108 - 0.006 * h, -20 + 6 * h, 15 - 3 * h
    if p <= 0:
        return orbit(tgt1, d1, az1, el1), tgt1, tgt1, 4.5, 14.0 - 4.0 * h
    # tramo 2: se aleja y gira hasta el encuadre frontal; al principio conserva la
    # inercia de la deriva para que no haya ningún frenazo entre los dos tramos
    e = ease_io(p)
    el_ = 1 - (1 - min(1.0, p * 1.05)) ** 2
    drift = (0.32 * U / FLOR_HOLD) * (SHOTS[shot] - FLOR_HOLD) * p * (1 - e) * 0.35
    tgt = lerp((tgt1[0] + drift, FRONT, tgt1[2]), (0.0, 0.0, 0.0), e)
    d = math.exp(lerp(math.log(d1), math.log(FINAL_DIST), e))
    cam = orbit(tgt, d, lerp(az1, 0.0, el_), lerp(el1, 0.0, el_))
    return cam, tgt, tgt, lerp(4.5, 8.0, e), lerp(10.0, 0.0, el_)


def flor_phase(t):
    """(avance sobre la flor 0..1, avance del alejamiento 0..1)."""
    if t <= FLOR_HOLD:
        return t / FLOR_HOLD, 0.0
    return 1.0, (t - FLOR_HOLD) / (SHOTS["flor"] - FLOR_HOLD)


def luz(shot, t):
    """Luces en el segundo t del plano: niveles del equipo de la pared (0 = penumbra,
    1 = como en la pared), posición de la principal y el foco (posición, objetivo,
    energía, apertura en grados). El foco es estrecho y rasante (unos 17 grados sobre la
    cara): ilumina una franja de la medalla con el borde bien marcado y saca el relieve,
    los cantos y las capas; lo demás queda a oscuras."""
    st = dict(key_g=0.0, key_loc=KEY["loc"], fill_g=0.0, rim_g=0.0, rim_dark=RIM_DARK[shot], world_g=0.0,
              haz=None)
    if shot == "nombre":
        # el foco barre el nombre de izquierda a derecha, rasante desde arriba a la
        # izquierda y apuntando bajo (la franja de luz no llega a las hojas de arriba)
        u = t / SHOTS[shot]
        s = lerp(u, ease_io(u), 0.35)
        aim = (lerp(-1.20 * U, 1.10 * U, s), FRONT, -0.10 * U)
        en = HAZ_E * ease(lin(t, 0.05, 0.55)) * (1 - ease(lin(t, 2.55, 3.0)))
        st["haz"] = (add(aim, (-0.083, -0.063, 0.108)), aim, en, 6.5)
    elif shot == "lazo":
        # aparece por la derecha, sobre el corazón y la estrella, y sube hasta el lazo
        u = t / SHOTS[shot]
        s = ease_io(u)
        aim = lerp((0.60 * U, FRONT, 0.42 * U), (0.04 * U, FRONT, 0.84 * U), s)
        en = HAZ_E * ease(lin(t, 0.10, 0.85)) * (1 - ease(lin(t, 2.5, 3.0)))
        st["haz"] = (add(aim, (0.100, -0.050, 0.100)), aim, en, 9.0)
    else:
        h, p = flor_phase(t)
        # el foco cruza la flor desde abajo a la izquierda y se apaga mientras la cámara
        # se aleja
        s = lerp(h, ease_io(h), 0.4)
        aim = lerp((-0.82 * U, FRONT, -0.70 * U), (0.18 * U, FRONT, -0.58 * U), s)
        aim = lerp(aim, (0.42 * U, FRONT, -0.30 * U), ease(p))
        en = HAZ_E * ease(lin(t, 0.10, 0.70)) * (1 - ease(lin(p, 0.50, 0.85)))
        st["haz"] = (add(aim, (-0.105, -0.045, -0.098)), aim, en, lerp(7.0, 22.0, ease(p)))
        # la principal barre la medalla desde la izquierda (rasante) hasta su sitio
        kg = ease(lin(p, 0.50, 0.95))
        k0 = Vector((-0.33, -0.04, 0.08))
        k1 = Vector(KEY["loc"])
        kd = k0.lerp(k1, ease_io(lin(p, 0.50, 1.0)))
        kd = kd.normalized() * lerp(k0.length, k1.length, ease_io(lin(p, 0.50, 1.0)))
        st["key_g"], st["key_loc"] = kg, tuple(kd)
        g2 = ease(lin(p, 0.65, 1.0))
        st["fill_g"] = g2
        st["rim_g"] = g2
        st["world_g"] = g2
    return st


_OBJ = {}


def apply_lights(st):
    if not _OBJ:
        for n in list(RIG) + ["haz"]:
            _OBJ[n] = bpy.data.objects[n]
    k = _OBJ["principal"]
    k.location = st["key_loc"]
    S.look_at(k, (0, 0, 0))
    k.data.energy = RIG["principal"] * st["key_g"]
    _OBJ["relleno"].data.energy = RIG["relleno"] * st["fill_g"]
    for n in ("contraluz_d", "contraluz_i"):
        _OBJ[n].data.energy = RIG[n] * lerp(st["rim_dark"][n], 1.0, st["rim_g"])
    bg = bpy.context.scene.world.node_tree.nodes["Background"]
    bg.inputs["Strength"].default_value = lerp(WORLD_DARK, WORLD, st["world_g"])
    hz = _OBJ["haz"]
    if st["haz"] is None or st["haz"][2] <= 1e-4:
        hz.data.energy = 0.0
        return
    pos, aim, en, ang = st["haz"]
    hz.location = pos
    S.look_at(hz, aim)
    hz.data.energy = en
    hz.data.spot_size = math.radians(ang)


def render_frame(sc, ob, cam, shot, t, path):
    c, tg, focus, fstop, yaw = pose(shot, t)
    cam.location = c
    S.look_at(cam, tg)
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = fstop
    cam.data.dof.focus_distance = (Vector(focus) - Vector(c)).length
    ob.rotation_euler = (math.pi / 2, 0.0, math.radians(yaw))
    apply_lights(luz(shot, t))
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main(argv):
    out = Path(argv[0])
    mode = argv[1] if len(argv) > 1 else "prueba"
    out.mkdir(parents=True, exist_ok=True)
    sc, ob, cam = build(spp=16)
    t0 = time.time()
    if mode == "prueba":
        w = int(argv[3]) if len(argv) > 3 else 360
        sc.render.resolution_x, sc.render.resolution_y = w, w * 16 // 9
        plan = [("nombre", 0.3), ("nombre", 1.0), ("nombre", 1.6), ("nombre", 2.3), ("lazo", 0.5),
                ("lazo", 1.4), ("lazo", 2.4), ("flor", 0.6), ("flor", 1.6), ("flor", 2.4), ("flor", 3.6),
                ("flor", 4.4), ("flor", 5.0), ("flor", 5.5), ("flor", 6.0)]
        if len(argv) > 2 and argv[2]:
            plan = [(s, float(v)) for s, v in (x.split(":") for x in argv[2].split(","))]
        for shot, t in plan:
            render_frame(sc, ob, cam, shot, t, out / f"prueba_{shot}_{t:04.1f}.png")
            print(f"PRUEBA {shot} {t} {time.time() - t0:.0f}s", flush=True)
        return
    for shot in SHOTS:
        n = frames(shot)
        for i in range(n):
            p = out / f"{shot}_{i:03d}.png"
            if p.exists():
                continue
            render_frame(sc, ob, cam, shot, min(i / FPS, SHOTS[shot]), p)
            print(f"PLANO {shot} {i + 1}/{n} {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
