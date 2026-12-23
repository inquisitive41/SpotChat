import { FormEvent, useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import Emoji, { withEmoji } from '../chat/Emoji.js';
import { hapticSelection } from '../../telegram.js';
import { LIVE_REACTIONS, LiveChatMessage, MAX_LIVE_CHAT } from './api.js';

export interface FloatingReaction {
  id: number;
  emoji: string;
  offset: number;
}

let reactionId = 0;

/** Keeps the reactions now floating up the screen; each leaves after its animation. */
export function useFloatingReactions() {
  const [items, setItems] = useState<FloatingReaction[]>([]);
  const add = (emoji: string) => {
    const item = { id: ++reactionId, emoji, offset: Math.round(Math.random() * 40) };
    setItems((list) => [...list.slice(-24), item]);
    setTimeout(() => setItems((list) => list.filter((r) => r.id !== item.id)), 2500);
  };
  return { items, add };
}

export function FloatingReactions({ items }: { items: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none absolute right-3 bottom-40 w-16 h-72 z-20">
      {items.map((r) => (
        <span key={r.id} className="live-float absolute bottom-0 text-3xl" style={{ right: r.offset }}>
          <Emoji char={r.emoji} />
        </span>
      ))}
    </div>
  );
}

export function LiveChatList({ messages }: { messages: LiveChatMessage[] }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);
  return (
    <div className="live-chat-mask max-h-56 overflow-y-auto no-scrollbar space-y-1.5 pr-16">
      {messages.map((m) => (
        <div key={m.id} className="flex items-start space-x-2 text-sm text-white drop-shadow">
          {m.avatarUrl ? (
            <img src={m.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover flex-shrink-0" />
          ) : (
            <div className="w-6 h-6 rounded-full bg-white/25 flex-shrink-0 flex items-center justify-center text-[10px] font-bold">
              {m.displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <p className="leading-snug break-words min-w-0">
            <span className={`font-semibold mr-1.5 ${m.isHost ? 'text-amber-300' : 'text-white/80'}`}>{m.displayName}</span>
            {withEmoji(m.text, m.id)}
          </p>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}

export function LiveComposer({
  onSend,
  onReact,
  disabled,
}: {
  onSend: (text: string) => Promise<boolean>;
  onReact?: (emoji: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    const ok = await onSend(value);
    setSending(false);
    if (ok) setText('');
  };

  return (
    <div className="space-y-2">
      {onReact && (
        <div className="flex justify-end space-x-1.5">
          {LIVE_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={disabled}
              onClick={() => {
                hapticSelection();
                onReact(emoji);
              }}
              className="w-9 h-9 rounded-full bg-black/35 backdrop-blur flex items-center justify-center active:scale-90 transition-transform disabled:opacity-40"
              aria-label={`Реакция ${emoji}`}
            >
              <span className="text-lg leading-none"><Emoji char={emoji} /></span>
            </button>
          ))}
        </div>
      )}
      <form onSubmit={submit} className="flex items-center space-x-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_LIVE_CHAT))}
          disabled={disabled}
          placeholder="Написать в чат эфира…"
          className="flex-1 min-w-0 bg-black/35 backdrop-blur text-white placeholder-white/60 rounded-full px-4 py-2.5 text-sm outline-none border border-white/15 focus:border-white/40"
          enterKeyHint="send"
        />
        <button
          type="submit"
          disabled={disabled || sending || !text.trim()}
          className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center disabled:opacity-40 active:scale-95"
          aria-label="Отправить"
        >
          <Send size={18} />
        </button>
      </form>
    </div>
  );
}

export function liveDuration(startedAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
