import type { ChatMessage } from '../../src/observer/types';
import { SERVER_HINT, offlineSummary } from '../../src/observer/offline';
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
      const question = messages[messages.length - 1]?.content ?? '';
      const text = offlineSummary(context, question, SERVER_HINT);
      for (let i = 0; i < text.length; i += 120) yield text.slice(i, i + 120);
    },
  };
}
