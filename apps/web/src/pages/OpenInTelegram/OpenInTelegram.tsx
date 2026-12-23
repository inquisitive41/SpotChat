import { useEffect, useState } from 'react';
import axios from 'axios';

// Set when the web client is built; otherwise the API's TELEGRAM_BOT_USERNAME is used
const BUILD_BOT_USERNAME = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined)?.replace(/^@/, '');

interface Props {
  /** outside: opened outside Telegram; failed: Telegram sign-in was rejected */
  reason?: 'outside' | 'failed';
}

/** Shown wherever the app cannot sign in: the animated logo and a way into the bot. */
export default function OpenInTelegram({ reason = 'outside' }: Props) {
  const [botUsername, setBotUsername] = useState(BUILD_BOT_USERNAME || null);

  useEffect(() => {
    if (botUsername) return;
    axios
      .get<{ data: { username: string | null } }>('/telegram/bot')
      .then((res) => setBotUsername(res.data.data.username))
      .catch(() => undefined);
  }, [botUsername]);

  // Without a known bot the button still opens Telegram
  const href = botUsername ? `https://t.me/${botUsername}` : 'https://t.me/';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-tg-bg text-tg-text text-center">
      <video
        src="/telegram-login.mp4"
        className="w-40 h-auto mb-6"
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
      />
      <h1 className="text-xl font-bold mb-2">
        {reason === 'failed' ? 'Не удалось войти' : 'Войдите через Telegram'}
      </h1>
      <p className="text-sm text-tg-hint max-w-xs mx-auto mb-6">
        {reason === 'failed'
          ? 'Откройте SPOT CHAT заново через нашего бота в Telegram.'
          : 'SPOT CHAT работает только внутри Telegram. Откройте приложение через нашего бота, чтобы продолжить.'}
      </p>
      <a
        href={href}
        className="px-6 py-3 rounded-xl bg-tg-button text-tg-button-text font-semibold active:scale-95 transition-transform"
      >
        Открыть в Telegram
      </a>
    </div>
  );
}
