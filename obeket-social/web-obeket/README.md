# obeket.com · normas del calendario de adviento (30 de noviembre)

Publicado en obeket.com el 30 de noviembre para no perder dinero con los premios:

- Los premios se canjean con un pedido desde **15 €** (uno por cada 15 € de compra), hasta el 6 de enero.
- Los regalos van dentro del pedido y no se envían por separado; el envío se cobra como siempre.
- Los premios de estrellas no se suman: se elige uno del nivel alcanzado (5, 10 o 15).
- El descuento del rasca y gana se aplica a los productos, no al envío. (El 20 % ya salía solo al 5 % de la gente.)

Cambia el texto de las normas, la nota de las estrellas y los avisos que salen al reclamar un premio, una
puerta dorada o el rasca y gana. Nada más: el resto de la web es igual.

## Antes de volver a publicar desde tu ordenador

`src/index.html` y `src/assets/js/main.js` son los dos archivos de la web ya cambiados. Cópialos encima de
los tuyos, en la carpeta `src` del proyecto de la web, antes de publicar. Si publicas sin hacerlo, la web
volvería a las normas antiguas.

## Cómo se publicó desde aquí

Sin acceso a tu ordenador, se publicó con Vercel reutilizando tus archivos ya subidos y añadiendo
`publicacion/patch-normas.mjs`, `publicacion/package.json` y `publicacion/vercel.json` (en `src/` en la
publicación). Al publicar, Vercel ejecuta el script, que aplica estos cambios de texto y deja la web lista.
En tu ordenador no hacen falta: con los dos archivos de arriba basta.

## Prueba del calendario (30 de noviembre)

`prueba/calendario-24-dias.cjs` abre la web en local (servida en `http://127.0.0.1:8765`) y juega los 24 días
con `?fecha=2026-12-DD`. Comprueba en cada ventana el título, las estrellas, el botón de WhatsApp con su código
y su mensaje, los diseños exclusivos en «Crea tu llavero», los juegos, las metas de 5, 10, 15 y 20 estrellas,
las ventanas perdidas, el comodín, el sorteo con y sin estrellas, y el estado antes y después del calendario.
Resultado: todo correcto (`hoja-24-ventanas.png`, `hoja-disenos-y-casos.png`).

Encontró un fallo anterior en el día 16: al abrir «Imprime tu nombre» desde la ventana, el llavero impreso
salía con «OBEKET» en vez del nombre (el dibujo no se actualiza con «Crea tu llavero» oculto). Arreglo: el botón
abre la impresora pasando por `#imprime` (`prueba/impresora-dia-16.cjs` lo comprueba).
