import type { ChatMessage, ObserverRequest, ProviderStatus } from './types';
import { MODE_INSTRUCTIONS, SYSTEM_PROMPT } from './prompts/system';
import { BROWSER_HINT, offlineSummary } from './offline';

/**
 * Cliente del Cronista. Tres vías, en este orden:
 *  1. «platform»: la página está abierta en claude.ai y la plataforma ofrece
 *     preguntar a Claude con la cuenta de quien la ve (capacidad `sample`).
 *  2. «server»: el proxy local (npm run dev / npm start) con una clave de API.
 *  3. «local»: modo sin IA en el propio navegador (solo resume datos).
 * En ninguna vía el modelo recibe herramientas: solo texto de entrada y de
 * salida. No hay ninguna ruta de vuelta hacia la simulación.
 */

interface SampleUpdate {
  text: string;
  delta: string;
}
interface SampleOptions {
  onText?: (u: SampleUpdate) => void;
  signal?: AbortSignal;
  cache?: boolean;
  modelTier?: 'quick' | 'default' | 'complex';
}
type SampleFn = (input: string | ChatMessage[], options?: SampleOptions) => Promise<{ text: string; truncated: boolean }>;
interface SampleError {
  code?: string;
  message?: string;
  text?: string;
}

let samplePromise: Promise<SampleFn | null> | null = null;
let platformDenied = false;
let serverReachable: boolean | null = null;

/** La función `sample` de la plataforma, o null si esta vista no la ofrece. */
function platformSample(): Promise<SampleFn | null> {
  if (!samplePromise) {
    const c = (globalThis as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
    samplePromise =
      c && typeof c.use === 'function'
        ? c
            .use('sample')
            .then((fn) => (typeof fn === 'function' ? (fn as SampleFn) : null))
            .catch(() => null)
        : Promise.resolve(null);
  }
  return samplePromise;
}

async function serverStatus(): Promise<ProviderStatus | null> {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error(String(res.status));
    const s = (await res.json()) as Omit<ProviderStatus, 'transport'>;
    serverReachable = true;
    return { ...s, transport: 'server' };
  } catch {
    serverReachable = false;
    return null;
  }
}

const LOCAL_STATUS: ProviderStatus = {
  provider: 'sin IA',
  model: 'resumen de datos',
  configured: false,
  transport: 'local',
  note: BROWSER_HINT,
};

export async function fetchStatus(): Promise<ProviderStatus> {
  const sample = await platformSample();
  if (sample && !platformDenied) {
    return {
      provider: 'Claude',
      model: 'tu cuenta de claude.ai',
      configured: true,
      transport: 'platform',
      note: 'La primera pregunta te pedirá permiso para que esta página use tu cuenta de Claude.',
    };
  }
  return (await serverStatus()) ?? LOCAL_STATUS;
}

/** Normaliza la conversación: empieza y acaba con un turno del usuario. */
function normalize(messages: ChatMessage[], fallback: string): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (!m.content.trim()) continue;
    if (out.length === 0 && m.role !== 'user') continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + m.content;
    else out.push({ ...m });
  }
  if (out.length === 0 || out[out.length - 1].role !== 'user') out.push({ role: 'user', content: fallback });
  return out;
}

const FALLBACK: Record<ObserverRequest['mode'], string> = {
  chat: 'Resume qué está pasando en la simulación.',
  narrate: 'Narra el último hito relevante.',
  compare: 'Compara los universos del informe.',
};

const PLATFORM_ERRORS: Record<string, string> = {
  not_granted: 'No se ha dado permiso para que esta página use Claude. El Cronista queda en modo sin IA en esta vista.',
  sampling_disabled: 'Claude no está disponible para esta cuenta u organización.',
  rate_limited: 'Demasiadas preguntas seguidas o límite de uso alcanzado. Prueba de nuevo dentro de un rato.',
  session_expired: 'La sesión de claude.ai ha caducado: vuelve a iniciar sesión.',
  prompt_too_large: 'La telemetría enviada es demasiado larga. Prueba con una pregunta más concreta.',
  refused: 'Claude ha declinado responder a esta petición.',
  empty_completion: 'Claude no ha devuelto texto. Prueba a reformular la pregunta.',
  upstream_error: 'Fallo transitorio del servicio. Puedes volver a intentarlo.',
};

async function streamLocal(req: ObserverRequest, onDelta: (t: string) => void): Promise<void> {
  const question = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const text = offlineSummary(req.context, question, BROWSER_HINT);
  for (let i = 0; i < text.length; i += 160) onDelta(text.slice(i, i + 160));
}

async function streamServer(req: ObserverRequest, onDelta: (text: string) => void, signal?: AbortSignal): Promise<void> {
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

async function streamPlatform(sample: SampleFn, req: ObserverRequest, onDelta: (text: string) => void, signal?: AbortSignal): Promise<void> {
  // No hay system prompt en la plataforma: las instrucciones permanentes y la
  // telemetría van en un primer turno del usuario que siempre se conserva.
  const instructions = `${SYSTEM_PROMPT}\n\n## Modo\n${MODE_INSTRUCTIONS[req.mode]}\n\n# TELEMETRÍA (solo lectura)\n${req.context}`;
  const turns = normalize(req.messages, FALLBACK[req.mode]);
  try {
    await sample([{ role: 'user', content: instructions }, ...turns], {
      cache: false,
      signal,
      modelTier: 'default',
      onText: ({ delta }) => onDelta(delta),
    });
  } catch (raw) {
    const e = raw as SampleError;
    if (e.code === 'cancelled') return;
    if (e.code === 'not_granted' || e.code === 'sampling_disabled' || e.code === 'not_declared' || e.code === 'capability_disabled' || e.code === 'capability_removed') {
      platformDenied = true;
    }
    throw new Error(PLATFORM_ERRORS[e.code ?? ''] ?? PLATFORM_ERRORS.upstream_error);
  }
}

export async function streamChronicle(req: ObserverRequest, onDelta: (text: string) => void, signal?: AbortSignal): Promise<void> {
  const sample = await platformSample();
  if (sample && !platformDenied) return streamPlatform(sample, req, onDelta, signal);
  if (serverReachable !== false) {
    try {
      return await streamServer(req, onDelta, signal);
    } catch (e) {
      if (serverReachable === true) throw e; // el servidor existe y ha fallado: se informa
      serverReachable = false;
    }
  }
  return streamLocal(req, onDelta);
}
