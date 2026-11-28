// ─── Textos editables de toda la campaña ───────────────────────────────────────────────
// Cambia aquí lo que sea y vuelve a renderizar: `node render.mjs` (todo) o `node render.mjs reel-navidad`.
export const CONFIG = {
  marca: 'OBEKET',
  usuario: '@obeket',                          // ← tu usuario de Instagram
  lema: 'Lo imaginas. Lo imprimimos.',
  fechaLimite: '14 de diciembre',               // ← último día para pedir y recibir antes de Navidad
  fechaReyes: '30 de diciembre',               // ← último día para pedir y recibir antes de Reyes
  contacto: 'Pide el tuyo por mensaje directo',
  nombres: ['MARTA', 'PABLO', 'LEO'],
  // Calendario de adviento: lo que sale cada día (pieza + nombre que se ve en el vídeo). Cámbialo y vuelve
  // a generar con: node render.mjs adviento (todos los días) o node render.mjs adviento:5 (solo el día 5)
  adviento: {
    titulo: 'Calendario de Adviento',
    inicio: '1 de diciembre',
    cta: 'Pídelo por DM',
    dias: [
      ['bola', 'Bola de Navidad'], ['copo', 'Copo de nieve'], ['estrella', 'Estrella para el árbol'], ['nombre', 'Adorno con su nombre'],
      ['campana', 'Campana dorada'], ['baston', 'Bastón de caramelo'], ['arbol', 'Árbol en espiral'], ['corazon', 'Corazón navideño'],
      ['jengibre', 'Galleta de jengibre'], ['calcetin', 'Calcetín navideño'], ['muneco', 'Muñeco de nieve'], ['regalo', 'Caja regalo'],
      ['vela', 'Portavelas'], ['llavero', 'Llavero con nombre'], ['casita', 'Casita de Navidad'], ['bola-oro', 'Bola dorada'],
      ['jarron', 'Jarrón espiral'], ['estrella-roja', 'Estrella roja'], ['arbol-blanco', 'Árbol nevado'], ['corona', 'Corona de Rey'],
      ['bola-verde', 'Bola verde'], ['copo-azul', 'Copo de hielo'], ['familia', 'Adornos para toda la familia'], ['estrella-final', 'La estrella de Nochebuena'],
    ],
  },          // nombres de ejemplo en los adornos (sin tildes: la fuente 3D no las tiene)
};
