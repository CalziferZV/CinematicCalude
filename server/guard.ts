import type { ChatMessage, ObserverRequest } from '../src/observer/types';

const MAX_CONTEXT = 60_000;
const MAX_MESSAGES = 40;
const MAX_MESSAGE = 8_000;

/** Valida el cuerpo de /api/chronicle. Devuelve el pedido saneado o un error. */
export function validateRequest(body: unknown): { ok: true; value: ObserverRequest } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'cuerpo inválido' };
  const b = body as Record<string, unknown>;
  const mode = b.mode;
  if (mode !== 'chat' && mode !== 'narrate' && mode !== 'compare') return { ok: false, error: 'modo inválido' };
  if (typeof b.context !== 'string') return { ok: false, error: 'falta el contexto' };
  if (!Array.isArray(b.messages)) return { ok: false, error: 'faltan los mensajes' };
  const messages: ChatMessage[] = [];
  for (const m of b.messages.slice(-MAX_MESSAGES)) {
    if (typeof m !== 'object' || m === null) continue;
    const role = (m as Record<string, unknown>).role;
    const content = (m as Record<string, unknown>).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') continue;
    if (!content.trim()) continue;
    messages.push({ role, content: content.slice(0, MAX_MESSAGE) });
  }
  return { ok: true, value: { mode, context: b.context.slice(0, MAX_CONTEXT), messages } };
}

/**
 * Normaliza la conversación para los proveedores: empieza por el usuario y
 * alterna roles (fusionando mensajes consecutivos del mismo rol).
 */
export function normalizeConversation(messages: ChatMessage[], fallbackUser: string): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (out.length === 0 && m.role !== 'user') continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + m.content;
    else out.push({ ...m });
  }
  if (out.length === 0 || out[out.length - 1].role !== 'user') out.push({ role: 'user', content: fallbackUser });
  return out;
}

/** Limitador de frecuencia sencillo por IP (ventana deslizante). */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string): boolean {
    const now = Date.now();
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.hits.set(key, arr);
    if (this.hits.size > 10_000) this.hits.clear();
    return true;
  }
}
