"""Revelación: con Elena ya de frente y en el centro, las demás medallas van llegando a
su alrededor (salen de la oscuridad del fondo, desenfocadas, y se asientan girando) y
la cámara se aleja hasta mostrar una pared de más de cien medallas.

Continúa exactamente el último fotograma del plano "centro" de navidad3d.py: la misma
cámara, la misma luz y la misma exposición. Mallas reales de las 25 placas (74 piezas);
para llenar la pared se repiten algunas, nunca junto a sí mismas.

Uso:
    python -m cinematic3d.navidad_revela build/navidad/revela prueba
    python -m cinematic3d.navidad_revela build/navidad/revela todo
    python -m cinematic3d.navidad_revela build/navidad/revela cola      # 8 fps
"""
from __future__ import annotations

import math
import random
import sys
import time
from pathlib import Path

import bpy
from mathutils import Vector

from . import medallas_reales as MR
from . import navidad3d as N
from . import studio as S

FPS = N.FPS
DUR = 9.5                         # segundos de este plano
TAIL = 15.3                       # cola (hasta el segundo 42 del montaje): la pared quieta (solo se mecen); la cámara la mueve el montaje
COLA_STEP = 3                     # la cola, uno de cada 3 fotogramas (8 fps): va bajo el velo de los rótulos
D0 = N.FINAL_DIST                 # distancia inicial (encuadre final de "centro")
D1 = 3.40                         # distancia final: la pared llena el cuadro vertical
PITCH_X = 108 * MR.MM             # rejilla hexagonal (separación entre medallas)
PITCH_Y = 88 * MR.MM
HALF_H = 0.18                     # medio alto del cuadro / distancia (100 mm, sensor 36 mm vertical)
HALF_W = HALF_H * 1080 / 1920
CAM_T0, CAM_T1 = 0.9, 8.4         # el alejamiento
ARRIVE = 1.05                     # lo que tarda cada medalla en llegar
FIRST = ["Mamá ∞ Papá", "Julián", "Paco", "Susana:24", "Arnolis", "Mónica"]   # primer anillo


def ease(u):
    u = min(max(u, 0.0), 1.0)
    return u * u * (3 - 2 * u)


def ease_out_cubic(u):
    u = min(max(u, 0.0), 1.0)
    return 1 - (1 - u) ** 3


def ease_out_back(u, s=1.25):
    u = min(max(u, 0.0), 1.0) - 1
    return 1 + u * u * ((s + 1) * u + s)


def cam_dist(t):
    """Alejamiento con velocidad de zoom aparente constante (interpola el logaritmo)."""
    e = ease((t - CAM_T0) / (CAM_T1 - CAM_T0))
    return math.exp(math.log(D0) + (math.log(D1) - math.log(D0)) * e)


def _t_of_dist(d):
    """Instante en que la cámara alcanza la distancia d (búsqueda binaria sobre cam_dist)."""
    if d <= D0:
        return 0.0
    lo, hi = 0.0, DUR + 4
    for _ in range(40):
        mid = (lo + hi) / 2
        if cam_dist(mid) < d:
            lo = mid
        else:
            hi = mid
    return hi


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
    """Huecos, medallas y tiempos de llegada; todo determinista."""
    rnd = random.Random(seed)
    sl = slots()
    ms = assign(sl)
    items = []
    for k, ((x, z), m) in enumerate(zip(sl, ms)):
        r = math.hypot(x, z)
        if k == 0:
            t_arr = -10.0
        else:
            # primero los vecinos que ya caben en el cuadro; luego una onda que va algo por
            # delante del borde del cuadro mientras la cámara se aleja
            ring = r / (0.95 * PITCH_X)
            t_ring = 0.55 + 0.42 * (ring - 1) + rnd.uniform(-0.10, 0.10)
            d_need = max(abs(x) / HALF_W, abs(z) / HALF_H) / 1.02
            t_wave = _t_of_dist(d_need) - 0.55 + rnd.uniform(-0.18, 0.18)
            t_arr = max(t_ring, t_wave) if d_need > D0 else t_ring
            t_arr = min(t_arr, CAM_T1 - 0.6 + rnd.uniform(0, 0.4))
        items.append(dict(x=x, z=z, m=m, t=t_arr,
                          yaw0=rnd.choice((-1, 1)) * rnd.uniform(55, 80),
                          rest=0.0 if k == 0 else rnd.uniform(-5, 5),
                          tilt=0.0 if k == 0 else rnd.uniform(-3.5, 3.5),
                          phase=rnd.uniform(0, 2 * math.pi), per=rnd.uniform(3.2, 4.4),
                          dz=0.0 if k == 0 else rnd.uniform(-0.004, 0.004)))
    return items


