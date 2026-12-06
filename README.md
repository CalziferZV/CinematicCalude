# YAMPI — Cinemática de presentación

Spot de 67 segundos para presentar **Yampi**, una figura impresa en 3D en cuatro placas, con más de dos días de impresión y tres semanas de trabajo. Tiene el tono de un anuncio de producto de alta gama: luz cálida, cámara lenta, tipografía serif y música de piano, guitarra y cuerdas.

- 🎬 **Vídeo final:** [`video/YAMPI_cinematica_1080p.mp4`](video/YAMPI_cinematica_1080p.mp4). 1920×1080, 24 fps, H.264 + AAC estéreo
- ⚡ **Teaser épico de 33 s para OBEKET:** [`video/YAMPI_OBEKET_teaser_1080p.mp4`](video/YAMPI_OBEKET_teaser_1080p.mp4). Abre con el símbolo de OBEKET, termina con la foto real de la figura y cierra con el logotipo y @obeket.co
- 📱 **Teaser en vertical 9:16 (Reels y TikTok), máxima calidad:** [`video/YAMPI_OBEKET_teaser_vertical_1080x1920.mp4`](video/YAMPI_OBEKET_teaser_vertical_1080x1920.mp4). Todos los planos 3D se renderizan en vertical a resolución nativa. Copia ligera para ver en el móvil: [`video/YAMPI_OBEKET_teaser_vertical_movil.mp4`](video/YAMPI_OBEKET_teaser_vertical_movil.mp4)
- 🎄 **Cinemática de Navidad de las medallas (vertical 9:16, 28,5 s):** [`video/MEDALLAS_navidad_1080x1920.mp4`](video/MEDALLAS_navidad_1080x1920.mp4). Copia ligera para el móvil: [`video/MEDALLAS_navidad_movil.mp4`](video/MEDALLAS_navidad_movil.mp4). Fotogramas: [`video/fotogramas_navidad/`](video/fotogramas_navidad/). Ver [Medallas de Navidad](#medallas-de-navidad)
- 📝 **Guion plano a plano:** [`GUION.md`](GUION.md)
- 🖼️ **Fotogramas clave:** [`video/fotogramas/`](video/fotogramas/)

## Estructura

| Tiempo | Bloque | Texto |
|---|---|---|
| 0:00 | Apertura: los ojos y la antena salen de la oscuridad | — |
| 0:07 | Capa a capa: una línea dorada "imprime" la figura | *Más de dos días de impresión* |
| 0:13 | Las cuatro piezas (las cuatro placas) despiezadas y ensambladas | *Tres semanas de trabajo intenso* |
| 0:23 | Órbita de cámara alrededor de Yampi | *Para crear una figura…* |
| 0:30 | Detalles: rostro, clavijero, cuerdas, contrapicado | *…con un detalle perfecto · y una calidad impoluta.* |
| 0:43 | Respiración en negro | *Presentamos* |
| 0:47 | Revelación y logotipo | **YAMPI** · *Impreso en 3D · capa a capa* |
| 0:57 | Epílogo con la foto real | *Del render… a la realidad.* |

## Cómo está hecho

1. **El modelo 3D real** (`tools/load3mf.py`, `cinematic3d/real.py`). La geometría sale del proyecto de impresión de Bambu Studio (`YAMPI_200mm_COMPLETO_CORREGIDO_COLOR_P1S.3mf`: 200 mm, 1,9 millones de triángulos). Del 3MF solo se usan la forma y las zonas pintadas, que separan los materiales; los colores se miden en las fotos de la figura impresa. También se corrigen las zonas que no coinciden con la figura real: iris, cejas y puente de la guitarra en negro, laterales de la guitarra en marrón oscuro, franja oscura bajo el flequillo y motas sueltas. El color va por vértice, así los bordes quedan suaves.
2. **Las cuatro piezas.** El modelo se corta por el cuello y por el bajo de la camiseta, y el pelo se separa por su zona, con tapas en los cortes y un casquete oscuro bajo el pelo. Así se obtienen las cuatro placas de impresión del despiece: cabeza; pelo con antenas; torso, brazos y guitarra; piernas y zapatos.
3. **Plató y planos** (`cinematic3d/studio.py`, `cinematic3d/shots.py`). Ciclorama oscuro, peana mate, luz principal cálida, contraluces y objetivos de 38 a 100 mm con profundidad de campo real, renderizados con Cycles. La órbita se renderiza a 12 fps y se interpola a 24 fps con flujo óptico.
4. **Montaje y acabado** (`cinematic/film4.py` sobre `cinematic/film2.py`). Movimientos lentos sobre los renders, efecto "capa a capa", despiece animado, tipografía Cormorant Garamond y Montserrat, etalonaje cálido, halo en las altas luces, grano fino y viñeta suave.
5. **Música original** (`cinematic/audio2.py`). Piano por síntesis aditiva, guitarra Karplus-Strong afinada, cuerdas y chelo, a 72 BPM en Re mayor. Mezcla con reverb de sala y sonoridad de -16 LUFS.
6. **Teaser para OBEKET** (`cinematic/teaser.py`, `cinematic/audio_teaser.py`). Montaje rápido de 33 s a 90 BPM sobre los mismos renders: cortes con destello en cada golpe, rótulos en Cinzel y Cormorant, revelación de YAMPI, la foto real de la figura en la mano y cierre con los logotipos de OBEKET (`assets/source/obeket_*.png`) y la cuenta @obeket.co. Música de tráiler (tambores, ostinato de cuerdas, metales graves, subida, silencio y gran golpe) masterizada para redes: osciladores de banda limitada, sin subgraves ni agudos ultrasónicos (que el códec de Instagram convierte en chisporroteo), sin saturación, -14,5 LUFS y pico real de -2 dBTP. La versión vertical (`cinematic/teaser_v.py`) usa los mismos tiempos y música con planos 3D renderizados en 9:16 (`v_*` en `cinematic3d/shots.py`), la órbita fotograma a fotograma a 24 fps y la foto real, que ya es vertical.

## Regenerar el vídeo

Requisitos: Python 3.10+, `ffmpeg` y las dependencias de `requirements.txt` (incluye `bpy`, Blender como módulo de Python). El 3MF no está en el repositorio: cópialo en `assets/source/`.

```bash
pip install -r requirements.txt

# 1. Modelo: geometría y zonas pintadas del 3MF
python -I tools/load3mf.py assets/source/YAMPI_200mm_COMPLETO_CORREGIDO_COLOR_P1S.3mf build/real/yampi_mesh.npz

# 2. Renders 3D (unos 50 min en 4 núcleos)
python -m cinematic3d.shots build/3d_real ojos antena entero entero_fondo entero_alfa cara34 clavijero \
    cuerdas_boca contrapicado heroe_izq capa_cabeza capa_pelo capa_torso capa_piernas capa_todo capa_fondo
python -m cinematic3d.shots build/3d_real/orbita --orbita
python -m cinematic.film4 --prepare-orbit

# 3. Música
python -m cinematic.audio2 --out build/score2.wav

# 4. Vídeo final
python -m cinematic.film4 --audio build/score2.wav --out video/YAMPI_cinematica_1080p.mp4

# 5. Teaser de 33 s para OBEKET (mismos renders, música propia)
python -m cinematic.audio_teaser --out build/score_teaser.wav
python -m cinematic.teaser --audio build/score_teaser.wav --out video/YAMPI_OBEKET_teaser_1080p.mp4

# 6. Teaser vertical 9:16 (planos 3D en vertical, órbita nativa a 24 fps)
python -m cinematic3d.shots build/3d_real v_ojos v_antena v_entero v_entero_fondo v_entero_alfa v_cara34 \
    v_clavijero v_cuerdas v_contrapicado v_heroe v_capa_cabeza v_capa_pelo v_capa_torso v_capa_piernas \
    v_capa_todo v_capa_fondo
python -m cinematic3d.shots build/3d_real/v_orbita --orbita-v
python -m cinematic.teaser_v --audio build/score_teaser.wav --out video/YAMPI_OBEKET_teaser_vertical_1080x1920.mp4

# Vistas rápidas del modelo y fotogramas sueltos
python -m cinematic3d.real_preview build/real/prev
python -m cinematic.film4 --stills 2,18,50
```

Versiones anteriores: la v1 (estilo tráiler tecnológico) está en `cinematic/scenes.py`, `cinematic/render.py` y `cinematic/audio.py`; la v2 usaba un modelo procedural (`cinematic3d/model.py`) en lugar del modelo real. La v4 reutiliza el montaje de la v2 y la composición de la foto real del epílogo.

## Medallas de Navidad

Cinemática vertical (1080×1920, 24 fps, 28,5 s) sobre las medallas navideñas impresas. Todas las piezas son las **mallas reales** de las 25 placas de impresión (3MF de Bambu Studio): 74 medallas de 15 colores con los diseños N1 a N4.

| Tiempo | Plano | Texto |
|---|---|---|
| 0:00 | A oscuras, una franja de luz cálida recorre "Elena" muy de cerca; se ve el polvo en el haz | — |
| 0:03 | La luz entra por la derecha y descubre el lazo y el corazón | — |
| 0:06 | La luz cruza la flor de Pascua; sin corte, la cámara se aleja hasta dejar la medalla de frente en el centro y la luz principal la descubre entera | — |
| 0:12 | La onda: la oscuridad se va desde Elena hacia fuera y descubre las demás medallas, que ya estaban en la pared, mientras la cámara se aleja | — |
| 0:16 | La pared entera, más de cien medallas | — |
| 0:17 | | *+100 medallas navideñas hechas* |
| 0:20 | | *Para los que están… y para los que siempre estarán.* |
| 0:24 | Cierre | *¡Feliz Navidad!* · OBEKET · @obeket.co |

Cómo está hecho:

1. **Mallas reales** (`tools/load_placas.py`). Lee cada placa 3MF, separa cada medalla por su objeto (`"01 Elena · N3"`), la centra en su aro y la guarda en `build/medallas/mallas/`. Las placas no están en el repositorio.
2. **Material y luz** (`cinematic3d/medallas_reales.py`, `cinematic3d/navidad3d.py`). PLA satinado del color de cada placa (medido en la hoja de revisión), con las líneas de capa de 0,2 mm en los cantos y el patrón de la última capa en la cara (solo se ven de cerca) y cantos ligeramente redondeados. Los planos de presentación son a oscuras: un foco estrecho y rasante, con su cono animado, descubre la medalla por partes, y al final entran la luz de vela cálida y los contraluces para dejarla entera. Cycles con profundidad de campo real y fondo transparente; los PNG llevan un paso de exposición de margen y la curva se aplica en el montaje, así los colores del PLA salen fieles y los brillos no se queman.
3. **La onda** (`cinematic3d/navidad_revela.py`). Elena en el centro de una rejilla hexagonal de 181 huecos: las 74 reales y repeticiones que nunca quedan junto a sí mismas ni junto a otra del mismo color. Todas están ya en su sitio, a oscuras; cuando Elena se enciende, una onda de luz las descubre de dentro hacia fuera (cada una se mece un instante al pasarle el frente) mientras la cámara se aleja 4,5 veces y la luz se aleja con ella. El radio de la onda y la distancia de la cámara salen de un solo módulo (`cinematic/navidad_tiempo.py`) que usan el 3D y el montaje, así el frente de luz cae justo sobre las medallas que se mecen. El primer fotograma de la onda es el último de la flor: no hay corte.
4. **Montaje** (`cinematic/navidad.py`). Fondo de luces desenfocadas y nieve con paralaje (casi apagado en los planos oscuros), el aire del foco (un halo y motas de polvo que solo se ven dentro del haz), la oscuridad y el frente de luz cálida de la onda, rótulos en Cinzel y Cormorant Garamond, "¡Feliz Navidad!" en Lobster (la letra de los nombres) y la firma de OBEKET.
5. **Música** (`cinematic/audio_navidad.py`). Arreglo instrumental de "Noche de paz" (Gruber, 1818, dominio público) en Re mayor a 90 BPM: en la penumbra, la celesta sola sobre un colchón grave, con un destello cada vez que se enciende la luz, y un redoble que crece mientras se descubre la medalla; en la onda, golpe grave, arpa y campanas, y los violines con la melodía hasta la nota más alta en "+100". Masterizada para Instagram como el teaser (-14,5 LUFS, -2 dBTP).

```bash
# mallas reales de las placas (los 3MF no están en el repositorio)
python -I tools/load_placas.py ruta/a/las/placas build/medallas/mallas
# planos 3D (unas 2 h en 4 núcleos)
python -m cinematic3d.navidad3d build/navidad/hero todo
python -m cinematic3d.navidad_revela build/navidad/revela todo
python -m cinematic3d.navidad_revela build/navidad/revela cola
# música y vídeo
python -m cinematic.audio_navidad --out build/navidad/musica.wav
python -m cinematic.navidad --audio build/navidad/musica.wav --out video/MEDALLAS_navidad_1080x1920.mp4
```

## Créditos

- Figura, diseño e impresión: el autor de Yampi.
- Tipografías (SIL Open Font License): Cormorant Garamond, Montserrat, Cinzel, Bebas Neue, JetBrains Mono, Fredoka y Lobster.
- Medallas de Navidad: diseño e impresión del autor. "Noche de paz" (Stille Nacht), de Franz Xaver Gruber, es de dominio público; el arreglo es propio.
