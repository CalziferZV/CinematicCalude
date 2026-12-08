# Revisor 3D — prototipo local

Asistente privado para revisar figuras personalizadas antes de fabricarlas.

- **Demo** (`DEMO-0001`): pedido ficticio, dos STL de ejemplo y un cambio **simulado**.
- **Pedidos reales**: subes tu STL como v1 y, más adelante, los STL corregidos como revisiones.

Requisitos y privacidad:
- Sin dependencias: solo Python 3 (incluido en Debian). Sin pip, sin npm, sin CDNs.
- No se conecta a WhatsApp, Meshy, Rodin, Bambu Studio ni a la impresora, ni llama a servicios de pago.
  La página tiene una Content-Security-Policy que impide al navegador cargar o enviar nada fuera del propio servidor.
- Por defecto escucha solo en `127.0.0.1`: se usa a través de un túnel SSH.

## Qué hace

1. **Vistas**: frente, perfil y espalda de cada versión, renderizadas en el navegador (WebGL) a partir del STL real.
   Arrastra para girar (las vistas iguales de las dos versiones giran juntas); doble clic vuelve a la vista fija.
2. **Comparar a la misma escala**: la versión vigente se muestra encima de la que elijas en «Comparando … con».
   Las dos usan el mismo encuadre (mismo centro y mismos mm por píxel), así que una diferencia de tamaño se ve tal cual.
   Se indica el alto del recuadro en mm y las dimensiones X × Y × Z de cada STL.
3. **Nuevo pedido desde un STL**: crea un pedido real con tu archivo como **v1**, pendiente de aprobación.
4. **Subir revisión**: guarda otro STL del mismo pedido como v2, v3…; cada revisión **queda pendiente**
   y la aprobación anterior deja de ser vigente (se conserva en el registro).
5. **Aprobar** guarda exactamente la versión: id, archivo interno, nombre original, **SHA-256 del STL**,
   tamaño, fecha (UTC) y si era simulada. El servidor vuelve a calcular la huella del archivo en disco y rechaza
   la aprobación si no coincide con la que estás viendo, o si no es la versión vigente.
6. **Demo**: «Pedir cambio (simulado)» carga el segundo modelo de ejemplo; el texto no lo procesa ninguna IA.

Orientación esperada del STL: **Z hacia arriba y el frente de la figura mirando a −Y** (como en los laminadores).

### Validación de los STL subidos

- Límite de tamaño: **50 MB** por archivo (cámbialo con `--max-mb`). Se comprueba en el navegador y en el servidor;
  el servidor no llega a leer un cuerpo mayor que el límite.
- Se aceptan STL **binarios** (el tamaño debe cuadrar exactamente con el número de triángulos) y **ASCII**
  (estructura `facet / outer loop / vertex ×3 / endloop / endfacet` completa).
- Se rechazan: archivos vacíos o cortados, sin triángulos, con coordenadas NaN/infinito, sin volumen
  (todo en un punto) y cualquier otro formato renombrado a `.stl`.
- Avisa (sin rechazar) si la pieza mide menos de 2 mm o más de 1 m, por si se exportó en otra unidad.
- Una revisión idéntica (mismo SHA-256) a la versión vigente se rechaza.

### Nombres internos seguros

- El servidor genera el id de pedido (`P-AAAAMMDD-xxxxxx`, aleatorio) y guarda cada versión como `v1.stl`, `v2.stl`…
- El nombre original del archivo solo se guarda como dato informativo (sin rutas ni caracteres de control); nunca se usa
  para construir rutas. Los ids de pedido y versión se validan con una expresión regular antes de tocar el disco.
- Las subidas exigen `Content-Type: application/octet-stream` y mismo origen, así que otra web abierta en tu
  navegador no puede subir archivos ni aprobar versiones.

### Dónde se guardan los datos

```
data/
├── demo/                      ← solo la demo (se puede reiniciar)
│   ├── state.json
│   ├── aprobaciones.jsonl
│   └── versions/v1.stl, v2.stl
└── pedidos/                   ← pedidos reales (reiniciar la demo no los toca)
    └── P-20261208-a1b2c3/
        ├── state.json         ← pedido, versiones y aprobación de cada versión
        ├── aprobaciones.jsonl ← registro de aprobaciones, solo se añaden líneas
        └── versions/v1.stl, v2.stl …   ← copia exacta de cada STL subido
```

Si vienes de la primera versión (con `data/state.json`), al arrancar se mueve automáticamente a `data/demo/`,
conservando sus aprobaciones.

Para borrar un pedido real de prueba: para el servidor y ejecuta `rm -r data/pedidos/<id>`.

## Arrancar en Debian (servidor sin escritorio)

```bash
sudo apt update && sudo apt install -y git python3
git clone https://github.com/CalziferZV/CinematicCalude.git
cd CinematicCalude/revisor3d
git checkout claude/nice-edison-gn767s     # hasta que se fusione la PR
python3 -m unittest discover -s tests      # opcional: pruebas
python3 server.py                          # http://127.0.0.1:8080
```

Desde tu ordenador abre un túnel SSH y entra en <http://localhost:8080>:

```bash
ssh -N -L 8080:127.0.0.1:8080 usuario@IP_DEL_SERVIDOR
```

(`python3 server.py --host 0.0.0.0` lo abre a la red local, **sin contraseña**: no recomendado.)

## Probar el flujo completo

