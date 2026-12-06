"""Tiempos de la cinemática de Navidad, compartidos por los planos 3D (Blender) y el
montaje: un solo sitio para los cortes, el alejamiento de la cámara y la onda.

Vertical 1080x1920, 24 fps, 28,5 s. "Noche de paz" a 90 BPM en 3/4: un compás = 2 s.

   0.0- 3.0  nombre  a oscuras; una luz estrecha recorre "Elena"
   3.0- 6.0  lazo    la luz aparece por un lado y descubre el lazo y el corazón
   6.0-12.0  flor    la luz cruza la flor de Pascua; la cámara se aleja hasta dejar la
                     medalla de frente en el centro y la luz principal la descubre entera
  12.0-16.0  onda    las demás ya están ahí, a oscuras: una onda de luz sale de Elena y
                     las va descubriendo hacia fuera mientras la cámara se aleja
  16.0-28.5  pared   la pared entera, con los rótulos

Sin dependencias (ni bpy ni numpy): lo importan los dos lados.
"""
from __future__ import annotations

import math

FPS = 24
DURATION = 28.5
SHOTS = {"nombre": 3.0, "lazo": 3.0, "flor": 6.0}
T_LAZO = SHOTS["nombre"]                      # 3.0
T_FLOR = T_LAZO + SHOTS["lazo"]               # 6.0
T_ONDA = T_FLOR + SHOTS["flor"]               # 12.0 (compás 7)
ONDA = 4.0                                    # la onda y el alejamiento
T_PARED = T_ONDA + ONDA                       # 16.0
COLA_STEP = 3                                 # la pared quieta, a 8 fps (el montaje funde)
ONDA_FRAMES = int(round(ONDA * FPS))          # 96

# rótulos (en compases de la música: 18 s es la nota más alta; 20 s y 24 s, frases)
T_TXT1, T_TXT3, T_FIN = 17.0, 20.0, 24.0

# encuadre de la cámara (objetivo de 100 mm, sensor de 36 mm en vertical)
HALF_H = 0.18                                 # medio alto del cuadro / distancia
HALF_W = HALF_H * 1080 / 1920
D0 = 0.08 * 1920 / 560 * 100 / 36             # Elena de frente: el aro ocupa 560 px de alto
D1 = 3.40                                     # la pared llena el cuadro


def clamp01(u):
    return min(max(u, 0.0), 1.0)


def cam_curve(u):
    """Alejamiento: arranca suave, va deprisa al principio (lo empuja la onda) y se posa
    despacio. Velocidad 12 u (1-u)^2: e(u) = 1 - (1-u)^3 (1+3u)."""
    u = clamp01(u)
    return 1 - (1 - u) ** 3 * (1 + 3 * u)


def cam_dist(tau):
    """Distancia de la cámara a la pared tau segundos después de empezar la onda
    (interpola el logaritmo: velocidad de zoom aparente uniforme)."""
    e = cam_curve(tau / ONDA)
    return math.exp(math.log(D0) + (math.log(D1) - math.log(D0)) * e)


# frente de la onda, en fracciones del medio alto del cuadro: sale del borde de Elena
# (0.37) y pasa las esquinas del cuadro (1.15) hacia los 2,3 s
RHO0, RHO1 = 0.37, 1.60


def wave_rho(tau):
    u = clamp01(tau / ONDA)
    return RHO0 + (RHO1 - RHO0) * u ** 0.85


def wave_radius(tau):
    """Radio del frente de la onda sobre la pared (m). Crece siempre: la cámara se aleja y
    el frente avanza por el cuadro."""
    if tau <= 0:
        return RHO0 * HALF_H * D0
    return wave_rho(tau) * HALF_H * cam_dist(tau)


def wave_front(tau):
    """Anchura del borde suave del frente (m): la misma en pantalla a cualquier distancia."""
    return 0.10 * HALF_H * cam_dist(max(tau, 0.0))


def wave_time(r):
    """Instante en que el frente pasa por el radio r (búsqueda binaria)."""
    if r <= wave_radius(0.0):
        return 0.0
    lo, hi = 0.0, ONDA
    if wave_radius(hi) < r:
        return ONDA
    for _ in range(48):
        mid = (lo + hi) / 2
        if wave_radius(mid) < r:
            lo = mid
        else:
            hi = mid
    return hi


def ripple(s):
    """Respuesta de una medalla cuando la cruza la onda (s = segundos desde que pasa el
    frente): (inclinación en grados, empuje hacia la cámara 0..1). Se inclina primero
    hacia dentro y luego hacia fuera, amortiguado, como al pasar una ola."""
    s = s + 0.06
    if s <= 0:
        return 0.0, 0.0
    tilt = 7.0 * math.exp(-s / 0.34) * math.sin(2 * math.pi * s / 0.72)
    push = math.exp(-((s - 0.20) / 0.17) ** 2)
    return tilt, push
