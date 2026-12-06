"""La onda: todas las medallas ya están en la pared, a oscuras, alrededor de Elena. Cuando
ella se enciende sale una onda de luz que las va descubriendo de dentro hacia fuera
(cada medalla se mece un instante, como si la empujara la ola, al pasarle el frente)
mientras la cámara se aleja hasta ver la pared entera de más de cien medallas.

El 3D pone la geometría y la luz de la pared: todas iluminadas, el balanceo de la onda
y la cámara. La oscuridad, el frente de luz y su brillo los pone el montaje
(cinematic/navidad.py) con el mismo radio de la onda (cinematic/navidad_tiempo.py).

Continúa exactamente el último fotograma de "flor" (navidad3d.py): la misma cámara, las
mismas luces y la misma exposición. Mallas reales de las 25 placas (74 piezas); para
llenar la pared se repiten algunas, nunca junto a sí mismas ni junto a otra del mismo
color.

Uso:
    python -m cinematic3d.navidad_revela build/navidad/revela prueba [t,...] [ancho]
    python -m cinematic3d.navidad_revela build/navidad/revela todo      # la onda (24 fps)
    python -m cinematic3d.navidad_revela build/navidad/revela cola      # la pared (8 fps)
"""
from __future__ import annotations

import math
import random
import sys
import time
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector

from cinematic import navidad_tiempo as NT

from . import medallas_reales as MR
from . import navidad3d as N
from . import studio as S

FPS = NT.FPS
D0, D1 = NT.D0, NT.D1
PITCH_X = 108 * MR.MM             # rejilla hexagonal (separación entre medallas)
PITCH_Y = 88 * MR.MM
HALF_H, HALF_W = NT.HALF_H, NT.HALF_W
FIRST = ["Mamá ∞ Papá", "Julián", "Paco", "Susana:24", "Arnolis", "Mónica"]   # primer anillo
SWAY = 2.0                        # balanceo de la pared (grados)
PUSH = 0.006                      # lo que la ola adelanta cada medalla hacia la cámara (m)
POP = 0.03                        # y lo que la agranda un instante


def slots():
    """Huecos de la rejilla que cubren el cuadro final (y un margen), del centro hacia fuera."""
    xmax = HALF_W * D1 + 0.10
    ymax = HALF_H * D1 + 0.10
    out = []
    nj = int(ymax / PITCH_Y) + 1
    ni = int(xmax / PITCH_X) + 2
    for j in range(-nj, nj + 1):
        off = PITCH_X / 2 if j % 2 else 0.0
        for i in range(-ni, ni + 1):
            x, z = i * PITCH_X + off, j * PITCH_Y
            if abs(x) <= xmax and abs(z) <= ymax:
                out.append((x, z))
    out.sort(key=lambda p: (math.hypot(p[0], p[1]), math.atan2(p[1], p[0])))
    return out


def assign(sl, seed=7):
    """Medalla para cada hueco: Elena en el centro, el primer anillo elegido, el resto
    mezclando colores (sin dos del mismo color juntas si se puede) y, cuando se acaban
    las 74 reales, repeticiones lejos de su original."""
    rnd = random.Random(seed)
    hero = N.HERO
    first = []
    for h in FIRST:
        name, _, plate = h.partition(":")
        first.append(MR.find(name, int(plate) if plate else None))
    rest = [m for m in MR.REAL if m is not hero and m not in first]
    rnd.shuffle(rest)
    pool = list(rest)
    placed = []                                     # (x, z, medalla)
    order = [hero] + first
    out = []
    for k, (x, z) in enumerate(sl):
        if k < len(order):
            m = order[k]
        else:
            if not pool:
                pool = list(MR.REAL)
                rnd.shuffle(pool)
            near = [pm for (px, pz, pm) in placed if math.hypot(px - x, pz - z) < 1.6 * PITCH_X]
            far_same = lambda c: all(c is not pm for (px, pz, pm) in placed
                                     if math.hypot(px - x, pz - z) < 0.45)
            cand = [c for c in pool if all(c["color"] != pm["color"] for pm in near) and far_same(c)]
            if not cand:
                cand = [c for c in pool if far_same(c)] or pool
            m = cand[0]
            pool.remove(m)
        placed.append((x, z, m))
        out.append(m)
    return out


def plan(seed=11):
    """Huecos, medallas, cuándo las cruza la onda y su pequeño desorden; determinista."""
    rnd = random.Random(seed)
    sl = slots()
    ms = assign(sl)
    items = []
    for k, ((x, z), m) in enumerate(zip(sl, ms)):
        r = math.hypot(x, z)
        items.append(dict(x=x, z=z, r=r, m=m, hero=(k == 0), tw=NT.wave_time(r),
                          rest=0.0 if k == 0 else rnd.uniform(-5, 5),
                          tilt=0.0 if k == 0 else rnd.uniform(-3.5, 3.5),
                          phase=rnd.uniform(0, 2 * math.pi), per=rnd.uniform(3.2, 4.4),
                          dz=0.0 if k == 0 else rnd.uniform(-0.004, 0.004),
                          amp=rnd.uniform(0.85, 1.15)))
    return items


