"""Planos 3D de la medalla protagonista (Elena, N3 roja) para la cinemática de Navidad.

La medalla es la malla real de la placa 25 (tools/load_placas.py). Se renderiza con
fondo transparente (Cycles, profundidad de campo real) y el montaje la compone sobre el
fondo de luces y nieve. El último plano termina con la medalla de frente y centrada,
exactamente donde empieza la revelación (cinematic3d/navidad_revela.py).

Planos (vertical 1080x1920, 24 fps), alineados con los compases de la música (2 s):
  nombre   0.0- 6.0 s  la cámara recorre "Elena" muy de cerca, con una luz que pasa
  lazo     6.0-10.0 s  el lazo y los adornos colgantes, con un giro lento
  flor    10.0-17.2 s  la flor de Pascua de cerca y, sin corte, la cámara se aleja y
                       gira hasta dejar la medalla de frente en el centro del cuadro

Uso:
    python -m cinematic3d.navidad3d build/navidad/hero prueba
    python -m cinematic3d.navidad3d build/navidad/hero todo
"""
from __future__ import annotations

import math
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

from . import medallas_reales as MR
from . import studio as S

RES = (1080, 1920)
FPS = 24
HERO = MR.find("Elena", 25)        # geometría real de su placa 3MF
U = MR.UNIT
# encuadre final (de frente y centrada): el diámetro del aro ocupa 560 px de 1920
FINAL_DIST = 0.08 * 1920 / 560 * 100 / 36
LENS = 100
# exposición con un paso de margen: los brillos no se recortan en el PNG y el montaje
# aplica la curva (cinematic/navidad.py, tono())
EXPOSURE = -2.45
FRONT = -1.5 * MR.MM               # cara de delante de la medalla (y de la escena)

SHOTS = {"nombre": 6.0, "lazo": 4.0, "flor": 7.2}
FLOR_HOLD = 2.6                    # segundos de primer plano de la flor antes de alejarse


def frames(shot):
    return int(round(SHOTS[shot] * FPS))


