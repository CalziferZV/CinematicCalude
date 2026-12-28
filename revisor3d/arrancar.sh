#!/bin/sh
# Copia de seguridad, pruebas y arranque del Revisor 3D. Uso: sh arrancar.sh [opciones de server.py]
#
# Los modelos no cambian una vez guardados, así que la copia los enlaza en vez de duplicarlos y
# apenas ocupa. Se conservan las 5 copias más recientes de copias/.
set -eu
cd "$(dirname "$0")"

if [ -d data ]; then
  copia="copias/$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -p copias
  cp -al data "$copia"
  # Estos archivos sí se modifican: se guardan como copia independiente.
  find "$copia" -type f \( -name '*.jsonl' -o -name '*.json' \) -exec sh -c \
    'for f; do cp -p "$f" "$f.tmp" && mv -f "$f.tmp" "$f"; done' sh {} +
  ls -1d copias/*/ | sort -r | tail -n +6 | while IFS= read -r vieja; do rm -rf "$vieja"; done
  echo "Copia de seguridad en $copia"
fi

python3 -m unittest discover -s tests -b
exec python3 server.py "$@"
