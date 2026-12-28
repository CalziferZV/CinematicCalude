# Revisor 3D — prototipo local

Asistente privado para revisar figuras personalizadas antes de fabricarlas.

- **Demo** (`DEMO-0001`): pedido ficticio, dos STL de ejemplo y un cambio **simulado**.
- **Pedidos reales**: subes tu **STL o 3MF** (por ejemplo, un proyecto de Bambu Studio) como v1 y, más adelante,
  los archivos corregidos como revisiones.

Requisitos y privacidad:
- Sin dependencias: solo Python 3 (incluido en Debian). Sin pip, sin npm, sin CDNs.
- No se conecta a WhatsApp, Meshy, Rodin, Bambu Studio ni a la impresora, ni llama a servicios de pago. Telegram y los avisos son opcionales: solo se conectan si los configuras.
  La página tiene una Content-Security-Policy que impide al navegador cargar o enviar nada fuera del propio servidor.
- Escucha solo en `127.0.0.1`: se usa a través de Tailscale o de un túnel SSH.

## Qué hace

1. **Vistas**: frente, perfil y espalda de cada versión, renderizadas en el navegador (WebGL) a partir del archivo real
   (STL, o la geometría de la placa elegida de un 3MF, sin convertir nada a mano).
   Arrastra para girar (las vistas iguales de las dos versiones giran juntas); doble clic vuelve a la vista fija.
2. **Comparar a la misma escala**: la versión vigente se muestra encima de la que elijas en «Comparando … con».
   Las dos usan el mismo encuadre (mismo centro y mismos mm por píxel), así que una diferencia de tamaño se ve tal cual.
   Se indica el alto del recuadro en mm y las dimensiones X × Y × Z de cada STL.
3. **Nuevo pedido desde un STL o 3MF**: crea un pedido real con tu archivo como **v1**, pendiente de aprobación.
4. **Subir revisión**: guarda otro STL o 3MF del mismo pedido como v2, v3…; cada revisión **queda pendiente**
   y la aprobación anterior deja de ser vigente (se conserva en el registro).
5. **Aprobar** guarda exactamente la versión: id, archivo interno, nombre original, **SHA-256 del archivo original**
   (el STL o el 3MF tal como lo subiste), la **placa revisada** si es un 3MF (id, nombre, objetos y huella de su malla),
   tamaño, fecha (UTC) y si era simulada. El servidor vuelve a calcular la huella del archivo en disco y rechaza
   la aprobación si no coincide con la que estás viendo, o si no es la versión vigente.
6. **Retirar aprobación**: si te equivocas (o quieres aprobar otra placa), la versión vigente vuelve a pendiente. El
   registro conserva las dos anotaciones: la aprobación y la retirada, con su motivo.
7. **Anotar un cambio**: apuntas lo que hay que corregir en la versión vigente. Queda escrito en el pedido hasta que
   subas la revisión; no modifica el modelo ni lo procesa ninguna IA.
8. **Superponer las dos**: dibuja las dos versiones comparadas en el mismo recuadro. La otra asoma en azul solo donde
   sobresale de la vigente (lo que la vigente ha añadido no se marca).
9. **Usar como frente**: si «Frente» no enseña el lado que toca, elige el bueno. Solo giran las vistas del pedido; el
   archivo, su SHA-256 y la aprobación no cambian. También puedes ver el otro perfil, desde arriba y desde abajo.
10. **Descargar original**: devuelve el archivo exacto de una versión, tras comprobar que conserva su SHA-256.
11. **Archivar pedido**: lo quita de la lista sin borrar nada; se recupera desde «Ver archivados».
12. **Demo**: «Pedir cambio (simulado)» carga el segundo modelo de ejemplo; el texto no lo procesa ninguna IA.

Orientación: **Z hacia arriba y el frente mirando a −Y**, como la vista «Frente» de Bambu Studio.

### Archivos 3MF (Bambu Studio y otros)

