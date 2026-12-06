#!/bin/sh
# Render completo de un tutorial en 3 tramos paralelos y unión con su narración → soma-<video>.mp4
# Uso: ./render-todo.sh activar | registro | instalar | prestamo   (sin nombre, los cuatro, uno después del otro)
set -e
cd "$(dirname "$0")"
for V in ${1:-activar registro instalar prestamo}; do
  N=$(node -e "const t=require('./timeline-$V.json'); console.log(Math.ceil(t.total*t.fps))")
  P=$(( (N + 2) / 3 ))
  for k in 0 1 2; do VIDEO=$V START=$((k*P)) END=$(((k+1)*P)) PORT=$((9400+k)) SEG=seg$k.mp4 node render.mjs > seg$k.log 2>&1 & done; wait
  printf "file 'seg0.mp4'\nfile 'seg1.mp4'\nfile 'seg2.mp4'\n" > segs.txt
  ffmpeg -v error -y -f concat -safe 0 -i segs.txt -i narration-$V.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 160k \
    -af "loudnorm=I=-16:TP=-1.5" -shortest -movflags +faststart soma-$V.mp4
  echo "listo: soma-$V.mp4 ($N cuadros)"
done
