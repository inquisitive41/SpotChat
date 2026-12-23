import { useState } from 'react';
import axios from 'axios';
import { WAVES, errorCode } from './api.js';
import { hapticSuccess, hapticTap } from '../../telegram.js';
import Emoji from './Emoji.js';

/** Quick reactions to someone found on the map, sent without opening the chat. */
export default function WaveBar({ targetUserId }: { targetUserId: number }) {
  const [sent, setSent] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (emoji: string) => {
    if (busy || sent) return;
    hapticTap();
    setBusy(true);
    setNote(null);
    try {
      await axios.post('/chats/wave', { targetUserId, emoji });
      setSent(emoji);
      hapticSuccess();
    } catch (err) {
      const code = errorCode(err);
      setNote(
        code === 'WAVE_TOO_SOON'
          ? 'Вы уже отправляли реакцию этому человеку. Попробуйте через час.'
          : code === 'WAVE_LIMIT'
            ? 'Лимит реакций на сегодня исчерпан.'
            : code === 'CHAT_BLOCKED'
              ? 'Реакция недоступна: один из вас заблокировал другого.'
              : 'Не удалось отправить реакцию.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="flex items-center justify-center space-x-2 text-xs text-tg-hint py-1.5">
        <span className="text-2xl animate-bounce-once"><Emoji char={sent} /></span>
        <span>Реакция отправлена</span>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex justify-between">
        {WAVES.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={busy}
            onClick={() => send(emoji)}
            className="w-11 h-11 rounded-full bg-tg-secondary-bg text-xl active:scale-90 transition-transform disabled:opacity-50"
            title="Отправить реакцию"
          >
            <Emoji char={emoji} />
          </button>
        ))}
      </div>
      {note && <p className="text-[11px] text-tg-hint text-center">{note}</p>}
    </div>
  );
}
