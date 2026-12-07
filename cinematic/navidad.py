"""Cinemática de Navidad de las medallas impresas (vertical 1080x1920, 24 fps, 28,5 s).

Montaje de los planos 3D (Cycles, fondo transparente) con la curva de color, el aire
de la luz, la onda, los rótulos y el cierre de OBEKET. Tiempos en navidad_tiempo.py.

   0.0- 3.0  nombre  a oscuras; una franja de luz recorre "Elena" (polvo en el haz)
   3.0- 6.0  lazo    la luz aparece por la derecha y descubre el lazo y el corazón
   6.0-12.0  flor    la luz cruza la flor de Pascua; la cámara se aleja hasta el centro y
                     la luz principal descubre la medalla entera
  12.0-16.0  onda    la oscuridad se va desde Elena hacia fuera: un frente de luz cálida
                     descubre las demás medallas (ya estaban ahí, a oscuras) y las luces
                     del fondo mientras la cámara se aleja
  16.0-28.5  pared   la pared entera, con los rótulos:
                       +100 medallas navideñas hechas
                       Para los que están… y para los que siempre estarán.
                       ¡Feliz Navidad!  + OBEKET  @obeket.co

Uso:
    python -m cinematic.navidad --stills 1.5,4.5,8,11.5,12.6,13.5,14.5,16.5,18.5,22,26
    python -m cinematic.navidad --out video/MEDALLAS_navidad_1080x1920.mp4 --audio build/navidad/musica.wav
"""
from __future__ import annotations

import argparse
import functools
import math
import os
import subprocess
import time
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

from .core import (ROOT, Grain, draw_text, ease_out_cubic, finalize, lin, place_layer, screen, smooth,
                   text_layer, vignette_mask)
from . import navidad_tiempo as NT
from . import teaser as TZ

W, H = 1080, 1920
FPS = NT.FPS
DURATION = NT.DURATION
B3D = ROOT / "build" / "navidad"
HERO_DIR = Path(os.environ.get("NAVIDAD_HERO_DIR", B3D / "hero"))
REV_DIR = Path(os.environ.get("NAVIDAD_REV_DIR", B3D / "revela"))
FONTS = ROOT / "assets" / "fonts"

T_LAZO, T_FLOR, T_ONDA, T_PARED = NT.T_LAZO, NT.T_FLOR, NT.T_ONDA, NT.T_PARED
SHOT_LEN = NT.SHOTS
FLOR_HOLD = 2.4                     # como en cinematic3d/navidad3d.py
T_TXT1, T_TXT3, T_FIN = NT.T_TXT1, NT.T_TXT3, NT.T_FIN

IVORY = np.float32([0.965, 0.935, 0.880])
GOLD = np.float32([1.000, 0.800, 0.520])
WARM = np.float32([1.0, 0.86, 0.66])


# --------------------------------------------------------------------------- #
# Lectura de los fotogramas 3D: curva tonal (los PNG llevan un paso de margen)
# --------------------------------------------------------------------------- #
def _tone_lut():
    v = np.arange(65536, dtype=np.float64) / 65535
    lin_ = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
    x = lin_ * 1.55                                       # el paso de margen, menos un pelín
    k = 0.62
    y = np.where(x < k, x, k + (1 - k) * (1 - np.exp(-(x - k) / (1 - k))))
    s = np.where(y <= 0.0031308, y * 12.92, 1.055 * np.power(np.maximum(y, 0), 1 / 2.4) - 0.055)
    return s.astype(np.float32)


_LUT = _tone_lut()


def load_rgba(path):
    im = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if im is None:
        return None
    rgb = _LUT[im[..., 2::-1]]
    a = im[..., 3].astype(np.float32) / 65535
    # el alfa de las zonas desenfocadas trae ruido (el eliminador de ruido no lo toca)
    a = cv2.GaussianBlur(a, (0, 0), 0.6)
    return rgb, a


def _nearest(paths_fn, i, lo, hi):
    for d in range(0, 40):
        for j in (i - d, i + d):
            if lo <= j <= hi:
                p = paths_fn(j)
                if p.exists():
                    return p
    return None


def hero(shot, tl):
    n = int(round(SHOT_LEN[shot] * FPS))
    i = int(np.clip(round(tl * FPS), 0, n - 1))
    p = _nearest(lambda j: HERO_DIR / f"{shot}_{j:03d}.png", i, 0, n - 1)
    return load_rgba(p) if p else None


