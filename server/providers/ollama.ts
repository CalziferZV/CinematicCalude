import type { ChatMessage } from '../../src/observer/types';
import { errorText, readNDJSON, type LLMProvider } from './types';

/** Ollama local (/api/chat en streaming NDJSON). */
export function ollamaProvider(baseUrl: string, model: string): LLMProvider {
  const url = baseUrl.replace(/\/+$/, '');
  return {
    name: 'ollama',
    model,
    configured: true,
    note: `Servidor local en ${url}`,
    async *stream(system: string, messages: ChatMessage[], signal: AbortSignal) {
      const res = await fetch(`${url}/api/chat`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: true,
          messages: [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.content }))],
        }),
      });
      if (!res.ok || !res.body) throw new Error(`Ollama ${res.status}: ${await errorText(res)}`);
      for await (const obj of readNDJSON(res.body)) {
        const msg = obj as { message?: { content?: string }; done?: boolean; error?: string };
        if (msg.error) throw new Error(`Ollama: ${msg.error}`);
        if (msg.message?.content) yield msg.message.content;
        if (msg.done) break;
      }
    },
  };
}
