import { useCallback, useEffect, useRef, useState } from 'react';
import { Chronicle, buildContext, fetchStatus, streamChronicle, type ChatMessage, type ObserverMode, type ProviderStatus, type SnapshotFeed } from '../../observer';
import { Markdown } from './Markdown';

interface Msg {
  id: number;
  role: 'user' | 'assistant';
  kind: 'chat' | 'narration' | 'compare' | 'divider';
  content: string;
  label?: string;
  error?: boolean;
}

export interface CompareRequest {
  context: string;
  label: string;
  nonce: number;
}

interface Props {
  feed: SnapshotFeed;
  compare: CompareRequest | null;
}

const SUGGESTIONS = [
  '¿Qué está pasando ahora mismo en este universo?',
  '¿Ves alguna forma de poder o jerarquía? ¿En qué se apoya: confianza o miedo?',
  '¿A qué filósofo o momento histórico te recuerda lo que ves? ¿En qué se diferencia?',
  '¿Está evolucionando el altruismo? Explica por qué podría hacerlo con esta física.',
];

let msgSeq = 1;

export function ChroniclePanel({ feed, compare }: Props) {
  const chronicleRef = useRef(new Chronicle());
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [autoNarrate, setAutoNarrate] = useState(false);
  const busyRef = useRef(false);
  const lastNarration = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoRef = useRef(autoNarrate);
  autoRef.current = autoNarrate;

  useEffect(() => {
    fetchStatus().then(setStatus);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const run = useCallback(
    async (mode: ObserverMode, context: string, conversation: ChatMessage[], placeholder: Omit<Msg, 'id' | 'content'>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      const id = msgSeq++;
      setMessages((m) => [...m, { ...placeholder, id, content: '' }]);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        await streamChronicle({ mode, context, messages: conversation }, (delta) => {
          setMessages((m) => m.map((x) => (x.id === id ? { ...x, content: x.content + delta } : x)));
        }, controller.signal);
      } catch (e) {
        if (!controller.signal.aborted) {
          setMessages((m) => m.map((x) => (x.id === id ? { ...x, content: x.content + `\n\n_${(e as Error).message}_`, error: true } : x)));
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
        abortRef.current = null;
      }
    },
    [],
  );

  const currentContext = useCallback((): string | null => {
    const latest = feed.latest();
    if (!latest) return null;
    return buildContext(latest, chronicleRef.current);
  }, [feed]);

  // Ingesta de snapshots y narración automática de hitos notables
  const lastRun = useRef<string | null>(null);
  useEffect(() => {
    return feed.subscribe((s) => {
      if (lastRun.current !== null && lastRun.current !== s.runId) {
        setMessages((m) => (m.length ? [...m, { id: msgSeq++, role: 'assistant', kind: 'divider', content: `Nuevo universo: ${s.runId}` }] : m));
      }
      lastRun.current = s.runId;
      chronicleRef.current.ingest(s);
      if (!autoRef.current || busyRef.current) return;
      const notable = [...s.events].filter((e) => e.severity >= 0.62).sort((a, b) => b.severity - a.severity)[0];
      if (!notable || Date.now() - lastNarration.current < 45_000) return;
      lastNarration.current = Date.now();
      const ctx = buildContext(s, chronicleRef.current);
      run('narrate', ctx, [{ role: 'user', content: `Hito (año ${(notable.tick / (s.tick / Math.max(1e-9, s.year))).toFixed(1)}): ${notable.kind} — ${notable.description}` }], {
        role: 'assistant',
        kind: 'narration',
        label: `Crónica · año ${s.year.toFixed(1)}`,
      });
    });
  }, [feed, run]);

  // Petición de comparación desde el panel Multiverso
  useEffect(() => {
    if (!compare) return;
    setMessages((m) => [...m, { id: msgSeq++, role: 'user', kind: 'compare', content: `Compara los universos de: ${compare.label}` }]);
    run('compare', compare.context, [{ role: 'user', content: 'Compara los universos del informe y dime qué patrones son robustos.' }], {
      role: 'assistant',
      kind: 'compare',
      label: 'Comparación de universos',
    });
  }, [compare, run]);

  const send = (text: string) => {
    const q = text.trim();
    if (!q || busyRef.current) return;
    const ctx = currentContext();
    if (!ctx) return;
    // Solo la conversación del universo actual
    const lastDivider = messages.map((m) => m.kind).lastIndexOf('divider');
    const history: ChatMessage[] = messages
      .slice(lastDivider + 1)
      .filter((m) => m.kind !== 'compare' && m.kind !== 'divider' && !m.error && m.content.trim())
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.kind === 'narration' ? `[Entrada de crónica] ${m.content}` : m.content }));
    setMessages((m) => [...m, { id: msgSeq++, role: 'user', kind: 'chat', content: q }]);
    setInput('');
    run('chat', ctx, [...history, { role: 'user', content: q }], { role: 'assistant', kind: 'chat' });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-ink-800 px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <span className={`inline-block h-2 w-2 rounded-full ${status?.configured && status.provider !== 'offline' ? 'bg-moss' : 'bg-ember'}`} />
          <span className="text-ink-300">
            {status ? `${status.provider} · ${status.model}` : 'conectando…'}
          </span>
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-300" title="El Cronista escribe una entrada breve cuando ocurre un hito notable (máx. una cada 45 s)">
          <input type="checkbox" checked={autoNarrate} onChange={(e) => setAutoNarrate(e.target.checked)} className="accent-amber-400" />
          narración automática
        </label>
      </div>
      {status?.note && <div className="border-b border-ink-800 bg-ember/5 px-3 py-1.5 text-[11px] text-ember/90">{status.note}</div>}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="chronicle-text text-ink-200">
              Soy el Cronista. Observo este universo desde fuera: leo su telemetría, pero no tengo ningún canal hacia él. Pregúntame lo que quieras sobre lo que está ocurriendo.
            </p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)} disabled={busy} className="rounded-lg border border-ink-700 bg-ink-850 px-2.5 py-1.5 text-left text-xs text-ink-200 transition hover:border-ink-500">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) =>
          m.kind === 'divider' ? (
            <div key={m.id} className="flex items-center gap-2 py-1 text-[10px] uppercase tracking-[0.14em] text-ink-500">
              <span className="h-px flex-1 bg-ink-700" />
              {m.content}
              <span className="h-px flex-1 bg-ink-700" />
            </div>
          ) : m.role === 'user' ? (
            <div key={m.id} className="ml-8 rounded-xl rounded-br-sm bg-ink-700/70 px-3 py-2 text-sm text-ink-100">
              {m.content}
            </div>
          ) : (
            <div key={m.id} className={`rounded-xl border px-3 py-2 ${m.kind === 'narration' ? 'border-ember/30 bg-ember/5' : 'border-ink-700 bg-ink-850'}`}>
              {m.label && <div className="label mb-1 text-ember/80">{m.label}</div>}
              <div className={`chronicle-text text-ink-100 ${m.error ? 'text-blood' : ''}`}>
                {m.content ? <Markdown text={m.content} /> : <span className="pulse-dot text-ink-400">El Cronista está escribiendo…</span>}
              </div>
            </div>
          ),
        )}
      </div>

      <form
        className="border-t border-ink-800 p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={2}
            placeholder="Pregunta al Cronista…"
            className="min-h-0 flex-1 resize-none rounded-lg border border-ink-600 bg-ink-850 px-2.5 py-1.5 text-sm text-ink-100 placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
          />
          {busy ? (
            <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
              Parar
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!input.trim()}>
              Enviar
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[10px] leading-snug text-ink-500">
          Solo lectura: el Cronista recibe un resumen de la telemetría y vuestra conversación. No tiene herramientas ni acceso al motor.
        </p>
      </form>
    </div>
  );
}