def wall(t):
    """Fotograma de la onda (24 fps) o de la pared quieta (8 fps, fundido a ritmo constante
    entre los dos fotogramas que rodean al instante)."""
    fi = (t - T_ONDA) * FPS
    n = NT.ONDA_FRAMES

    def path(j):
        return REV_DIR / f"revela_{j:03d}.png"

    if fi < n - 0.5:
        i = int(np.clip(round(fi), 0, n - 1))
        p = _nearest(path, i, 0, n - 1)
        return load_rgba(p) if p else None
    hi = n + int((DURATION - T_PARED) * FPS) + 2 * NT.COLA_STEP
    j0 = next((j for j in range(int(math.floor(fi)), n - 2, -1) if path(j).exists()), None)
    j1 = next((j for j in range(int(math.floor(fi)) + 1, hi + 1) if path(j).exists()), None)
    if j0 is None:
        return load_rgba(path(j1)) if j1 is not None else None
    a = load_rgba(path(j0))
    if j1 is None:
        return a
    s = (fi - j0) / (j1 - j0)
    if s < 0.01:
        return a
    b = load_rgba(path(j1))
    pa = a[0] * a[1][..., None] * (1 - s) + b[0] * b[1][..., None] * s
    al = a[1] * (1 - s) + b[1] * s
    return pa / np.maximum(al, 1e-4)[..., None], al


# --------------------------------------------------------------------------- #
# Fondo: noche cálida con luces desenfocadas y nieve (casi apagada en la penumbra)
# --------------------------------------------------------------------------- #
@functools.lru_cache(maxsize=1)
def base_gradient():
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    top = np.float32([0.016, 0.032, 0.036])
    mid = np.float32([0.024, 0.030, 0.027])
    bot = np.float32([0.040, 0.024, 0.018])
    g = np.where(y < 0.5, top + (mid - top) * (y / 0.5), mid + (bot - mid) * ((y - 0.5) / 0.5))
    g = np.broadcast_to(g, (H, W, 3)).copy()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    glow = np.exp(-(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H * 0.47) / (H * 0.36)) ** 2))
    return g + glow[..., None] * np.float32([0.050, 0.030, 0.014])


@functools.lru_cache(maxsize=64)
def bokeh_sprite(r):
    """Disco de luz desenfocada: borde suave, aro algo más brillante (como un objetivo real)."""
    s = int(math.ceil(r * 1.15)) * 2 + 3
    c = s / 2
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    d = np.sqrt((xx - c + 0.5) ** 2 + (yy - c + 0.5) ** 2) / max(r, 1)
    soft = max(0.05, 1.6 / max(r, 1))
    body = np.clip((1 - d) / soft, 0, 1)
    ring = np.exp(-((d - 0.90) / 0.07) ** 2) * 0.35
    return (body * (0.80 + 0.20 * d) + ring * body).astype(np.float32)


COLS = [(np.float32([1.0, 0.70, 0.36]), 0.50), (np.float32([1.0, 0.52, 0.22]), 0.22),
        (np.float32([0.95, 0.30, 0.24]), 0.12), (np.float32([0.78, 0.86, 1.0]), 0.09),
        (np.float32([0.50, 0.90, 0.58]), 0.07)]


@functools.lru_cache(maxsize=1)
def bokeh_field(n=78, seed=12):
    rng = np.random.default_rng(seed)
    cols = [c for c, _ in COLS]
    probs = np.array([p for _, p in COLS])
    out = []
    for _ in range(n):
        z = rng.uniform(0.25, 1.0)                     # 1 = cerca (más grande y rápida)
        out.append(dict(x=rng.uniform(-0.25, 1.25), y=rng.uniform(-0.15, 1.15), z=z,
                        r=rng.uniform(16, 40) * (0.55 + 0.9 * z), col=cols[rng.choice(len(cols), p=probs)],
                        b=rng.uniform(0.35, 1.0), f=rng.uniform(0.08, 0.30), ph=rng.uniform(0, 6.28),
                        vx=rng.uniform(-6, 6), vy=rng.uniform(-10, -2)))
    return out


@functools.lru_cache(maxsize=1)
def snow_field(n=150, seed=5):
    rng = np.random.default_rng(seed)
    return [dict(x=rng.uniform(0, 1), y=rng.uniform(0, 1), z=rng.uniform(0, 1), ph=rng.uniform(0, 6.28),
                 sw=rng.uniform(0.3, 1.0)) for _ in range(n)]


@functools.lru_cache(maxsize=32)
def flake_sprite(r10):
    r = r10 / 10
    s = int(math.ceil(r * 3)) * 2 + 3
    c = (s - 1) / 2
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    return np.exp(-(((xx - c) ** 2 + (yy - c) ** 2) / (2 * r * r))).astype(np.float32)