- Se lee el 3MF directamente en el servidor (es un ZIP con XML), sin Bambu Studio y sin convertirlo a STL a mano.
  El 3MF original se guarda **intacto** (`vN.3mf`) y es el que identifica la aprobación por su SHA-256.
- Para el visor se extrae la geometría de cada placa a un archivo interno (`vN.placa-P.bin`), con su propia huella.
- Se respetan las **unidades** del archivo (micras, mm, cm, pulgadas, pies, metros → mm), la **posición** (las
  transformaciones de cada objeto y de cada componente, incluida la placa en la que está) y la **orientación**
  (rotaciones y espejos). Se muestran las medidas y la posición en el proyecto de cada placa.
- **Varias placas** (proyectos de Bambu Studio / Orca, `Metadata/model_settings.config`): se ven todas en miniatura y
  **cada una se aprueba por separado** (o todas las pendientes de una vez). La versión queda aprobada cuando lo están
  todas, salvo las que marques como «no se fabrica». Al comparar, se señalan las que son iguales a la otra versión. Un 3MF sin placas se muestra como «Escena completa».
- Se omiten las piezas que no se imprimen: modificadores, volúmenes negativos y bloqueadores/forzadores de soporte.
- Si no hay geometría utilizable, se explica el motivo en vez de mostrar una vista vacía: placa vacía, solo
  modificadores, archivo laminado (solo G-code), geometría de extensiones no compatibles (beam lattice, slices,
  volumétrica…), o un error concreto del archivo. Las placas sin geometría aparecen deshabilitadas con su motivo.
- En la vista del modelo no se muestran colores del AMS.

Comprobaciones de seguridad del 3MF:
- Tamaño del archivo subido: el mismo límite que un STL (`--max-mb`, 500 MB).
- **Al descomprimir**: se cuentan los bytes realmente descomprimidos (sin fiarse de lo que declara el ZIP) y se corta
  al pasar de `--max-3mf-mb` (4096 MB por defecto). Además: máximo 10 000 entradas, 16 niveles
  de componentes y 200 000 colocaciones de piezas. Se detectan ciclos.
- No se extrae nada a disco; se rechazan ZIP cifrados, XML con DOCTYPE/ENTITY (bombas de entidades, entidades
  externas), XML mal formado, índices de triángulo fuera de rango, coordenadas o transformaciones NaN/infinitas
  y unidades desconocidas.
- **No hay máximo de triángulos.** Solo se para, explicándolo, si al servidor le quedarían menos de 256 MB de memoria
  libre, o si la tarjeta gráfica del ordenador donde lo ves no puede con el modelo.
- Rendimiento medido: un millón de triángulos, unos 4 s y 95 MB de memoria en el servidor; cinco millones, unos 20 s y
  435 MB. El navegador guarda cada modelo una sola vez, aunque se vea en varios recuadros. Necesita WebGL 2.

### Validación de los STL subidos

- Límite de tamaño: **500 MB** por archivo (cámbialo con `--max-mb`). Se comprueba en el navegador y en el servidor;
  el servidor no llega a leer un cuerpo mayor que el límite.
- Se aceptan STL **binarios** (el tamaño debe cuadrar exactamente con el número de triángulos) y **ASCII**
  (estructura `facet / outer loop / vertex ×3 / endloop / endfacet` completa).
- Se rechazan: archivos vacíos o cortados, sin triángulos, con coordenadas NaN/infinito, sin volumen
  (todo en un punto) y cualquier otro formato renombrado a `.stl`.
- Avisa (sin rechazar) si la pieza mide menos de 2 mm o más de 1 m, por si se exportó en otra unidad.
- Una revisión idéntica (mismo SHA-256) a la versión vigente se rechaza (también para 3MF).

### Nombres internos seguros

