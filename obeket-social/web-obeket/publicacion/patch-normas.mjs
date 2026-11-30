// Normas del calendario de adviento: premios con pedido mínimo de 15 € (uno por cada 15 € de compra).
// Se ejecuta al publicar en Vercel (buildCommand en vercel.json): copia la web a public/ y aplica los
// cambios de texto en index.html y assets/js/main.js. Si algún texto no está exactamente una vez, falla
// el build y la web publicada no cambia.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = 'public';
const SKIP = new Set(['patch-normas.mjs', 'vercel.json', 'package.json', 'package-lock.json', 'node_modules', OUT]);
const CAMBIOS = {
 "index.html": [
  [
   "<p class=\"adv-stars__note\">Se guardan en este móvil u ordenador, sin registrarte.</p>",
   "<p class=\"adv-stars__note\">Se guardan en este móvil u ordenador, sin registrarte. Los premios de estrellas no se suman: canjeas uno, con tu pedido desde 15 €.</p>"
  ],
  [
   "<li>Los premios se reclaman el mismo día por WhatsApp con tu código y se usan con un pedido hasta el 6 de enero. Uno por persona.</li>",
   "<li>Los premios se reclaman el mismo día por WhatsApp con tu código y se canjean con un pedido desde 15 €: un premio por cada 15 € de compra, hasta el 6 de enero. Uno por persona.</li>\n                <li>Los regalos van dentro de tu pedido y no se envían por separado. El envío se cobra como siempre.</li>\n                <li>Los premios de estrellas no se suman: eliges uno del nivel que alcances (5, 10 o 15). Con 20 o más entras en el gran sorteo.</li>"
  ],
  [
   "<li>Los diseños exclusivos solo se pueden pedir el día de su ventana.</li>",
   "<li>Los diseños exclusivos solo se pueden pedir el día de su ventana.</li>\n                <li>En el rasca y gana, el descuento se aplica a los productos, no al envío.</li>"
  ],
  [
   "src=\"assets/js/main.js?v=13\"",
   "src=\"assets/js/main.js?v=14\""
  ]
 ],
 "assets/js/main.js": [
  [
   "    const IG = 'https://www.instagram.com/obeket.co/';\n",
   "    const IG = 'https://www.instagram.com/obeket.co/';\n    const PEDIDO_MIN = '15 €'; // los premios se canjean con un pedido desde este importe (uno por cada PEDIDO_MIN de compra)\n"
  ],
  [
   "          if (info.t === 'premio') add('<p class=\"adv-dlg__note\">Se reclama hoy y se usa con un pedido hasta el 6 de enero. Uno por persona.</p>');",
   "          if (info.t === 'premio') add(`<p class=\"adv-dlg__note\">Se reclama hoy y se canjea con un pedido desde ${PEDIDO_MIN} (un premio por cada ${PEDIDO_MIN} de compra) hasta el 6 de enero. Uno por persona.</p>`);"
  ],
  [
   "        add('<p class=\"adv-dlg__note\">Se reclama hoy y se usa con un pedido hasta el 6 de enero. Uno por persona.</p>');",
   "        add(`<p class=\"adv-dlg__note\">Se reclama hoy y se usa en un pedido desde ${PEDIDO_MIN} hasta el 6 de enero. Se descuenta de los productos, no del envío. Uno por persona.</p>`);"
  ],
  [
   "          if (info.t === 'dorada') add('<p class=\"adv-dlg__note\">Solo para los 3 primeros que lo pidan. Si llegas tarde, mañana hay otra ventana.</p>');",
   "          if (info.t === 'dorada') add(`<p class=\"adv-dlg__note\">Solo para los 3 primeros que lo pidan, con su pedido desde ${PEDIDO_MIN}. Si llegas tarde, mañana hay otra ventana.</p>`);"
  ],
  [
   "`Premio desbloqueado: ${g.title.toLowerCase()} con tu pedido.`",
   "`Premio desbloqueado: ${g.title.toLowerCase()} con tu pedido desde ${PEDIDO_MIN}. Los premios de estrellas no se suman: ${g.n < 15 ? 'puedes canjear este o esperar al siguiente' : 'canjeas uno'}.`"
  ]
 ]
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT);
for (const e of fs.readdirSync('.')) if (!SKIP.has(e) && !e.startsWith('.')) fs.cpSync(e, path.join(OUT, e), { recursive: true });
const hashes = [];
for (const [file, pairs] of Object.entries(CAMBIOS)) {
  const p = path.join(OUT, file);
  let s = fs.readFileSync(p, 'utf8');
  for (const [a, b] of pairs) {
    const n = s.split(a).length - 1;
    if (n !== 1) throw new Error(`${file}: el texto «${a.slice(0, 60)}» aparece ${n} veces`);
    s = s.replace(a, () => b);
  }
  fs.writeFileSync(p, s);
  hashes.push(`${file} ${crypto.createHash('sha1').update(s).digest('hex')}`);
}
if (process.env.VERCEL_ENV !== 'production') fs.writeFileSync(path.join(OUT, 'normas-check.txt'), hashes.join('\n') + '\n');
console.log('Normas aplicadas:\n' + hashes.join('\n'));