def _stamp(canvas, spr, cx, cy, color, amt):
    h, w = spr.shape
    x0, y0 = int(round(cx - w / 2)), int(round(cy - h / 2))
    x1, y1 = x0 + w, y0 + h
    cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(canvas.shape[1], x1), min(canvas.shape[0], y1)
    if cx1 <= cx0 or cy1 <= cy0:
        return
    canvas[cy0:cy1, cx0:cx1] += spr[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0, None] * (color * amt)


def background(t, cam):
    """cam: dict(sx, sy) desplazamiento en px, zoom (escala del campo), defocus (tamaño de
    las luces), lights (intensidad), snow (intensidad), base (brillo del degradado)."""
    f = base_gradient() * cam.get("base", 1.0)
    hw, hh = W // 2, H // 2
    acc = np.zeros((hh, hw, 3), np.float32)              # las luces, a media resolución
    zoom, dfc = cam.get("zoom", 1.0), cam.get("defocus", 1.0)
    lights = cam.get("lights", 1.0)
    if lights > 0.005:
        for b in bokeh_field():
            par = 0.35 + 0.65 * b["z"]
            x = (b["x"] - 0.5) * zoom ** par * W + W / 2 + cam.get("sx", 0) * par + b["vx"] * t
            y = (b["y"] - 0.5) * zoom ** par * H + H / 2 + cam.get("sy", 0) * par + b["vy"] * t
            r = b["r"] * dfc * zoom ** (0.5 * par)
            tw = 0.72 + 0.28 * math.sin(2 * math.pi * b["f"] * t + b["ph"])
            amt = 0.13 * b["b"] * tw * lights * (1.25 - 0.45 * b["z"])
            rr = max(3, int(round(r / 2)))
            _stamp(acc, bokeh_sprite(rr), x / 2, y / 2, b["col"], amt)
        f = screen(f, cv2.resize(acc, (W, H), interpolation=cv2.INTER_LINEAR))
    sn = cam.get("snow", 1.0)
    if sn > 0.01:
        layer = np.zeros((H, W, 3), np.float32)
        for s in snow_field():
            z = s["z"]
            if z > 0.86:            # los copos más cercanos van delante de la medalla (ver foreground)
                continue
            r = 0.9 + 3.2 * z
            vy = 38 + 120 * z
            x = (s["x"] * W + 22 * s["sw"] * math.sin(0.6 * t + s["ph"]) + cam.get("sx", 0) * (0.4 + 0.6 * z)) % W
            y = (s["y"] * H + vy * t) % (H + 40) - 20
            _stamp(layer, flake_sprite(int(round(r * 10))), x, y, np.float32([0.92, 0.95, 1.0]),
                   (0.16 + 0.45 * z) * sn)
        f = screen(f, layer)
    return f