- El servidor genera el id de pedido (`P-AAAAMMDD-xxxxxx`, aleatorio) y guarda cada versión como `v1.stl`, `v2.3mf`…
  El tipo se decide por el contenido (un 3MF es un ZIP), no por la extensión.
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
        └── versions/
            ├── v1.stl                  ← copia exacta de cada archivo subido
            ├── v2.3mf
            └── v2.placa-1.bin …        ← geometría de cada placa del 3MF, solo para el visor
```

Si vienes de la primera versión (con `data/state.json`), al arrancar se mueve automáticamente a `data/demo/`,
conservando sus aprobaciones.

Para borrar un pedido real de prueba: para el servidor y ejecuta `rm -r data/pedidos/<id>`.

## Siempre encendido y accesible desde el iPhone (Tailscale)

`instalar.py` deja el Revisor arrancado con el Debian y accesible en privado desde tus dispositivos con Tailscale, sin
túneles SSH ni ventanas abiertas. Desde Windows PowerShell, una sola vez:

```powershell
ssh -t atlantis@192.168.1.10 'set -e; cd ~/revisor3d-pr3; git fetch origin claude/nice-edison-gn767s; git checkout claude/nice-edison-gn767s; git pull --ff-only origin claude/nice-edison-gn767s; exec python3 revisor3d/instalar.py'
```

Al terminar muestra la dirección, con esta forma: `http://NOMBRE.TU-RED.ts.net:8093`. En el iPhone: activa Tailscale con
la misma cuenta, ábrela en Safari y usa **Compartir > Añadir a pantalla de inicio**.

Qué hace, y qué no:
- Crea un servicio de systemd **de tu usuario** (no de root). El Revisor sigue escuchando solo en `127.0.0.1`.
- Añade **un puerto propio** en Tailscale (`tailscale serve`, 8093). No usa Funnel: no se publica en Internet.
- Solo entra la **cuenta dueña del equipo** en Tailscale, y cada aprobación guarda qué cuenta la hizo. Para otras cuentas:
  `python3 instalar.py --usuario una@ejemplo.com --usuario otra@ejemplo.com`.
- No toca Nextcloud, Apache, Nginx, Docker ni el cortafuegos. Si el puerto ya lo usa otra cosa, se detiene antes de
  cambiar nada; al acabar comprueba que los demás puertos de Tailscale siguen igual.
- La dirección es `http://`, sin candado: el cifrado lo pone Tailscale entre tus dispositivos. Así el nombre del equipo no
  acaba en los registros públicos de certificados.

| Para | En el Debian, dentro de `revisor3d/` |
|---|---|
| Ver si todo está bien | `python3 instalar.py --estado` |
| Actualizar | `git pull --ff-only && sh arrancar.sh --port 8093` |
| Ver mensajes del servidor | `journalctl --user -u revisor3d -n 50` |
| Deshacerlo (los pedidos no se tocan) | `python3 instalar.py --quitar` |

`arrancar.sh` hace una copia de seguridad en `copias/` (las 5 últimas; los modelos se enlazan y apenas ocupan), ejecuta las
pruebas y reinicia. Esas copias protegen de un error al actualizar, **no de un fallo del disco**.

## Puente con el PC (Windows)

`windows/puente.ps1` une una carpeta de Windows con el Revisor, por Tailscale. No hay que instalar nada más: usa el
PowerShell que ya trae Windows. Desde PowerShell, con la última versión ya en el Debian:

```powershell
scp atlantis@192.168.1.10:revisor3d-pr3/revisor3d/windows/puente.ps1 "$env:TEMP\puente.ps1"
powershell -ExecutionPolicy Bypass -File "$env:TEMP\puente.ps1" -Instalar
```

Encuentra solo el Revisor en tu red de Tailscale, crea la carpeta `Revisor 3D` (con acceso directo en el escritorio) y
arranca con Windows.

- **1. Para revisar**: lo que guardes aquí se envía solo. El **nombre del archivo es el pedido**: un nombre nuevo crea el
  pedido; el mismo nombre con cambios sube una revisión. No envía dos veces el mismo contenido.