def pose_item(it, t, d):
    """Posición y giro de una medalla en el instante t (cámara a distancia d)."""
    u = (t - it["t"]) / ARRIVE
    if u <= 0:
        return None
    sway_amp = 2.6 * min(1.0, max(0.0, (t - it["t"] - ARRIVE * 0.6) / 1.5))
    if it["t"] < 0:                                 # la protagonista: entra el balanceo poco a poco
        sway_amp = 2.0 * ease(t / 2.5)
    sway = sway_amp * math.sin(2 * math.pi * t / it["per"] + it["phase"])
    e = ease_out_cubic(u)
    depth = 0.20 * d * (1 - e)                       # llega desde el fondo
    yaw = it["yaw0"] + (it["rest"] - it["yaw0"]) * ease_out_back(u) + sway
    rise = -0.010 * d * (1 - e)
    return (it["x"], depth + it["dz"], it["z"] + rise), (90 + it["tilt"] * min(1, u), 0.0, yaw)


# --------------------------------------------------------------------------- #
# escena
# --------------------------------------------------------------------------- #
LIGHTS = []


def build(items, spp):
    S.reset()
    sc = S.render_settings(res=N.RES, samples=spp, transparent=True)
    N.quality(sc, spp)
    S.world((10, 8, 7), 0.5)
    N.lights()
    LIGHTS.clear()
    for L in bpy.data.objects:
        if L.type == "LIGHT":
            LIGHTS.append((L, Vector(L.location), L.data.energy, L.data.size))
    # una malla por medalla real (con el canto ya aplicado) y repeticiones instanciadas
    meshes, objs = {}, []
    dg = bpy.context.evaluated_depsgraph_get()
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
        ob.scale = (MR.MM, MR.MM, MR.MM)
        ob.hide_render = True
        objs.append(ob)
    cam = S.camera("cam", (0, -D0, 0), (0, 0, 0), lens=N.LENS, fstop=8.0)
    return sc, objs, cam


def set_frame(t, items, objs, cam):
    d = cam_dist(t)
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
        p = pose_item(it, t, d)
        if p is None:
            ob.hide_render = True
            continue
        loc, rot = p
        ob.hide_render = False
        ob.location = loc
        ob.rotation_euler = tuple(math.radians(a) for a in rot)


def main(argv):
    out = Path(argv[0])
    mode = argv[1] if len(argv) > 1 else "prueba"
    out.mkdir(parents=True, exist_ok=True)
    items = plan()
    print(f"{len(items)} medallas en la pared ({len({id(i['m']) for i in items})} distintas)", flush=True)
    sc, objs, cam = build(items, spp=16)
    t0 = time.time()
    if mode == "prueba":
        times = [float(v) for v in argv[2].split(",")] if len(argv) > 2 else [0.0, 2.0, 4.5, 9.0]
        for t in times:
            set_frame(t, items, objs, cam)
            sc.render.filepath = str(out / f"prueba_{t:05.2f}.png")
            bpy.ops.render.render(write_still=True)
            print(f"PRUEBA t={t} {time.time() - t0:.0f}s", flush=True)
        return
    n = int(round(DUR * FPS))
    frames = range(0, n)
    if mode == "cola":                              # a 8 fps: el montaje funde entre fotogramas
        frames = range(n, n + int(round(TAIL * FPS)) + COLA_STEP, COLA_STEP)
    for i in frames:
        p = out / f"revela_{i:03d}.png"
        if p.exists():
            continue
        set_frame(i / FPS, items, objs, cam)
        sc.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        print(f"REVELA {mode} {i} {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
