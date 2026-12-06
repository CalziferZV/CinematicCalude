"""Las medallas de Navidad impresas: placas, colores y nombres (hoja de revisión).

La geometría de cada medalla no se dibuja: sale de las placas 3MF reales
(tools/load_placas.py -> cinematic3d/medallas_reales.py). Aquí solo quedan los datos
de la hoja de revisión: el color de PLA de cada placa (medido en sus muestras) y las
medallas de cada una con su diseño.

Diseños:
  N1  rama de hojas con estrella, reno y pinos
  N2  cordillera nevada y bosque de pinos
  N3  lazo en el colgador, rama, corazón y estrella colgantes y flor de Pascua
  N4  rama de abeto con campana, estrellas y pinos

La hoja tiene 75 medallas; en las placas 3MF hay 74 (Toni, de la placa 20, no está).
"""
from __future__ import annotations

# colores de cada placa (muestreados de la hoja de revisión, sRGB)
COLORS = {
    "Rojo": (199, 22, 37), "Blanco": (243, 240, 230), "Rosa": (221, 117, 160), "Lila": (170, 135, 205),
    "Naranja calabaza": (224, 115, 44), "Beis": (215, 187, 141), "Amarillo": (233, 191, 59),
    "Azul cobalto": (37, 85, 166), "Verde": (5, 87, 67), "Azul cian": (24, 164, 206), "Cian": (24, 183, 211),
    "Turquesa": (26, 171, 159), "Verde muérdago": (52, 121, 76), "Morado": (120, 62, 157),
    "Morado índigo": (82, 67, 147),
}

PLATES = [
    (1, "Rojo", [("Álvaro", 1), ("Ana", 2), ("Andrea", 3), ("Ajax", 4)]),
    (2, "Rojo", [("Laura", 3), ("Laura", 1), ("Nuria", 1), ("Macarena", 1)]),
    (3, "Rojo", [("Sergio", 1), ("Ester", 1), ("Ester", 1), ("José", 1)]),
    (4, "Rojo", [("Gemma", 1), ("Mariavín", 1), ("Joaquina", 1), ("Loles", 3)]),
    (5, "Rojo", [("Asun", 1), ("Cristina", 1), ("Marián", 1), ("José", 1)]),
    (6, "Rojo", [("Clara", 3), ("Nicoleta", 1), ("Cristina", 1), ("Joana", 3)]),
    (7, "Blanco", [("Nadia", 3), ("Hind", 3), ("Isabel", 4), ("José", 4)]),
    (8, "Blanco", [("María Dolores", 1), ("Ángel", 3), ("Carlos", 3), ("Cristhian", 3)]),
    (9, "Blanco", [("Javi", 3), ("Álex", 3)]),
    (10, "Rosa", [("María", 4), ("Ariana", 3), ("Nicu", 2), ("Mónica", 1)]),
    (11, "Rosa", [("Deleis", 3), ("Rubí", 3), ("Nuria", 1)]),
    (12, "Lila", [("Ariana", 1), ("Mila", 1), ("Marta", 1), ("Yuri", 4)]),
    (13, "Lila", [("Mamá ∞ Papá", 2), ("Laura", 1)]),
    (14, "Naranja calabaza", [("Elia", 1), ("María", 4), ("Jésica", 3), ("Paco", 3)]),
    (15, "Beis", [("Idalmis", 3), ("Lourdes", 1), ("Ainhoa", 1), ("Mariana", 3)]),
    (16, "Amarillo", [("Euclides", 1), ("Miguel", 3), ("Sergio", 3)]),
    (17, "Azul cobalto", [("Arnolis", 2), ("Cristi", 3), ("Damián", 4)]),
    (18, "Verde", [("Antonio", 2), ("Rodrigo", 1), ("Rosi", 2)]),
    (19, "Azul cian", [("Susana", 2), ("Ángel", 3)]),
    (20, "Cian", [("Marcos", 4), ("Gabriel", 4), ("Toni", 1)]),
    (21, "Turquesa", [("Melani", 3), ("Cristina", 3)]),
    (22, "Verde muérdago", [("Julián", 2)]),
    (23, "Morado", [("Farah", 3)]),
    (24, "Morado índigo", [("Susana", 4)]),
    (25, "Rojo", [("Elena", 3)]),
]

MEDALS = []
for _p, _c, _items in PLATES:
    for _n, _d in _items:
        MEDALS.append(dict(id=len(MEDALS), plate=_p, color=_c, name=_n, design=_d))
N_MEDALS = len(MEDALS)            # 75 en la hoja
N_PLATES = len(PLATES)            # 25
N_COLORS = len(COLORS)            # 15