def foreground_snow(f, t, cam, amt):
    """Unos pocos copos grandes y desenfocados delante de todo (profundidad)."""
    if amt <= 0.01:
        return f
    layer = np.zeros((H // 2, W // 2, 3), np.float32)
    for s in snow_field():
        z = s["z"]
        if z <= 0.86:
            continue
        r = 6 + 22 * (z - 0.86) / 0.14
        x = (s["x"] * W + 30 * s["sw"] * math.sin(0.5 * t + s["ph"]) + cam.get("sx", 0) * 1.6) % W
        y = (s["y"] * H + 190 * t) % (H + 120) - 60
        _stamp(layer, bokeh_sprite(max(3, int(r / 2))), x / 2, y / 2, np.float32([0.95, 0.96, 1.0]), 0.10 * amt)
    return screen(f, cv2.resize(layer, (W, H), interpolation=cv2.INTER_LINEAR))


# --------------------------------------------------------------------------- #
# El aire en la luz: halo y motas de polvo que solo se ven dentro del haz
# --------------------------------------------------------------------------- #
@functools.lru_cache(maxsize=1)
def dust_field(n=260, seed=31):
    rng = np.random.default_rng(seed)
    return [dict(x=rng.uniform(0, 1), y=rng.uniform(0, 1), z=rng.uniform(0, 1), ph=rng.uniform(0, 6.28),
                 f=rng.uniform(0.05, 0.16), tw=rng.uniform(0.6, 2.2)) for _ in range(n)]


def haze(f, layer, t, amt, sx=0.0):
    """Luz que se ve en el aire alrededor de lo iluminado (un halo cálido muy suave) y
    motas que flotan y brillan solo donde llega el haz."""
    if amt <= 0.01 or layer is None:
        return f
    rgb, a = layer
    lum = (rgb * a[..., None]).max(2)
    small = cv2.resize(lum, (W // 8, H // 8), interpolation=cv2.INTER_AREA)
    beam = cv2.resize(cv2.GaussianBlur(small, (0, 0), 7), (W, H), interpolation=cv2.INTER_LINEAR)
    beam = np.clip(beam * 1.6, 0, 1)
    f = f + (beam * 0.07 * amt)[..., None] * WARM
    dust = np.zeros((H // 2, W // 2), np.float32)
    for d in dust_field():
        z = d["z"]
        x = (d["x"] * W + 26 * math.sin(2 * math.pi * d["f"] * t + d["ph"]) + sx * (0.5 + z)) % W
        y = (d["y"] * H - (8 + 18 * z) * t + 14 * math.cos(2 * math.pi * d["f"] * 0.7 * t + d["ph"])) % H
        r = 0.7 + 2.6 * z * z
        b = (0.55 + 0.45 * math.sin(d["tw"] * t + d["ph"] * 3)) * (0.5 + 0.5 * z)
        h, w = dust.shape
        spr = flake_sprite(int(round(max(0.6, r / 2) * 10)))
        sh, sw = spr.shape
        x0, y0 = int(x / 2 - sw / 2), int(y / 2 - sh / 2)
        cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(w, x0 + sw), min(h, y0 + sh)
        if cx1 > cx0 and cy1 > cy0:
            dust[cy0:cy1, cx0:cx1] += spr[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0] * b
    dust = cv2.resize(dust, (W, H), interpolation=cv2.INTER_LINEAR)
    return f + (dust * beam * 0.55 * amt)[..., None] * WARM


# --------------------------------------------------------------------------- #
# Composición de la medalla
# --------------------------------------------------------------------------- #
def comp_medal(bg, layer, shadow=0.32, sigma=22):
    rgb, a = layer
    if shadow > 0:                     # halo oscuro: separa la pieza de las luces del fondo
        sh = cv2.resize(cv2.GaussianBlur(cv2.resize(a, (W // 4, H // 4), interpolation=cv2.INTER_AREA),
                                         (0, 0), sigma / 4), (W, H), interpolation=cv2.INTER_LINEAR)
        bg = bg * (1 - shadow * np.clip(sh * 1.4, 0, 1))[..., None]
    return bg * (1 - a[..., None]) + rgb * a[..., None]


def glint(f, a, k, angle=28.0, width=0.10, strength=0.55, color=WARM):
    """Brillo que cruza las piezas (k de 0 a 1), solo sobre ellas."""
    if not (0 < k < 1):
        return f
    yy, xx = np.mgrid[0:H:4, 0:W:4].astype(np.float32)
    ca, sa = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    u = ((xx / W - 0.5) * ca + (yy / H - 0.5) * sa * (H / W) * 0.6)
    band = np.exp(-((u - (-0.9 + 1.8 * k)) / width) ** 2)
    band = cv2.resize(band, (W, H), interpolation=cv2.INTER_LINEAR)
    return f + (band * a * strength)[..., None] * color


DARK_BG = dict(lights=0.10, snow=0.22, base=0.30)        # el fondo en la penumbra


def cam_bg(shot, tl):
    """Movimiento del fondo coherente con la cámara de cada plano (casi apagado)."""
    if shot == "nombre":
        u = tl / SHOT_LEN["nombre"]
        return dict(DARK_BG, sx=50 - 110 * u, sy=0, zoom=1.0, defocus=1.75)
    if shot == "lazo":
        u = tl / SHOT_LEN["lazo"]
        return dict(DARK_BG, sx=-70 + 100 * u, sy=24 * u, zoom=1.0, defocus=1.6)
    if tl <= FLOR_HOLD:
        return dict(DARK_BG, sx=40 - 50 * tl / FLOR_HOLD, sy=0, zoom=1.0, defocus=1.6)
    p = smooth((tl - FLOR_HOLD) / (SHOT_LEN["flor"] - FLOR_HOLD))
    return dict(DARK_BG, sx=-10 + 10 * p, sy=0, zoom=1.0 - 0.12 * p, defocus=1.6 - 0.6 * p)


def haze_amount(shot, tl):
    if shot != "flor" or tl <= FLOR_HOLD:
        return 1.0
    return 1.0 - smooth((tl - FLOR_HOLD) / (0.75 * (SHOT_LEN["flor"] - FLOR_HOLD)))


# --------------------------------------------------------------------------- #
# Planos
# --------------------------------------------------------------------------- #
def shot_hero(shot, t0, t):
    tl = t - t0
    cam = cam_bg(shot, tl)
    bg = background(t, cam)
    m = hero(shot, tl)
    if m is None:
        return bg, None
    f = comp_medal(bg, m, shadow=0.30)
    f = haze(f, m, t, haze_amount(shot, tl), cam.get("sx", 0))
    f = foreground_snow(f, t, cam, 0.35)
    return f, m[1]


def wall_cam(t):
    """Cámara 2D de la pared: tras el alejamiento 3D, un acercamiento muy lento hacia Elena."""
    if t < T_PARED:
        return 1.0
    u = (t - T_PARED) / (DURATION - T_PARED)
    return 1.0 + 0.10 * (u * u * (3 - 2 * u) * 0.6 + u * 0.4)


def scale_layer(img, s, interp=cv2.INTER_LINEAR):
    if abs(s - 1) < 1e-4:
        return img
    M = np.float32([[s, 0, W / 2 * (1 - s)], [0, s, H / 2 * (1 - s)]])
    return cv2.warpAffine(img, M, (W, H), flags=interp, borderMode=cv2.BORDER_REFLECT)


@functools.lru_cache(maxsize=1)
def _rpix():
    """Distancia de cada píxel al centro del cuadro, en medios altos del cuadro."""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    return np.hypot(xx - W / 2 + 0.5, yy - H / 2 + 0.5) / (H / 2)


LEVEL = 0.05                                             # brillo de las medallas aún a oscuras


def wave_masks(tau):
    """Máscaras de la onda tau segundos después de empezar: (medallas descubiertas 0..1,
    fondo descubierto 0..1, brillo del frente) y el nivel de las aún a oscuras."""
    d = NT.cam_dist(min(tau, NT.ONDA))
    r = _rpix() * (NT.HALF_H * d)                       # radio sobre la pared (m)
    R, wf = NT.wave_radius(tau), NT.wave_front(tau)
    m = np.clip((R - r) / wf + 0.5, 0, 1)
    m = m * m * (3 - 2 * m)
    hero_r = 0.047                                       # Elena ya está encendida
    m = np.maximum(m, np.clip((hero_r + 0.004 - r) / 0.008, 0, 1))
    mb = np.clip((R - r) / (3.0 * wf) + 0.15, 0, 1)
    mb = mb * mb * (3 - 2 * mb) * smooth(lin(tau, 0.0, 0.5))   # en el primer fotograma, el fondo de la flor
    ring = np.exp(-((r - R) / (0.55 * wf)) ** 2) * min(1.0, tau / 0.25) * (1 - smooth(lin(tau, 2.6, 3.4)))
    level = LEVEL * smooth(lin(tau, 0.0, 0.6))           # las de alrededor, apenas perfiladas
    return m, mb, ring, level


def shot_wall(t):
    tau = t - T_ONDA
    d = NT.cam_dist(min(tau, NT.ONDA))
    z = (NT.D0 / d) ** 0.12
    lit = dict(sx=0, sy=0, zoom=0.88 * z, defocus=1.0 * z, lights=1.0, snow=0.8, base=1.0)
    m = wall(t)
    s = wall_cam(t)
    if tau < NT.ONDA:
        mk, mb, ring, level = wave_masks(tau)
        dark = dict(lit, **DARK_BG)
        bg_d, bg_l = background(t, dark), background(t, lit)
        bg = bg_d * (1 - mb[..., None]) + bg_l * mb[..., None]
        bg = bg + (ring * 0.035)[..., None] * WARM       # el frente también se ve en el aire
    else:
        mk = ring = None
        bg = background(t, lit)
    if m is None:
        return bg, None
    rgb, a = m
    if mk is not None:                                   # la oscuridad se retira desde Elena
        gain = level + (1 - level) * mk
        rgb = rgb * (gain * (1 + 0.5 * ring))[..., None] + (ring * gain * 0.10)[..., None] * WARM
        a_vis = a * np.clip(gain * 4, 0, 1)
        # las de alrededor tapan el fondo (siluetas en la penumbra) a medida que sube su nivel;
        # en el primer fotograma solo está Elena, como en el último de la flor
        a_occ = a * np.clip(np.maximum(gain * 4, level / LEVEL), 0, 1)
    else:
        a_vis = a_occ = a
    if s != 1.0:
        rgb = scale_layer(rgb, s)
        a_occ = scale_layer(a_occ, s)
        a_vis = scale_layer(a_vis, s)
    sigma = 18 + 4 * (1 - smooth(lin(tau, 0.0, 1.0)))   # el halo de la flor (22) pasa al de la pared
    f = comp_medal(bg, (rgb, a_occ), shadow=0.30, sigma=sigma)
    # los copos grandes de delante siguen desde la flor y se van antes de los rótulos
    f = foreground_snow(f, t, lit, 0.35 * (1 - smooth(lin(t, T_PARED, T_TXT1))))
    return f, a_vis


# --------------------------------------------------------------------------- #
# Rótulos
# --------------------------------------------------------------------------- #
def _font_layer(text, file, size, ss=3):
    from PIL import Image, ImageDraw, ImageFont
    fnt = ImageFont.truetype(str(FONTS / file), int(size * ss))
    l, tp, r, b = fnt.getbbox(text)
    pad = int(size * ss * 0.4)
    img = Image.new("L", (r - l + 2 * pad, b - tp + 2 * pad), 0)
    ImageDraw.Draw(img).text((pad - l, pad - tp), text, font=fnt, fill=255)
    a = np.asarray(img, np.float32) / 255
    return cv2.resize(a, (a.shape[1] // ss, a.shape[0] // ss), interpolation=cv2.INTER_AREA)


@functools.lru_cache(maxsize=32)
def script_layer(text, size):
    return _font_layer(text, "Lobster-Regular.ttf", size)


def text_in(f, text, key, size, x, y, t, t0, t1, wght=400, tracking=0.0, color=IVORY, fade=0.7, out=0.5,
            rise=14, glow=0.0):
    op = smooth(lin(t, t0, t0 + fade)) * (1 - smooth(lin(t, t1 - out, t1)))
    if op <= 0.003:
        return f
    k = ease_out_cubic(lin(t, t0, t0 + fade * 1.5))
    yy = y + (1 - k) * rise
    f = draw_text(f, text, key, size, x, yy + 3, color=(0, 0, 0), wght=wght, tracking=tracking, align="center",
                  opacity=op * 0.6, blur_sigma=9.0)
    if glow > 0:
        f = draw_text(f, text, key, size, x, yy, color=GOLD, wght=wght, tracking=tracking, align="center",
                      opacity=op * glow, blur_sigma=14.0)
    return draw_text(f, text, key, size, x, yy, color=color, wght=wght, tracking=tracking, align="center",
                     opacity=op, blur_sigma=3.5 * (1 - k))


def veil(f, t):
    """Velo sobre la pared mientras hay rótulos: oscurece y desenfoca cada vez más."""
    k1 = smooth(lin(t, T_TXT1 - 0.2, T_TXT1 + 0.6))
    k3 = smooth(lin(t, T_TXT3 - 0.3, T_TXT3 + 0.6))
    k4 = smooth(lin(t, T_FIN - 0.4, T_FIN + 0.6))
    if k1 <= 0:
        return f
    sig = 2.0 * k1 + 5.0 * k3 + 7.0 * k4
    dark = 0.30 * k1 + 0.22 * k3 + 0.18 * k4
    if sig > 0.3:
        small = cv2.resize(f, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
        small = cv2.GaussianBlur(small, (0, 0), sig / 2)
        bl = cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)
        w = min(1.0, sig / 3.0)
        f = f * (1 - w) + bl * w
    # banda central más oscura para el texto + oscurecido general
    yy = np.linspace(0, 1, H, dtype=np.float32)[:, None]
    band = np.exp(-((yy - 0.5) / 0.20) ** 2)
    g = 1 - dark - 0.32 * k1 * band * (1 - 0.4 * k4)
    return f * g[..., None]


def titles(f, t):
    if t < T_TXT1 - 0.3:
        return f
    f = veil(f, t)
    # 1) +100 medallas navideñas hechas
    if t < T_TXT3 + 0.2:
        op = smooth(lin(t, T_TXT1, T_TXT1 + 0.9)) * (1 - smooth(lin(t, T_TXT3 - 0.45, T_TXT3 + 0.05)))
        if op > 0.003:
            k = ease_out_cubic(lin(t, T_TXT1, T_TXT1 + 1.6))
            size = 250
            f = draw_text(f, "+100", "cinzel", size, W / 2, 1000 + 18 * (1 - k), color=(0, 0, 0), wght=600,
                          tracking=0.04, align="center", opacity=op * 0.6, blur_sigma=12)
            f = draw_text(f, "+100", "cinzel", size, W / 2, 1000 + 18 * (1 - k), color=GOLD, wght=600,
                          tracking=0.04, align="center", opacity=op * 0.55, blur_sigma=22)
            f = draw_text(f, "+100", "cinzel", size, W / 2, 1000 + 18 * (1 - k), color=np.float32([1.0, 0.93, 0.80]),
                          wght=600, tracking=0.04 + 0.02 * (1 - k), align="center", opacity=op,
                          blur_sigma=5 * (1 - k))
        f = text_in(f, "medallas navideñas hechas", "cormorant_it", 74, W / 2, 1118, t, T_TXT1 + 0.55, T_TXT3 + 0.05,
                    wght=500, fade=0.8, out=0.5)
    # 2) Para los que están… y para los que siempre estarán.
    if T_TXT3 - 0.1 < t < T_FIN + 0.2:
        f = text_in(f, "Para los que están…", "cormorant_it", 88, W / 2, 900, t, T_TXT3, T_FIN + 0.05, wght=500)
        f = text_in(f, "y para los que", "cormorant_it", 88, W / 2, 1035, t, T_TXT3 + 0.8, T_FIN + 0.05, wght=500)
        f = text_in(f, "siempre estarán.", "cormorant_it", 88, W / 2, 1140, t, T_TXT3 + 1.05, T_FIN + 0.05,
                    wght=500, glow=0.25)
    # 3) ¡Feliz Navidad! y OBEKET
    if t >= T_FIN - 0.1:
        f = final_card(f, t)
    return f


def final_card(f, t):
    m0 = T_FIN
    op = smooth(lin(t, m0, m0 + 0.9))
    k = ease_out_cubic(lin(t, m0, m0 + 1.6))
    a = script_layer("¡Feliz Navidad!", 150)
    h, w = a.shape
    y = 860 + 16 * (1 - k)
    f = place_layer(f, a, (0, 0, 0), W / 2, y + 5, (w / 2, h / 2), 1.0, 0.0, op * 0.6, blur_sigma=10)
    f = place_layer(f, a, GOLD, W / 2, y, (w / 2, h / 2), 1.0, 0.0, op * 0.6, blur_sigma=20)
    gl = lin(t, m0 + 0.9, m0 + 2.2)
    rgb = None
    if 0 < gl < 1:
        xs = np.arange(w, dtype=np.float32)[None, :] / w
        ys = np.arange(h, dtype=np.float32)[:, None] / h
        band = np.exp(-(((xs + ys * 0.3) - (-0.2 + 1.5 * gl)) / 0.07) ** 2)
        rgb = (np.float32([1.0, 0.90, 0.72])[None, None, :] * (1 + 0.45 * band[..., None])).astype(np.float32)
    f = place_layer(f, a, np.float32([1.0, 0.90, 0.72]), W / 2, y, (w / 2, h / 2), 1.0, 0.0, op,
                    blur_sigma=4 * (1 - k), rgb=rgb)
    # firma de OBEKET: símbolo, logotipo y @obeket.co (entera más de 2 s antes del fundido)
    k1 = ease_out_cubic(lin(t, m0 + 0.5, m0 + 1.5))
    f = TZ.place_logo(f, TZ.logo_alpha(TZ.LOGO_SYM), W / 2, 1150, 104 * (1.06 - 0.06 * k1),
                      smooth(lin(t, m0 + 0.5, m0 + 1.1)) * 0.95, glint=lin(t, m0 + 1.2, m0 + 2.1), blur=3 * (1 - k1))
    la = TZ.logo_alpha(TZ.LOGO_TXT)
    hgt = 470 * la.shape[0] / la.shape[1]
    k2 = ease_out_cubic(lin(t, m0 + 0.65, m0 + 1.65))
    f = TZ.place_logo(f, la, W / 2, 1290 + 10 * (1 - k2), hgt, smooth(lin(t, m0 + 0.65, m0 + 1.25)) * 0.95,
                      color=np.float32([0.97, 0.96, 0.94]), blur=4 * (1 - k2))
    op2 = smooth(lin(t, m0 + 0.95, m0 + 1.65))
    if op2 > 0.003:
        size = 40
        _, _, adv = text_layer(TZ.HANDLE, "montserrat", size, 400, 0.08)
        icon = TZ.ig_icon(44)
        gap = 18
        x0 = W / 2 - (icon.shape[1] + gap + adv) / 2
        yy = 1395
        f = place_layer(f, icon, IVORY, x0 + icon.shape[1] / 2, yy - 14, (icon.shape[1] / 2, icon.shape[0] / 2),
                        1.0, 0.0, op2 * 0.9)
        f = draw_text(f, TZ.HANDLE, "montserrat", size, x0 + icon.shape[1] + gap, yy, color=IVORY, wght=400,
                      tracking=0.08, align="left", opacity=op2 * 0.9)
    return f


# --------------------------------------------------------------------------- #
# Composición por instante
# --------------------------------------------------------------------------- #
SEGS = [("nombre", 0.0), ("lazo", T_LAZO), ("flor", T_FLOR)]
XF = 0.30          # fundido corto en los cortes (entre penumbras)


def compose(t):
    if t < T_ONDA:
        k = 0 if t < T_LAZO else 1 if t < T_FLOR else 2
        f, a = shot_hero(SEGS[k][0], SEGS[k][1], t)
        for j in (1, 2):                                   # fundido alrededor de cada corte
            tc = SEGS[j][1]
            if tc - XF / 2 <= t < tc + XF / 2:
                w = smooth((t - (tc - XF / 2)) / XF)
                f0, a0 = shot_hero(SEGS[j - 1][0], SEGS[j - 1][1], t)
                f1, a1 = shot_hero(SEGS[j][0], SEGS[j][1], t)
                f = f0 * (1 - w) + f1 * w
                if a0 is not None and a1 is not None:
                    a = a0 * (1 - w) + a1 * w
    else:
        f, a = shot_wall(t)
    # un brillo cruza la pared cuando ya se ve entera
    if a is not None:
        f = glint(f, a, lin(t, T_PARED + 0.1, T_PARED + 1.3), angle=24, width=0.08, strength=0.40)
    return titles(f, t)


def grade(f):
    f = np.clip(f, 0, None)
    f = f * np.float32([1.02, 1.0, 0.97])
    s = np.clip(f, 0, 1)
    return f * 0.88 + s * s * (3 - 2 * s) * 0.12


_GRAIN = None


def post(f, t, fi):
    global _GRAIN
    if _GRAIN is None:
        _GRAIN = Grain(W, H, n=10, seed=24)
    f = grade(f)
    L = f.max(2)
    m = np.clip((L - 0.62) / 0.38, 0, 1)
    small = cv2.resize(f * m[..., None], (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    b = cv2.resize(cv2.GaussianBlur(small, (0, 0), 7), (W, H), interpolation=cv2.INTER_LINEAR)
    f = f + b * 0.22 * np.float32([1.0, 0.86, 0.70])
    f = f * vignette_mask(W, H, 0.34)[..., None]
    f = _GRAIN.apply(f, fi, 0.012)
    f = f * smooth(lin(t, 0.0, 0.7))
    return f * (1 - smooth(lin(t, DURATION - 0.9, DURATION - 0.05)))


def render_frame(fi):
    t = fi / FPS
    return finalize(post(compose(t), t, fi))


def _worker(fi):
    return fi, render_frame(fi).tobytes()


def render_video(out, audio=None, workers=None, crf=15, maxrate="18M", preset="slow", start=0.0, end=None):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    f0 = int(round(start * FPS))
    f1 = int(round((end or DURATION) * FPS))
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-"]
    if audio:
        cmd += ["-ss", f"{start:.3f}", "-i", str(audio)]
    bufsize = f"{int(maxrate[:-1]) * 2}M"
    cmd += ["-c:v", "libx264", "-preset", preset, "-crf", str(crf), "-maxrate", maxrate, "-bufsize", bufsize,
            "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.2", "-tune", "film",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-movflags", "+faststart"]
    if audio:
        cmd += ["-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-shortest"]
    cmd += [str(out)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.time()
    with Pool(workers or os.cpu_count() or 2) as pool:
        for k, (fi, data) in enumerate(pool.imap(_worker, range(f0, f1), chunksize=2)):
            proc.stdin.write(data)
            if k % 48 == 0:
                print(f"  fotograma {fi}/{f1} ({(k + 1) / max(time.time() - t0, 1e-6):.1f} fps)", flush=True)
    proc.stdin.close()
    proc.wait()
    print(f"OK {out} ({time.time() - t0:.0f}s)")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="video/MEDALLAS_navidad_1080x1920.mp4")
    ap.add_argument("--audio", default=None)
    ap.add_argument("--workers", type=int, default=None)
    ap.add_argument("--crf", type=int, default=15)
    ap.add_argument("--maxrate", default="18M")
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--end", type=float, default=None)
    ap.add_argument("--stills", default=None)
    ap.add_argument("--stills-dir", default="build/navidad/stills")
    a = ap.parse_args(argv)
    if a.stills:
        d = Path(a.stills_dir)
        d.mkdir(parents=True, exist_ok=True)
        for t in [float(x) for x in a.stills.split(",")]:
            p = d / f"still_{t:06.2f}.png"
            img = render_frame(int(round(t * FPS)))
            cv2.imwrite(str(p), cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
            print("still", p, flush=True)
        return
    render_video(a.out, a.audio, a.workers, a.crf, a.maxrate, start=a.start, end=a.end)


if __name__ == "__main__":
    main()