def ease(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def ease_io(u):
    """Entrada y salida más suaves que smoothstep (quíntica): arranca y se posa sin tirones."""
    u = min(max(u, 0.0), 1.0)
    return u * u * u * (u * (u * 6 - 15) + 10)


def lerp(a, b, u):
    if isinstance(a, (int, float)):
        return a + (b - a) * u
    return tuple(x + (y - x) * u for x, y in zip(a, b))


KEY = dict(loc=(-0.17, -0.22, 0.17), energy=5.5, size=0.10)


def lights():
    """Luz de vela cálida en diagonal (degradado suave sobre la cara), relleno frío muy
    tenue y dos contraluces que perfilan los cantos impresos."""
    S.area_light("principal", KEY["loc"], (0, 0, 0), KEY["energy"], KEY["size"], color=(1.0, 0.84, 0.66))
    S.area_light("relleno", (0.32, -0.34, -0.12), (0, 0, 0), 1.6, 0.45, color=(0.84, 0.90, 1.0))
    S.area_light("contraluz_d", (0.22, 0.24, 0.12), (0, 0, 0), 7.0, 0.12, color=(1.0, 0.88, 0.72))
    S.area_light("contraluz_i", (-0.22, 0.26, 0.16), (0, 0, 0), 5.0, 0.12, color=(1.0, 0.82, 0.66))


def quality(sc, spp):
    """Ajustes de Cycles comunes a todos los planos de Navidad (mismo sombreado y ruido
    en la protagonista y en la revelación): pocas muestras con muestreo adaptativo y
    eliminación de ruido; la pieza flota en el vacío, así que bastan pocos rebotes."""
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
    S.world((10, 8, 7), 0.5)
    lights()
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
    """(cámara, objetivo, foco, diafragma, giro de la medalla, luz principal) en el
    segundo t del plano."""
    if shot == "nombre":      # recorre el nombre de izquierda a derecha, muy cerca y en oblicuo
        u = t / SHOTS[shot]
        e = lerp(u, ease(u), 0.5)
        tgt = lerp((-0.66 * U, FRONT, -0.07 * U), (0.52 * U, FRONT, -0.03 * U), e)
        cam = (tgt[0] + 0.036, -0.106 + 0.004 * e, tgt[2] - 0.013)
        # la luz principal pasa por detrás de la cámara: el brillo recorre los cantos
        key = (lerp(-0.34, 0.06, ease(u)), -0.20, 0.15)
        return cam, tgt, tgt, 5.0, -18.0 + 6.0 * e, key
    if shot == "lazo":        # el lazo y los colgantes, desde abajo y con un giro lento
        u = t / SHOTS[shot]
        e = lerp(u, ease(u), 0.5)
        tgt = lerp((0.04 * U, FRONT, 0.78 * U), (0.22 * U, FRONT, 0.60 * U), e)
        cam = orbit(tgt, 0.15, 28 - 22 * e, -13 + 4 * e)
        return cam, tgt, tgt, 4.0, 12.0 - 8.0 * e, None
    # flor: primer plano de la flor de Pascua y, sin corte, alejamiento hasta el centro
    if t <= FLOR_HOLD:
        h, p = t / FLOR_HOLD, 0.0
    else:
        h, p = 1.0, (t - FLOR_HOLD) / (SHOTS[shot] - FLOR_HOLD)
    # tramo 1: deriva lenta sobre la flor
    tgt1 = lerp((-0.30 * U, FRONT, -0.60 * U), (0.02 * U, FRONT, -0.64 * U), h)
    d1, az1, el1 = 0.108 - 0.006 * h, -20 + 6 * h, 15 - 3 * h
    if p <= 0:
        return orbit(tgt1, d1, az1, el1), tgt1, tgt1, 4.5, 14.0 - 4.0 * h, None
    # tramo 2: se aleja y gira hasta el encuadre frontal; al principio conserva la
    # inercia de la deriva para que no haya ningún frenazo entre los dos tramos
    e = ease_io(p)
    el_ = 1 - (1 - min(1.0, p * 1.05)) ** 2
    drift = (0.32 * U / FLOR_HOLD) * (SHOTS[shot] - FLOR_HOLD) * p * (1 - e) * 0.35
    tgt = lerp((tgt1[0] + drift, FRONT, tgt1[2]), (0.0, 0.0, 0.0), e)
    d = math.exp(lerp(math.log(d1), math.log(FINAL_DIST), e))
    cam = orbit(tgt, d, lerp(az1, 0.0, el_), lerp(el1, 0.0, el_))
    return cam, tgt, tgt, lerp(4.5, 8.0, e), lerp(10.0, 0.0, el_), None


_KEY_OBJ = []


def render_frame(sc, ob, cam, shot, t, path):
    c, tg, focus, fstop, yaw, key = pose(shot, t)
    cam.location = c
    S.look_at(cam, tg)
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = fstop
    cam.data.dof.focus_distance = (Vector(focus) - Vector(c)).length
    ob.rotation_euler = (math.pi / 2, 0.0, math.radians(yaw))
    if not _KEY_OBJ:
        _KEY_OBJ.append(bpy.data.objects["principal"])
    _KEY_OBJ[0].location = key if key is not None else KEY["loc"]
    S.look_at(_KEY_OBJ[0], (0, 0, 0))
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main(argv):
    out = Path(argv[0])
    mode = argv[1] if len(argv) > 1 else "prueba"
    out.mkdir(parents=True, exist_ok=True)
    sc, ob, cam = build(spp=16)
    t0 = time.time()
    if mode == "prueba":
        sc.render.resolution_x, sc.render.resolution_y = 540, 960
        plan = [("nombre", 0.5), ("nombre", 3.0), ("nombre", 5.6), ("lazo", 0.5), ("lazo", 3.6),
                ("flor", 0.3), ("flor", 2.5), ("flor", 3.6), ("flor", 4.8), ("flor", 6.0), ("flor", 7.2)]
        if len(argv) > 2:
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
