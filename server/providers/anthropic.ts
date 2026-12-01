import type { ChatMessage } from '../../src/observer/types';
import { errorText, readSSE, type LLMProvider } from './types';

/** Anthropic Messages API con streaming. */
export function anthropicProvider(apiKey: string | undefined, model: string): LLMProvider {
  return {
    name: 'anthropic',
    model,
    configured: Boolean(apiKey),
    note: apiKey ? undefined : 'Falta ANTHROPIC_API_KEY en .env',
    async *stream(system: string, messages: ChatMessage[], signal: AbortSignal) {
      if (!apiKey) throw new Error('Falta ANTHROPIC_API_KEY');
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1600,
          system,
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          stream: true,
        }),
      });
      if (!res.ok || !res.body) throw new Error(`Anthropic ${res.status}: ${await errorText(res)}`);
      for await (const ev of readSSE(res.body)) {
        if (ev.data === '[DONE]') break;
        const msg = JSON.parse(ev.data) as {
          type: string;
          delta?: { type: string; text?: string };
          error?: { message?: string };
        };
        if (msg.type === 'content_block_delta' && msg.delta?.type === 'text_delta' && msg.delta.text) yield msg.delta.text;
        else if (msg.type === 'error') throw new Error(`Anthropic: ${msg.error?.message ?? 'error'}`);
        else if (msg.type === 'message_stop') break;
      }
    },
  };
}
