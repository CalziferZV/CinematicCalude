#!/usr/bin/env bash
# Genera, para cada reel del calendario ya renderizado:
#   out/adviento/adviento-dia-NN-historia.png  → historia de las 13:00 ("Hoy a las 20:30 se abre la casilla N")
#   out/portadas/portada-adviento-dia-NN.png   → portada del reel (la pieza del día con su nombre)
# Uso: bash adviento-extras.sh            (todos los que existan)   ·   bash adviento-extras.sh 5   (solo el día 5)
cd "$(dirname "$0")"
FB=/usr/share/fonts/opentype/inter/Inter-Bold.otf
FS=/usr/share/fonts/opentype/inter/Inter-SemiBold.otf
mkdir -p out/adviento out/portadas
for n in ${1:-$(seq 1 24)}; do
  nn=$(printf "%02d" "$n"); v="out/adviento-dia-$nn.mp4"
  [ -f "$v" ] || continue
  vf="drawbox=x=90:y=1530:w=900:h=230:color=black@0.5:t=fill"
  vf="$vf,drawtext=fontfile=$FB:text='HOY A LAS 20\:30':fontcolor=0xF2C14E:fontsize=74:x=(w-text_w)/2:y=1556"
  vf="$vf,drawtext=fontfile=$FS:text='se abre la casilla $n':fontcolor=white:fontsize=54:x=(w-text_w)/2:y=1658"
  ffmpeg -y -loglevel error -ss 0.6 -i "$v" -frames:v 1 -vf "$vf" "out/adviento/adviento-dia-$nn-historia.png"
  ffmpeg -y -loglevel error -ss 6.4 -i "$v" -frames:v 1 "out/portadas/portada-adviento-dia-$nn.png"
done
[ -f out/reel-adviento-teaser.mp4 ] && ffmpeg -y -loglevel error -ss 7.6 -i out/reel-adviento-teaser.mp4 -frames:v 1 out/portadas/portada-reel-adviento-teaser.png
echo "listo"