**Demo**: estado «Pendiente: v1» → **Aprobar v1** → escribe `corrige la nariz de perfil` → **Pedir cambio (simulado)**
→ v2 marcada CAMBIO SIMULADO y pedido pendiente → **Aprobar v2**.

**Pedido real** (los archivos se eligen en tu ordenador, desde el navegador):

1. Despliega **Nuevo pedido desde un STL**, pon una referencia, elige tu STL y pulsa **Crear pedido con este STL**.
   El selector «Pedido» cambia al nuevo id y el estado es **«Pendiente de aprobación: versión v1»**.
2. Pulsa **Aprobar v1** → «Aprobado: versión v1».
3. En **Subir revisión**, escribe qué cambia, elige el STL corregido y pulsa **Subir revisión**
   → v2 arriba, v1 debajo a la misma escala, estado **«Pendiente de aprobación: versión v2 (la última aprobada era v1…)»**.
4. Pulsa **Aprobar v2** → «Aprobado: versión v2».
5. Prueba a subir un archivo que no sea STL: aparece el motivo del rechazo y no se crea nada.
6. En el servidor, comprueba que la huella aprobada es la del archivo guardado:

```bash
cat data/pedidos/*/aprobaciones.jsonl
sha256sum data/pedidos/*/versions/*.stl
```

Si no tienes STL a mano en tu ordenador, copia los de ejemplo desde el servidor:
`scp usuario@IP_DEL_SERVIDOR:CinematicCalude/revisor3d/samples/figura_v*.stl .`

### Lo mismo desde la terminal del servidor (sin navegador)

```bash
python3 server.py &
sleep 2
B=http://127.0.0.1:8080
P=$(curl -s -X POST "$B/api/pedidos?nombre=figura_v1.stl&referencia=Prueba%20terminal" \
      -H 'Content-Type: application/octet-stream' --data-binary @samples/figura_v1.stl \
    | python3 -c 'import sys,json;print(json.load(sys.stdin)["pedido"])'); echo "Pedido $P"
SHA1=$(sha256sum samples/figura_v1.stl | cut -d' ' -f1)
curl -s -X POST "$B/api/pedidos/$P/aprobar" -H 'Content-Type: application/json' -d "{\"version\":\"v1\",\"sha256\":\"$SHA1\"}"; echo
curl -s -X POST "$B/api/pedidos/$P/revisiones?nombre=figura_v2.stl&nota=nariz" \
     -H 'Content-Type: application/octet-stream' --data-binary @samples/figura_v2.stl >/dev/null
curl -s "$B/api/pedidos/$P" | python3 -c 'import sys,json;print(json.load(sys.stdin)["resumen"]["texto_estado"])'
echo 'no soy un stl' > /tmp/roto.stl
curl -s -X POST "$B/api/pedidos?nombre=roto.stl" -H 'Content-Type: application/octet-stream' --data-binary @/tmp/roto.stl; echo
kill %1
```

### API (todo bajo 127.0.0.1)

| Método y ruta | Uso |
|---|---|
| `GET /api/pedidos` | Lista de pedidos (demo + reales) y límite de tamaño |
| `GET /api/pedidos/<id>` | Pedido, versiones, aprobaciones y estado calculado |
| `GET /modelos/<id>/<vN>.stl` | STL exacto de una versión |
| `POST /api/pedidos?nombre=&referencia=&cliente=` | Cuerpo: STL (`application/octet-stream`). Crea pedido real con v1 |
| `POST /api/pedidos/<id>/revisiones?nombre=&nota=` | Cuerpo: STL. Añade revisión pendiente |
| `POST /api/pedidos/<id>/aprobar` | JSON `{"version":"vN","sha256":"…"}` |
| `POST /api/pedidos/DEMO-0001/cambio` | JSON `{"texto":"…"}` (solo demo, simulado) |
| `POST /api/demo/reiniciar` | Reinicia solo la demo |

## Dejarlo como servicio (opcional)

```bash
sudo tee /etc/systemd/system/revisor3d.service >/dev/null <<UNIT
[Unit]
Description=Revisor 3D (prototipo local)
After=network.target

[Service]
User=$USER
WorkingDirectory=$PWD
ExecStart=/usr/bin/python3 $PWD/server.py --host 127.0.0.1 --port 8080
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload && sudo systemctl enable --now revisor3d
journalctl -u revisor3d -f
```

(Ejecútalo desde `CinematicCalude/revisor3d`, para que `$PWD` apunte a la carpeta correcta.)

## Archivos

| Archivo | Qué es |
|---|---|
| `server.py` | Servidor HTTP, validación de STL, pedidos, versiones y aprobaciones (biblioteca estándar) |
| `static/viewer.js` | Visor STL en WebGL hecho a mano, con encuadre común para comparar a la misma escala |
| `static/app.js`, `index.html`, `style.css` | Interfaz |
| `generate_samples.py` | Genera los dos STL de ejemplo de la demo (`samples/`) |
| `tests/test_flujo.py` | Pruebas de la demo |
| `tests/test_pedidos.py` | Pruebas de pedidos reales: dos STL, archivos inválidos, límite, nombres seguros, revisión que invalida la aprobación, separación demo/reales, migración |

## Limitaciones de esta versión

- Sin usuarios ni contraseña: acceso por túnel SSH.
- No se pueden renombrar ni borrar pedidos desde la interfaz.
- La orientación se toma tal cual del STL (Z arriba, frente hacia −Y); no hay botón para reorientar.
- Los STL de ejemplo de la demo sirven para ver y comparar; no están preparados para imprimir.
