// ─── Textos editables de toda la campaña ───────────────────────────────────────────────
// Cambia aquí lo que sea y vuelve a renderizar: `node render.mjs` (todo) o `node render.mjs reel-navidad`.
export const CONFIG = {
  marca: 'OBEKET',
  usuario: '@obeket.co',                       // tu usuario de Instagram
  web: 'obeket.com',
  lema: 'Lo imaginas. Lo imprimimos.',
  fechaLimite: '14 de diciembre',              // último día para pedir y recibir antes de Navidad
  fechaReyes: '30 de diciembre',               // último día para pedir y recibir antes de Reyes
  contacto: 'Pide el tuyo por mensaje directo',
  nombres: ['MARTA', 'PABLO', 'LEO'],          // nombres de ejemplo en los adornos (sin tildes: la fuente 3D no las tiene)

  // Calendario de adviento (se abre en la web, una ventana al día). Cada día:
  //   [pieza 3D que se ve, título del premio, detalle, estrellas que da (1 o 2), puerta dorada]
  // Para regenerar: node render.mjs adviento (todos) · node render.mjs adviento:5 (solo el día 5)
  adviento: {
    titulo: 'Calendario de Adviento',
    inicio: '1 de diciembre',
    dias: [
      ['rasca', 'Rasca y gana', 'Descuento sorpresa del 5 al 20 % en tu pedido', 1, false],
      ['llavero-reno', 'Llavero Reno con tu nombre', 'Diseño exclusivo: solo se puede pedir hoy', 1, false],
      ['dorada-bola-llavero', 'Bola con nombre + llavero a juego', 'Para los 3 primeros que nos escriban', 1, true],
      ['multicolor', 'Multicolor gratis', 'Hasta 4 colores al precio de uno', 1, false],
      ['votacion', 'Vota el diseño del día 9', 'Estrella, campana o calcetín: vota en nuestras historias', 2, false],
      ['llavero-copo', 'Llavero Copo de nieve', 'Diseño exclusivo: solo se puede pedir hoy', 1, false],
      ['etiqueta', 'Etiqueta de regalo con nombre', 'Impresa en 3D con el nombre de quien recibe el regalo', 1, false],
      ['pack4', 'Pack familia: 4 × 3', '4 bolas de Navidad con nombre al precio de 3', 1, false],
      ['ganador-estrella', 'El diseño que elegisteis', 'Diseño exclusivo: el ganador de la votación del día 5', 1, false],
      ['capas', '¿Cuántas capas?', 'Adivina cuántas capas tiene este llavero', 2, false],
      ['pase', 'Pase prioritario', 'Tu pedido se imprime antes que los demás', 1, false],
      ['dorada-pack4', 'Pack de 4 bolas con nombres', 'Con los nombres de tu familia, para los 3 primeros', 1, true],
      ['comodin', 'Comodín', 'Gana la estrella de hoy y recupera la de un día perdido', 2, false],
      ['llavero-gorro', 'Llavero Gorro de Papá Noel', 'Diseño exclusivo: solo se puede pedir hoy', 1, false],
      ['xl', 'Tamaño XL', 'Al precio del tamaño normal', 1, false],
      ['comparte', 'Comparte tu llavero', 'Súbelo a tu historia y menciona a @obeket.co', 2, false],
      ['llavero-muneco', 'Llavero Muñeco de nieve', 'Diseño exclusivo: solo se puede pedir hoy', 1, false],
      ['dorada-xl-bola', 'Llavero XL multicolor + bola', 'Con tu nombre, para los 3 primeros', 1, true],
      ['2x1', '2 × 1 en llaveros con nombre', 'Uno para ti y otro para regalar', 1, false],
      ['trivial', 'Trivial de Obeket', '3 preguntas sobre cómo imprimimos', 2, false],
      ['envoltorio', 'Envoltorio de regalo gratis', 'Tu pedido, listo para regalar', 1, false],
      ['gordo', 'El Gordo de Obeket', 'Sorteo de un pack de Navidad: 4 bolas con nombre y 2 llaveros', 1, false],
      ['llavero-arbol', 'Llavero Árbol de Navidad', 'Diseño exclusivo para Reyes: solo se puede pedir hoy', 1, false],
      ['gran-sorteo', 'Gran sorteo de Navidad', 'Una figura personalizada entre quienes tengan 20 ⭐ o más', 1, false],
    ],
    // el día 9 depende de la votación del día 5: se generan las tres versiones
    dia9: { 'ganador-estrella': 'Estrella', 'ganador-campana': 'Campana', 'ganador-calcetin': 'Calcetín' },
    // Los premios solo se canjean con compra: uno por cada pedidoMinimo de pedido (no se pierde dinero con los regalos)
    pedidoMinimo: '15 €',
    estrellas: [[5, 'Texto por detrás gratis en tu pedido'], [10, 'Llavero personalizado gratis con tu pedido'], [15, 'Bola de Navidad con nombre gratis con tu pedido'], [20, 'Entras en el gran sorteo del día 24']],
  },
};