def pose_item(it, tau):
    """(posición, matriz de giro, escala) de una medalla tau segundos después de empezar
    la onda."""
    if it["hero"]:                                  # el balanceo entra poco a poco
        sway = SWAY * N.ease(tau / 2.0) * math.sin(2 * math.pi * tau / it["per"] + it["phase"])
        rot = Euler((math.pi / 2, 0.0, math.radians(sway)), "XYZ").to_matrix()
        return (0.0, 0.0, 0.0), rot, 1.0
    sway = SWAY * math.sin(2 * math.pi * tau / it["per"] + it["phase"])
    tilt_w, push = NT.ripple(tau - it["tw"])
    base = Euler((math.radians(90 + it["tilt"]), 0.0, math.radians(it["rest"] + sway)), "XYZ").to_matrix()
    # la ola la inclina alrededor del eje tangente (perpendicular al radio, en la pared)
    axis = Vector((-it["z"], 0.0, it["x"])).normalized()
    rot = Matrix.Rotation(math.radians(tilt_w * it["amp"]), 3, axis) @ base
    loc = (it["x"], it["dz"] - PUSH * push, it["z"])
    return loc, rot, 1.0 + POP * push


# --------------------------------------------------------------------------- #
# escena
# --------------------------------------------------------------------------- #
LIGHTS = []


def build(items, spp):
    S.reset()
    sc = S.render_settings(res=N.RES, samples=spp, transparent=True)
    N.quality(sc, spp)
    S.world((10, 8, 7), N.WORLD)
    N.lights()
    LIGHTS.clear()
    for L in bpy.data.objects:
        if L.type == "LIGHT":
            LIGHTS.append((L, Vector(L.location), L.data.energy, L.data.size))
    # una malla por medalla real (con el canto ya aplicado) y repeticiones instanciadas
    meshes, objs = {}, []
    for it in items:
        m = it["m"]
        key = (m["plate"], m["order"])
        if key not in meshes:
            ob = MR.build_real(m, bevel=True)
            ob.modifiers["canto"].segments = 1 if m is not N.HERO else 2
            dg = bpy.context.evaluated_depsgraph_get()
            me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            bpy.data.objects.remove(ob, do_unlink=True)
            meshes[key] = me
        ob = bpy.data.objects.new(f"m{len(objs):03d}_{MR.slug(m)}", meshes[key])
        bpy.context.collection.objects.link(ob)
        ob.rotation_mode = "XYZ"
        objs.append(ob)
    cam = S.camera("cam", (0, -D0, 0), (0, 0, 0), lens=N.LENS, fstop=8.0)
    return sc, objs, cam


def set_frame(tau, items, objs, cam):
    d = NT.cam_dist(tau)
    k = d / D0
    for L, loc, en, size in LIGHTS:                 # la luz se aleja con la cámara: mismo aspecto
        L.location = loc * k
        L.data.energy = en * k * k
        L.data.size = size * k
    cam.location = (0.0, -d, 0.0)
    S.look_at(cam, (0.0, 0.0, 0.0))
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = d
    cam.data.dof.aperture_fstop = max(2.0, 8.0 * D0 / d)
    for it, ob in zip(items, objs):
        loc, rot, s = pose_item(it, tau)
        ob.location = loc
        ob.rotation_euler = rot.to_euler("XYZ")
        ob.scale = (MR.MM * s, MR.MM * s, MR.MM * s)


def frame_list(mode):
    n = NT.ONDA_FRAMES
    if mode == "cola":                              # a 8 fps: el montaje funde entre fotogramas
        tail = int(round((NT.DURATION - NT.T_PARED) * FPS))
        return range(n, n + tail + 2 * NT.COLA_STEP, NT.COLA_STEP)
    return range(0, n)


def main(argv):
    out = Path(argv[0])
    mode = argv[1] if len(argv) > 1 else "prueba"
    out.mkdir(parents=True, exist_ok=True)
    items = plan()
    print(f"{len(items)} medallas en la pared ({len({id(i['m']) for i in items})} distintas)", flush=True)
    sc, objs, cam = build(items, spp=16)
    t0 = time.time()
    if mode == "prueba":
        times = [float(v) for v in argv[2].split(",")] if len(argv) > 2 and argv[2] else [0.0, 0.6, 1.2, 2.0, 4.0]
        w = int(argv[3]) if len(argv) > 3 else 360
        sc.render.resolution_x, sc.render.resolution_y = w, w * 16 // 9
        for t in times:
            set_frame(t, items, objs, cam)
            sc.render.filepath = str(out / f"prueba_{t:05.2f}.png")
            bpy.ops.render.render(write_still=True)
            print(f"PRUEBA t={t} {time.time() - t0:.0f}s", flush=True)
        return
    for i in frame_list(mode):
        p = out / f"revela_{i:03d}.png"
        if p.exists():
            continue
        set_frame(i / FPS, items, objs, cam)
        sc.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        print(f"REVELA {mode} {i} {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
