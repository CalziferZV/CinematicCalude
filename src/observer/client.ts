import type { ObserverRequest, ProviderStatus } from './types';

/**
 * Cliente del proxy del Cronista. Envía texto (telemetría resumida y la
 * conversación) y recibe texto en streaming (SSE). No hay ninguna ruta de
 * vuelta hacia la simulación.
 */
export async function fetchStatus(): Promise<ProviderStatus> {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as ProviderStatus;
  } catch {
    return { provider: 'sin conexión', model: '—', configured: false, note: 'No se pudo contactar con el servidor del Cronista (npm run dev arranca ambos).' };
  }
}

export async function streamChronicle(
  req: ObserverRequest,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/chronicle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) {
    let detail = '';
    try {
      detail = (await res.json()).error ?? '';
    } catch {
      /* sin cuerpo */
    }
    throw new Error(`El servidor respondió ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        const msg = JSON.parse(payload) as { type: string; text?: string; message?: string };
        if (msg.type === 'delta' && msg.text) onDelta(msg.text);
        else if (msg.type === 'error') throw new Error(msg.message ?? 'Error del proveedor');
      }
    }
  }
}
