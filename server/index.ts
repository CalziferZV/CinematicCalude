/**
 * Servidor proxy del Cronista.
 *
 * - POST /api/chronicle: recibe texto (telemetría resumida + conversación) y
 *   devuelve texto del modelo en streaming (SSE). El modelo no recibe
 *   herramientas: no puede hacer nada salvo escribir.
 * - GET /api/status: proveedor activo.
 * - En producción sirve también la app compilada (dist/).
 *
 * Este servidor no tiene ninguna ruta hacia la simulación, que vive entera
 * en el navegador del usuario. Las claves de API nunca salen de aquí.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { loadEnv } from './env';
import { RateLimiter, normalizeConversation, validateRequest } from './guard';
import { anthropicProvider } from './providers/anthropic';
import { geminiProvider } from './providers/gemini';
import { ollamaProvider } from './providers/ollama';
import { offlineProvider } from './providers/offline';
import type { LLMProvider } from './providers/types';
import { MODE_INSTRUCTIONS, SYSTEM_PROMPT } from '../src/observer/prompts/system';

loadEnv();

function selectProvider(): LLMProvider {
  const choice = (process.env.OBSERVER_PROVIDER ?? '').trim().toLowerCase();
  const anthropicModel = process.env.ANTHROPIC_MODEL || 'claude-opus-5-5';
  const geminiModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
  const ollamaModel = process.env.OLLAMA_MODEL || 'llama3.1';
  switch (choice) {
    case 'anthropic':
      return anthropicProvider(process.env.ANTHROPIC_API_KEY, anthropicModel);
    case 'gemini':
      return geminiProvider(process.env.GEMINI_API_KEY, geminiModel);
    case 'ollama':
      return ollamaProvider(ollamaUrl, ollamaModel);
    case 'offline':
      return offlineProvider();
    default:
      if (process.env.ANTHROPIC_API_KEY) return anthropicProvider(process.env.ANTHROPIC_API_KEY, anthropicModel);
      if (process.env.GEMINI_API_KEY) return geminiProvider(process.env.GEMINI_API_KEY, geminiModel);
      return offlineProvider();
  }
}

const provider = selectProvider();
const limiter = new RateLimiter(Number(process.env.RATE_LIMIT ?? 40), 5 * 60_000);
const distDir = resolve(process.cwd(), 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJSON(res: ServerResponse, status: number, obj: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function readBody(req: IncomingMessage, limit = 256_000): Promise<string> {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('cuerpo demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleChronicle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const ip = req.socket.remoteAddress ?? 'local';
  if (!limiter.allow(ip)) return sendJSON(res, 429, { error: 'Demasiadas peticiones; espera un poco.' });
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readBody(req));
  } catch (e) {
    return sendJSON(res, 400, { error: (e as Error).message || 'JSON inválido' });
  }
  const v = validateRequest(parsed);
  if (!v.ok) return sendJSON(res, 400, { error: v.error });
  const { mode, context, messages } = v.value;
  const system = `${SYSTEM_PROMPT}\n\n## Modo\n${MODE_INSTRUCTIONS[mode]}\n\n# TELEMETRÍA (solo lectura)\n${context}`;
  const fallback =
    mode === 'narrate'
      ? 'Narra el último hito relevante.'
      : mode === 'compare'
        ? 'Compara los universos del informe.'
        : 'Resume qué está pasando en la simulación.';
  const conversation = normalizeConversation(messages, fallback);

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const write = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  try {
    for await (const text of provider.stream(system, conversation, controller.signal)) {
      if (controller.signal.aborted) break;
      write({ type: 'delta', text });
    }
    write({ type: 'done' });
  } catch (e) {
    if (!controller.signal.aborted) write({ type: 'error', message: (e as Error).message });
  }
  res.end();
}

function serveStatic(req: IncomingMessage, res: ServerResponse): void {
  if (!existsSync(distDir)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('POLIS-0: compila la app con `npm run build` o usa `npm run dev`.');
    return;
  }
  const url = new URL(req.url ?? '/', 'http://localhost');
  const safe = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(distDir, safe);
  if (!file.startsWith(distDir) || !existsSync(file) || statSync(file).isDirectory()) file = join(distDir, 'index.html');
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable' });
  res.end(readFileSync(file));
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  if (url.startsWith('/api/status') && req.method === 'GET') {
    return sendJSON(res, 200, { provider: provider.name, model: provider.model, configured: provider.configured, note: provider.note });
  }
  if (url.startsWith('/api/chronicle') && req.method === 'POST') {
    handleChronicle(req, res).catch((e) => {
      if (!res.headersSent) sendJSON(res, 500, { error: (e as Error).message });
      else res.end();
    });
    return;
  }
  if (url.startsWith('/api/')) return sendJSON(res, 404, { error: 'ruta desconocida' });
  serveStatic(req, res);
});

const port = Number(process.env.PORT ?? 8787);
server.listen(port, () => {
  console.log(`[cronista] escuchando en http://localhost:${port} · proveedor: ${provider.name} (${provider.model})${provider.configured ? '' : ' — NO configurado'}`);
});