- **2. Aprobados**: el archivo exacto que has aprobado, comprobado por su SHA-256 y de solo lectura. Si deja de valer (otra
  versión, aprobación retirada, pedido archivado) o alguien lo modifica, pasa a **Ya no vigentes**.
- **3. Copias de seguridad**: una vez al día, y **solo si hay algo nuevo**, trae lo que falte de los pedidos del Debian,
  comprobado por SHA-256. Cada modelo se guarda una sola vez. Si una ficha cambia, la anterior queda en «Versiones
  anteriores». Lo que se borre en el Debian no se borra aquí. Para recuperar, `LEEME - cómo recuperar.txt` trae el comando.
- **Estado.txt**: cómo va cada pedido, los cambios pedidos y cualquier problema.

No modifica modelos y no se conecta a la impresora. Nunca borra tus archivos. Para quitarlo,
el mismo comando con `-Quitar`.

## Laminar desde el iPhone

Con una placa aprobada de un **.3mf**, aparece «Laminar». El Debian apunta la petición y el puente de Windows la hace con el
Bambu Studio instalado, sobre una **copia** del archivo aprobado y con los ajustes que lleva dentro. Si el PC está apagado,
queda en cola. **Laminar solo calcula: no imprime, no conecta con la impresora y no autoriza a imprimir.**

- Devuelve tiempo, gramos totales y por filamento, coste del material, tiempo por tipo de línea, avisos y capas. Los datos
  salen del G-code recién hecho, de `slice_info.config` y de `result.json`. Un 3MF puede llevar tiempos de un laminado
  antiguo: si no hay G-code nuevo de esa placa y solo de esa, no se da por bueno.
- **Ver las capas** dibuja las trayectorias reales de ese G-code. No es una captura de Bambu Studio. El G-code no sale del PC
  y se borra al terminar; lo que se manda no sirve para imprimir.
- El precio por kilo es el del perfil de Bambu Studio, o el que pongas tú. El coste es solo de material.
- El resultado queda unido al SHA-256, la versión, la placa, la huella de los ajustes y la versión de Bambu Studio. Deja de valer
  si subes otra revisión, retiras la aprobación, archivas el pedido o se actualiza Bambu Studio. Los ajustes van dentro del
  3MF: cambiarlos es subir otra revisión.
- Solo acepta proyectos para la **P1S** (`$Impresora` en `puente.ps1`). Si es de otra, o falta un perfil, lo dice y no cambia nada.
- Compara 37 ajustes del proyecto con los que ha usado Bambu Studio y avisa de cualquier diferencia.

`windows/probar_laminado.ps1` comprueba si una versión de Bambu Studio lamina bien por órdenes y la compara con la ventana.
Verificado con la 02.09.02.65: mismo tiempo, peso y capas.

## Avisos en el iPhone (ntfy)

Con el Revisor ya instalado, en el Debian: `python3 revisor3d/avisos.py --configurar`, y sigue los pasos: instalar la app
**ntfy**, suscribirse al canal que muestra y recibir una prueba. Te avisa de cada pedido o versión nueva; al tocar el
aviso se abre el pedido en el Revisor (con Tailscale activado).

- El aviso lleva solo el número de pedido, la versión y la dirección privada. **Nunca** nombres, notas, imágenes ni archivos.
- Pasa por los servidores de ntfy.sh y de Apple. El nombre del canal es aleatorio y hace de contraseña: no lo enseñes.
- No abre puertos. `--probar` manda una prueba, `--estado` comprueba y `--quitar` lo deshace.

## Mando por Telegram

Con el Revisor ya instalado (`instalar.py`), un bot privado te manda las vistas y te deja aprobar, pedir cambios y enviar
archivos desde el chat.

