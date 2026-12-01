/**
 * Modo sin IA: no interpreta nada, solo devuelve un resumen literal de la
 * telemetría que recibiría el modelo. Lo usan el servidor (sin claves) y el
 * navegador (cuando no hay ni Claude de la plataforma ni servidor).
 */
export function offlineSummary(context: string, question: string, hint: string): string {
  const lines = context.split('\n').filter((l) => l.trim());
  const head = lines.slice(0, 9).join('\n');
  // Los hitos, sin su etiqueta técnica (DEPTH_INCREASED…): solo la descripción
  const hits = lines
    .filter((l) => l.startsWith('- [año'))
    .slice(-6)
    .map((l) => l.replace(/^(- \[año [^\]]*\]) [A-Z_]+: /, '$1 '))
    .join('\n');
  const parts = [
    '**El Cronista está en modo sin IA.** No tiene ninguna IA a mano, así que no puede interpretar: solo te lee sus apuntes tal cual.',
    question && !question.startsWith('Narra') && !question.startsWith('Hito') ? `> Tu pregunta: «${question.slice(0, 200)}»` : '',
    '**Apuntes de hoy**\n' + head,
    hits ? '**Últimos hitos**\n' + hits : '',
    hint,
  ].filter(Boolean);
  return parts.join('\n\n');
}

export const SERVER_HINT =
  'Para activar al Cronista, copia `.env.example` a `.env`, añade una clave (Anthropic o Gemini) o arranca Ollama, y reinicia el servidor.';
export const BROWSER_HINT =
  'Abre POLIS-0 dentro de claude.ai para que el Cronista use tu cuenta de Claude, o arráncalo en local con `npm run dev` y una clave de API.';
