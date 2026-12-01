import { useCallback, useEffect, useRef, useState } from 'react';
import { seasonOf } from '../game/society';
import { Chronicle, buildContext, fetchStatus, streamChronicle, type ChatMessage, type ObserverMode, type ProviderStatus, type SnapshotFeed } from '../../observer';

export interface ChronicleMsg {
  id: number;
  role: 'user' | 'assistant';
  kind: 'chat' | 'narration' | 'compare' | 'divider';
  content: string;
  label?: string;
  error?: boolean;
  /** Texto que recibe el modelo si difiere de lo que se muestra */
  llmContent?: string;
}

export interface CompareRequest {
  context: string;
  label: string;
  nonce: number;
}

let msgSeq = 1;

/**
 * Estado y acciones del Cronista (independiente de su aspecto): crónica
 * propia, conversación, narración automática de hitos y comparaciones.
 */
export function useChronicle(feed: SnapshotFeed, compare: CompareRequest | null) {
  const chronicleRef = useRef(new Chronicle());
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [messages, setMessages] = useState<ChronicleMsg[]>([]);
  const [busy, setBusy] = useState(false);
  const [autoNarrate, setAutoNarrate] = useState(false);
  const [unread, setUnread] = useState(0);
  const busyRef = useRef(false);
  const lastNarration = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const autoRef = useRef(autoNarrate);
  autoRef.current = autoNarrate;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => {
    fetchStatus().then(setStatus);
  }, []);

  const run = useCallback(async (mode: ObserverMode, context: string, conversation: ChatMessage[], placeholder: Omit<ChronicleMsg, 'id' | 'content'>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const id = msgSeq++;
    setMessages((m) => [...m, { ...placeholder, id, content: '' }]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamChronicle(
        { mode, context, messages: conversation },
        (delta) => setMessages((m) => m.map((x) => (x.id === id ? { ...x, content: x.content + delta } : x))),
        controller.signal,
      );
      if (placeholder.kind === 'narration') setUnread((u) => u + 1);
    } catch (e) {
      if (!controller.signal.aborted) {
        setMessages((m) => m.map((x) => (x.id === id ? { ...x, content: x.content + `\n\n_${(e as Error).message}_`, error: true } : x)));
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
      abortRef.current = null;
    }
  }, []);

  // Ingesta de snapshots y narración automática de hitos notables
  const lastRun = useRef<string | null>(null);
  useEffect(() => {
    return feed.subscribe((s) => {
      if (lastRun.current !== null && lastRun.current !== s.runId) {
        setMessages((m) => (m.length ? [...m, { id: msgSeq++, role: 'assistant', kind: 'divider', content: 'Nuevo mundo' }] : m));
      }
      lastRun.current = s.runId;
      chronicleRef.current.ingest(s);
      if (!autoRef.current || busyRef.current) return;
      const notable = [...s.events].filter((e) => e.severity >= 0.62).sort((a, b) => b.severity - a.severity)[0];
      if (!notable || Date.now() - lastNarration.current < 45_000) return;
      lastNarration.current = Date.now();
      const year = notable.tick / (s.tick / Math.max(1e-9, s.year));
      run('narrate', buildContext(s, chronicleRef.current), [{ role: 'user', content: `Hito (año ${year.toFixed(1)}): ${notable.kind} — ${notable.description}` }], {
        role: 'assistant',
        kind: 'narration',
        label: `Crónica · año ${Math.floor(s.year) + 1}, ${seasonOf(s.seasonPhase).name.toLowerCase()}`,
      });
    });
  }, [feed, run]);

  // Petición de comparación desde el Laboratorio
  useEffect(() => {
    if (!compare) return;
    setMessages((m) => [...m, { id: msgSeq++, role: 'user', kind: 'compare', content: `Compara los mundos de: ${compare.label}` }]);
    run('compare', compare.context, [{ role: 'user', content: 'Compara los mundos del informe y dime qué patrones se repiten.' }], {
      role: 'assistant',
      kind: 'compare',
      label: 'Comparación de mundos',
    });
  }, [compare, run]);

  const send = useCallback(
    (text: string, display?: string) => {
      const q = text.trim();
      if (!q || busyRef.current) return false;
      const latest = feed.latest();
      if (!latest) return false;
      const ctx = buildContext(latest, chronicleRef.current);
      const msgs = messagesRef.current;
      const lastDivider = msgs.map((m) => m.kind).lastIndexOf('divider');
      const history: ChatMessage[] = msgs
        .slice(lastDivider + 1)
        .filter((m) => m.kind !== 'compare' && m.kind !== 'divider' && !m.error && m.content.trim())
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.kind === 'narration' ? `[Entrada de crónica] ${m.content}` : (m.llmContent ?? m.content) }));
      const shown = display?.trim() || q;
      setMessages((m) => [...m, { id: msgSeq++, role: 'user', kind: 'chat', content: shown, llmContent: shown !== q ? q : undefined }]);
      run('chat', ctx, [...history, { role: 'user', content: q }], { role: 'assistant', kind: 'chat' });
      return true;
    },
    [feed, run],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const markRead = useCallback(() => setUnread(0), []);

  return { status, messages, busy, autoNarrate, setAutoNarrate, send, stop, unread, markRead };
}