1. En Telegram, abre [@BotFather](https://t.me/BotFather), envía `/newbot`, elige un nombre y copia el **token**. Es como
   una contraseña: no lo compartas.
2. En el Debian: `python3 revisor3d/telegram_bot.py --configurar`. Pega el token y manda al bot el código que aparece.

| En el chat | Qué hace |
|---|---|
| `/pedidos` | Lista los pedidos; al abrir uno manda frente, perfil y espalda, con botones |
| ✅ Aprobar | Enseña el SHA-256 completo y pide confirmación. Placa por placa; pasa sola a la siguiente |
| ✏️ Pedir un cambio | Respondes con el texto y queda anotado en la versión. No modifica el modelo |
| 🔍 Comparar | Las dos versiones superpuestas, a la misma escala |
| Enviar un `.3mf` o `.stl` | Pregunta si es un pedido nuevo o una revisión. Máximo 20 MB (límite de Telegram) |

- Avisa cuando se sube una versión o se aprueba algo desde otro sitio.
- **Solo atiende a la cuenta emparejada**, en su chat privado. A los demás no les contesta.
- No abre puertos: el Debian pregunta a Telegram si hay mensajes. Usa la misma API que la web y las mismas reglas; un
  botón de una versión anterior no aprueba la nueva. Las aprobaciones quedan firmadas como «propietario (Telegram)».
- **Lo que pasa por los servidores de Telegram**: nombres y estado de los pedidos, las imágenes y lo que escribas o envíes
  al chat. Los STL y 3MF guardados en el Debian no se mandan.
- El token se guarda en `~/.config/revisor3d/telegram.json`, legible solo por tu usuario.
- `--estado` comprueba que funciona; `--quitar` lo para y borra el token. Mensajes: `journalctl --user -u revisor3d-telegram`.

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

**Pedido real con 3MF** (los archivos se eligen en tu ordenador, desde el navegador). Si no tienes archivos a mano,
el repositorio trae `samples/proyecto_v1.3mf` y `samples/proyecto_v2.3mf`: proyectos **sintéticos con la estructura de
Bambu Studio** (placa 1: la figura y un modificador que se omite; placa 2: una peana de repuesto). Cópialos a tu
ordenador con `scp atlantis@192.168.1.10:revisor3d-pr3/revisor3d/samples/proyecto_v*.3mf .` o usa un 3MF tuyo guardado con
«Archivo > Guardar proyecto» en Bambu Studio.

1. **Nuevo pedido desde un STL o 3MF** → elige `proyecto_v1.3mf` → «Pendiente de aprobación: versión v1».
2. En «Placa a revisar» cambia entre *Placa 1 — figura* y *Placa 2 — peana_repuesto*: cambian las vistas, las medidas
   y la posición. Vuelve a la placa 1 y pulsa **Aprobar v1 · Placa 1** → «1 de 2 placas
   aprobadas»; aprueba también la 2 → «Aprobado: versión v1 (2 placas)».
3. **Subir revisión** con `proyecto_v2.3mf` → v2 encima de v1 a la misma escala, estado **pendiente**.
4. **Aprobar las 2 pendientes** → «Aprobado: versión v2 (2 placas)». El registro muestra el SHA-256 del 3MF y cada placa.
5. Sube un archivo que no sirva (por ejemplo, un `.gcode.3mf` laminado): aparece el motivo y no se crea nada.

**Pedido real con STL** (igual que antes):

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
sha256sum data/pedidos/*/versions/*.stl data/pedidos/*/versions/*.3mf
```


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
| `POST /api/pedidos?nombre=&referencia=&cliente=` | Cuerpo: STL o 3MF (`application/octet-stream`). Crea pedido real con v1 |
| `POST /api/pedidos/<id>/revisiones?nombre=&nota=` | Cuerpo: STL o 3MF. Añade revisión pendiente |
| `GET /modelos/<id>/<vN>/placa-<P>.bin` | Geometría de la placa P de un 3MF (malla indexada, mm) |
| `POST /api/pedidos/<id>/aprobar` | JSON `{"version":"vN","sha256":"…"}` (+ `"placa":"P"` si es un 3MF) |
| `GET /api/copia` y `/api/copia/<id>/<archivo>` | Lista de archivos con su huella, y cada archivo, para la copia de seguridad |
| `GET /archivos/<id>/<vN>` | Descarga el archivo original de una versión |
| `POST /api/pedidos/<id>/retirar` | JSON `{"version","sha256","placa","motivo"}`. Retira la aprobación vigente (de esa placa) |
| `POST /api/pedidos/<id>/excluir` | JSON `{"version","sha256","placa","excluir":true\|false}`. Placa que no se fabrica |
| `POST /api/pedidos/<id>/nota` | JSON `{"version","texto"}`. Anota un cambio pendiente |
| `POST /api/pedidos/<id>/ajustes` | JSON `{"giro_frente":0\|90\|180\|270,"archivado":true\|false}` |
| `POST /api/pedidos/DEMO-0001/cambio` | JSON `{"texto":"…"}` (solo demo, simulado) |
| `POST /api/demo/reiniciar` | Reinicia solo la demo |

## Archivos

| Archivo | Qué es |
|---|---|
| `server.py` | Servidor HTTP, validación de STL, pedidos, versiones y aprobaciones (biblioteca estándar) |
| `instalar.py` | Arranque automático y acceso privado por Tailscale |
| `windows/puente.ps1` | Puente con el PC: envía lo que guardas y trae lo aprobado |
| `laminado.py` | Cola de laminado: qué vale, qué se cancela y qué datos se aceptan del PC |
| `avisos.py` | Avisos en el iPhone con ntfy |
| `telegram_bot.py` | Mando por Telegram |
| `vistas.py` | Dibuja las vistas en PNG sin gráfica ni dependencias |
| `arrancar.sh` | Copia de seguridad, pruebas y (re)arranque |
| `lector3mf.py` | Lector de 3MF: ZIP con límites, unidades, transformaciones, componentes, placas de Bambu Studio |
| `static/viewer.js` | Visor STL en WebGL hecho a mano, con encuadre común para comparar a la misma escala |
| `static/app.js`, `index.html`, `style.css` | Interfaz |
| `generate_samples.py` | Genera los STL de la demo y los 3MF de ejemplo con estructura de Bambu Studio (`samples/`) |
| `tests/test_flujo.py` | Pruebas de la demo |
| `tests/test_herramientas.py` | Pruebas de retirar, anotar, frente, archivar, descargar, copias y pedidos con el formato anterior |
| `tests/test_laminado.py` | Pruebas del laminado, con el PC simulado |
| `tests/test_avisos.py` | Pruebas de los avisos con un ntfy simulado |
| `tests/test_telegram.py` | Pruebas del bot con un Telegram simulado, y de las imágenes |
| `tests/test_acceso.py` | Pruebas de quién puede entrar y del instalador |
| `tests/test_3mf.py` | Pruebas de 3MF: proyecto de 2 placas, unidades, orientación/espejo, componentes, placa vacía, inválidos (ZIP bomba, XML con entidades, G-code, cifrado…), revisión y aprobación por placa |
| `tests/test_pedidos.py` | Pruebas de pedidos reales: dos STL, archivos inválidos, límite, nombres seguros, revisión que invalida la aprobación, separación demo/reales, migración |

## Limitaciones de esta versión

- Sin contraseña propia: entra quien use el Debian o tenga una cuenta de Tailscale permitida.
- No se pueden renombrar ni borrar pedidos desde la interfaz (sí archivar).
- El frente se elige entre cuatro lados; no se puede tumbar un modelo que venga acostado.
- Las placas se ven tal como se imprimen; no se muestra el modelo montado a partir de sus piezas.
- 3MF: en la vista del modelo no se muestran colores del AMS, ni pinturas, ni texturas.
- Los 3MF de ejemplo son sintéticos (imitan la estructura de Bambu Studio). El lector se ha probado además con
  3MF reales de Bambu Studio, entre ellos uno de 10 placas.
- Los STL de ejemplo de la demo sirven para ver y comparar; no están preparados para imprimir.
