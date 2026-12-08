# Revisor 3D — prototipo local

Asistente privado para revisar figuras personalizadas antes de fabricarlas.
Primera versión: **pedido ficticio**, **dos modelos STL de ejemplo** y **cambios simulados**.

- Sin dependencias: solo Python 3 (incluido en Debian). Sin pip, sin npm, sin CDNs.
- No se conecta a WhatsApp, Meshy, Rodin, Bambu Studio ni a la impresora, ni llama a servicios de pago.
  La página tiene una Content-Security-Policy que impide al navegador cargar o enviar nada fuera del propio servidor.
- Por defecto escucha solo en `127.0.0.1` (la propia máquina).

## Qué hace

1. Muestra el pedido `DEMO-0001` (cliente inventado) con la versión **v1** del modelo: vistas de
   **frente, perfil y espalda** renderizadas en el navegador (WebGL) a partir del STL real.
   Arrastra para girar; doble clic vuelve a la vista fija.
2. Escribes un cambio (p. ej. «corrige la nariz de perfil») → se crea **v2**, marcada como
   **CAMBIO SIMULADO**: es un segundo STL de ejemplo pregenerado (nariz más corta y recta), tu texto
   no lo procesa ninguna IA. v2 aparece encima de v1 para compararlas.
3. **Aprobar** guarda exactamente la versión: id, archivo, **SHA-256 del STL**, fecha (UTC) y si era simulada.
   El servidor vuelve a calcular la huella del archivo en disco y rechaza la aprobación si no coincide
   con la que estás viendo, o si no es la versión vigente.
4. Si aparece una versión nueva, el pedido vuelve a **Pendiente** aunque la anterior estuviera aprobada;
   la aprobación antigua sigue en el registro pero ya no cuenta.

Datos guardados en `data/`:
- `data/state.json` — pedido, versiones y aprobación de cada versión.
- `data/aprobaciones.jsonl` — registro de aprobaciones, solo se añade (una línea JSON por aprobación).
- `data/versions/DEMO-0001_vN.stl` — copia del archivo exacto de cada versión.

## Arrancar en Debian (servidor sin escritorio)

```bash
sudo apt update && sudo apt install -y git python3
git clone https://github.com/CalziferZV/CinematicCalude.git
cd CinematicCalude/revisor3d
git checkout claude/nice-edison-gn767s     # hasta que se fusione la PR
python3 -m unittest discover -s tests      # opcional: pruebas del flujo
python3 server.py                          # http://127.0.0.1:8080
```

### Abrirlo desde el navegador de tu ordenador

**Opción recomendada: túnel SSH** (nada queda expuesto en la red). En tu ordenador:

```bash
ssh -N -L 8080:127.0.0.1:8080 usuario@IP_DEL_SERVIDOR
```

y abre <http://localhost:8080>.

**Opción red local** (sin contraseña: úsala solo en una red de confianza):

```bash
python3 server.py --host 0.0.0.0 --port 8080
# si usas ufw: sudo ufw allow from 192.168.1.0/24 to any port 8080 proto tcp
```

y abre `http://IP_DEL_SERVIDOR:8080`.

## Probar el flujo completo

1. Abre la página: estado **«Pendiente de aprobación: versión v1»**. Mira frente/perfil/espalda (la nariz de v1 es larga y caída de perfil).
2. Pulsa **Aprobar v1** y confirma → **«Aprobado: versión v1»**; el registro muestra el SHA-256.
3. Escribe `corrige la nariz de perfil` y pulsa **Pedir cambio (simulado)** → aparece **v2** con la etiqueta
   CAMBIO SIMULADO, y el estado pasa a **«Pendiente de aprobación: versión v2 (la última aprobada era v1…)»**.
4. Compara las vistas de perfil de v2 (arriba) y v1 (abajo).
5. Pulsa **Aprobar v2** → **«Aprobado: versión v2»**. Compruébalo en el servidor:

```bash
cat data/aprobaciones.jsonl
sha256sum data/versions/*.stl     # coinciden con las huellas aprobadas
```

**Reiniciar demo** (botón o `python3 server.py --reset`) vuelve a v1 sin aprobar; el registro anterior se archiva
como `data/aprobaciones-FECHA.jsonl`.

### Lo mismo desde la terminal (sin navegador)

```bash
python3 server.py --reset && python3 server.py &
curl -s localhost:8080/api/pedido | python3 -m json.tool
SHA1=$(curl -s localhost:8080/api/pedido | python3 -c 'import sys,json;print(json.load(sys.stdin)["versions"][0]["sha256"])')
curl -s -X POST localhost:8080/api/aprobar -H 'Content-Type: application/json' -d "{\"version\":\"v1\",\"sha256\":\"$SHA1\"}"
curl -s -X POST localhost:8080/api/cambio  -H 'Content-Type: application/json' -d '{"texto":"corrige la nariz de perfil"}'
curl -s localhost:8080/api/pedido | python3 -c 'import sys,json;print(json.load(sys.stdin)["resumen"])'   # pendiente, v2
kill %1
```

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
| `server.py` | Servidor HTTP + lógica de versiones y aprobaciones (biblioteca estándar) |
| `static/viewer.js` | Visor STL en WebGL hecho a mano (vistas frente/perfil/espalda) |
| `static/app.js`, `index.html`, `style.css` | Interfaz |
| `generate_samples.py` | Genera los dos STL de ejemplo (`samples/`) |
| `tests/test_flujo.py` | Pruebas: flujo completo, versión antigua, huella distinta, archivo alterado |

## Limitaciones de esta versión

- Un solo pedido y una sola revisión simulada (después, «Reiniciar demo»).
- Sin usuarios ni contraseña: acceso por túnel SSH o red de confianza.
- Los STL de ejemplo son primitivas solapadas para ver y comparar; no están preparados para imprimir.
