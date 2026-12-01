import type { ChatMessage } from '../../src/observer/types';
import { errorText, readSSE, type LLMProvider } from './types';

/** Google Gemini (generateContent en streaming SSE). */
export function geminiProvider(apiKey: string | undefined, model: string): LLMProvider {
  return {
    name: 'gemini',
    model,
    configured: Boolean(apiKey),
    note: apiKey ? undefined : 'Falta GEMINI_API_KEY en .env',
    async *stream(system: string, messages: ChatMessage[], signal: AbortSignal) {
      if (!apiKey) throw new Error('Falta GEMINI_API_KEY');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { maxOutputTokens: 1600, temperature: 0.7 },
        }),
      });
      if (!res.ok || !res.body) throw new Error(`Gemini ${res.status}: ${await errorText(res)}`);
      for await (const ev of readSSE(res.body)) {
        const msg = JSON.parse(ev.data) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };
        if (msg.error) throw new Error(`Gemini: ${msg.error.message ?? 'error'}`);
        const parts = msg.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) if (p.text) yield p.text;
      }
    },
  };
}
