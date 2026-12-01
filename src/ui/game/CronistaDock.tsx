import { useEffect, useRef, useState } from 'react';
import type { ReturnTypeUseChronicle } from './types';
import { Markdown } from '../components/Markdown';
import { Icon, OwlPortrait } from './Icons';

const QUICK = [
  '¿Qué está pasando ahora mismo?',
  '¿Quién tiene poder aquí, y por qué le siguen?',
  'Cuéntame la historia de este mundo hasta hoy.',
  '¿A qué época de nuestra historia se parece?',
];

interface Props {
  chronicle: ReturnTypeUseChronicle;
  onCollapse: () => void;
}

/** El Cronista como personaje: un búho que observa y cuenta, sin poder tocar el mundo. */
export function CronistaDock({ chronicle, onCollapse }: Props) {
  const { status, messages, busy, autoNarrate, setAutoNarrate, send, stop, markRead } = chronicle;
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    markRead();
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, markRead]);

  const statusText = !status
    ? 'despertando…'
    : status.transport === 'platform'
      ? 'Con tu cuenta de Claude'
      : status.transport === 'server' && status.configured && status.provider !== 'offline'
        ? `Con ${status.provider}`
        : 'Sin IA: solo lee datos';

  return (
    <div className="gpanel flex h-full min-h-0 flex-col overflow-hidden font-game" data-panel="cronista">
      <div className="flex items-center gap-3 border-b border-white/10 px-3.5 py-3">
        <OwlPortrait size={46} talking={busy} />
        <div className="min-w-0 flex-1">
          <div className="whitespace-nowrap font-display text-lg font-bold leading-tight text-gold">El Cronista</div>
          <div className="truncate text-xs text-[#a89f8c]">{statusText}</div>
        </div>
        <button className="gbtn !p-2" onClick={onCollapse} aria-label="Plegar el Cronista" title="Plegar">
          <Icon name="chevron" size={16} />
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {messages.length === 0 && (
          <div className="space-y-3">
            <p className="chronicle-text text-[#e9e1cf]">
              Buenas noches, viajero. Soy el Cronista. Veo todo lo que ocurre en este mundo, pero he jurado no tocarlo. Pregúntame lo que quieras.
            </p>
            {status && (
              <p className="text-xs leading-snug text-[#a89f8c]" title={status.note}>
                {status.transport === 'platform'
                  ? 'La primera vez que me preguntes, la página te pedirá permiso para usar tu cuenta de Claude.'
                  : status.transport === 'server' && status.configured && status.provider !== 'offline'
                    ? `Pienso con ${status.provider}.`
                    : 'Ahora mismo no tengo una IA con la que pensar, así que solo puedo leerte mis apuntes. Ábreme dentro de claude.ai para que hable de verdad.'}
              </p>
            )}
          </div>
        )}
        {messages.map((m) =>
          m.kind === 'divider' ? (
            <div key={m.id} className="flex items-center gap-2 py-1 text-xs font-bold text-[#7d7668]">
              <span className="h-px flex-1 bg-white/10" />
              {m.content}
              <span className="h-px flex-1 bg-white/10" />
            </div>
          ) : m.role === 'user' ? (
            <div key={m.id} className="ml-10 rounded-2xl rounded-br-md bg-[#26324f] px-3 py-2 text-sm text-[#f0ead9]">
              {m.content}
            </div>
          ) : (
            <div key={m.id} className={`rounded-2xl rounded-bl-md border px-3 py-2 ${m.kind === 'narration' ? 'border-gold/40 bg-[#211b0c]/80' : 'border-white/10 bg-white/[0.04]'}`}>
              {m.label && <div className="mb-1 text-xs font-bold text-gold">{m.label}</div>}
              <div className={`chronicle-text ${m.error ? 'text-[#ff9b8e]' : 'text-[#efe8d8]'}`}>
                {m.content ? <Markdown text={m.content} /> : <span className="pulse-dot text-[#a89f8c]">El Cronista está pensando…</span>}
              </div>
            </div>
          ),
        )}
      </div>

      <div className="border-t border-white/10 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button key={q} className="gchip hover:border-gold/50 hover:text-gold disabled:opacity-40" disabled={busy} onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (send(input)) setInput('');
          }}
        >
          <input
            id="cronista-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pregunta al Cronista…"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-[15px] text-[#f6eedd] placeholder:text-[#7d7668] focus:border-gold focus:outline-none"
          />
          {busy ? (
            <button type="button" className="gbtn" onClick={stop} aria-label="Parar">
              <Icon name="stop" size={16} />
            </button>
          ) : (
            <button type="submit" className="gbtn gbtn-gold" disabled={!input.trim()} aria-label="Enviar">
              <Icon name="send" size={16} />
            </button>
          )}
        </form>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-[11px] leading-tight text-[#7d7668]">Solo observa: no tiene ningún poder sobre el mundo.</p>
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#cfc6b2]" title="Cuando ocurra algo importante, el Cronista lo contará por su cuenta (como mucho una vez cada 45 s)">
            <input type="checkbox" checked={autoNarrate} onChange={(e) => setAutoNarrate(e.target.checked)} className="h-4 w-4 accent-amber-400" />
            Comenta solo
          </label>
        </div>
      </div>
    </div>
  );
}
