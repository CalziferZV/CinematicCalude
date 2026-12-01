import type { ChatMessage } from '../../src/observer/types';
import type { LLMProvider } from './types';

/**
 * Modo sin IA: no interpreta nada, solo devuelve un resumen literal de la
 * telemetría que recibiría el modelo. Permite usar la app sin claves.
 */
export function offlineProvider(): LLMProvider {
  return {
    name: 'offline',
    model: 'sin IA',
    configured: true,
    note: 'Sin proveedor configurado: el Cronista solo resume datos. Añade ANTHROPIC_API_KEY, GEMINI_API_KEY u Ollama en .env.',
    async *stream(system: string, messages: ChatMessage[]) {
      const marker = '# TELEMETRÍA (solo lectura)';
      const idx = system.indexOf(marker);
      const context = idx >= 0 ? system.slice(idx + marker.length).trim() : '';
      const lines = context.split('\n').filter((l) => l.trim());
      const head = lines.slice(0, 9).join('\n');
      const hits = lines.filter((l) => l.startsWith('- [año')).slice(-6).join('\n');
      const question = messages[messages.length - 1]?.content ?? '';
      const parts = [
        '**Cronista en modo sin IA.** No hay ningún modelo de lenguaje configurado, así que no puedo interpretar; solo te muestro los datos que leería.',
        question && !question.startsWith('Narra') ? `> Tu pregunta: «${question.slice(0, 200)}»` : '',
        '**Datos actuales**\n' + head,
        hits ? '**Últimos hitos**\n' + hits : '',
        'Para activar al Cronista, copia `.env.example` a `.env`, añade una clave (Anthropic o Gemini) o arranca Ollama, y reinicia el servidor.',
      ].filter(Boolean);
      const text = parts.join('\n\n');
      for (let i = 0; i < text.length; i += 120) yield text.slice(i, i + 120);
    },
  };
}
