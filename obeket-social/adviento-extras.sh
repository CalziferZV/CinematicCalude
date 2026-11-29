#!/usr/bin/env bash
# Genera, para cada reel del calendario ya renderizado:
#   out/adviento/adviento-dia-NN-historia.png       → historia de las 9:00  ("HOY · VENTANA N · ábrela en obeket.com")
#   out/adviento/adviento-dia-NN-ultimas-horas.png  → historia de las 21:00 ("ÚLTIMAS HORAS · se cierra a medianoche")
#   out/portadas/portada-adviento-dia-NN.png        → portada del reel (el premio del día)
# Uso: bash adviento-extras.sh            (todos los que existan)   ·   bash adviento-extras.sh 5   (solo el día 5)
cd "$(dirname "$0")"
FB=/usr/share/fonts/opentype/inter/Inter-Bold.otf
FS=/usr/share/fonts/opentype/inter/Inter-SemiBold.otf
WEB=obeket.com
mkdir -p out/adviento out/portadas
banner() { # $1 vídeo · $2 salida · $3 línea dorada · $4 línea blanca
  local vf="drawbox=x=90:y=1530:w=900:h=230:color=black@0.5:t=fill"
  vf="$vf,drawtext=fontfile=$FB:text='$3':fontcolor=0xF2C14E:fontsize=70:x=(w-text_w)/2:y=1558"
  vf="$vf,drawtext=fontfile=$FS:text='$4':fontcolor=white:fontsize=50:x=(w-text_w)/2:y=1660"
  ffmpeg -y -loglevel error -ss 0.6 -i "$1" -frames:v 1 -vf "$vf" "$2"
}
for n in ${1:-$(seq 1 24)}; do
  nn=$(printf "%02d" "$n")
  for v in out/adviento-dia-$nn.mp4 out/adviento-dia-$nn-*.mp4; do
    [ -f "$v" ] || continue
    base=$(basename "$v" .mp4)
    banner "$v" "out/adviento/$base-historia.png" "HOY · VENTANA $n" "ábrela en $WEB"
    banner "$v" "out/adviento/$base-ultimas-horas.png" "ÚLTIMAS HORAS" "la ventana $n se cierra a medianoche"
    ffmpeg -y -loglevel error -ss 6.4 -i "$v" -frames:v 1 "out/portadas/portada-$base.png"
  done
done
[ -f out/reel-adviento-teaser.mp4 ] && ffmpeg -y -loglevel error -ss 7.6 -i out/reel-adviento-teaser.mp4 -frames:v 1 out/portadas/portada-reel-adviento-teaser.png
echo "listo"
