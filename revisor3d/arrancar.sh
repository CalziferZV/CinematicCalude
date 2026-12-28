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

# Cierra un Revisor anterior que siga en marcha desde esta misma carpeta y en el mismo puerto: si no,
# el puerto está ocupado y ese servidor antiguo seguiría atendiendo la página.
puerto=8080
previo=""
for opcion in "$@"; do
  [ "$previo" = "--port" ] && puerto="$opcion"
  case "$opcion" in --port=*) puerto="${opcion#--port=}" ;; esac
  previo="$opcion"
done
aqui="$(pwd -P)"
es_revisor() {
  [ "$(readlink "/proc/$1/cwd" 2>/dev/null)" = "$aqui" ] || return 1
  orden="$(tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null)" || return 1
  case "$orden" in *python*server.py*) ;; *) return 1 ;; esac
  case "$orden" in
    *"--port $puerto "*|*"--port=$puerto "*) return 0 ;;
    *--port*) return 1 ;;
    *) [ "$puerto" = 8080 ] ;;
  esac
}
for ruta in /proc/[0-9]*; do
  pid="${ruta#/proc/}"
  es_revisor "$pid" || continue
  echo "Cerrando el Revisor 3D anterior (proceso $pid)"
  kill -INT "$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6; do es_revisor "$pid" || break; sleep 0.5; done
  if es_revisor "$pid"; then kill -TERM "$pid" 2>/dev/null || true; sleep 1; fi
done

exec python3 server.py "$@"
