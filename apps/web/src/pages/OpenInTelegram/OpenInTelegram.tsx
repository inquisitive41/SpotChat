const DEFAULT_BOT_USERNAME = 'Spot_Chat_bot';

// VITE_TELEGRAM_BOT_USERNAME overrides the default bot at build time
const BOT_USERNAME =
  (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined)?.replace(/^@/, '') || DEFAULT_BOT_USERNAME;

// Same as the background of telegram-login.mp4, so the video blends into the page
const PAGE_BACKGROUND = '#fcfcfc';

interface Props {
  /** outside: opened outside Telegram; failed: Telegram sign-in was rejected */
  reason?: 'outside' | 'failed';
}

/** Shown wherever the app cannot sign in: the animated logo and a way into the bot. */
export default function OpenInTelegram({ reason = 'outside' }: Props) {
  const href = `https://t.me/${BOT_USERNAME}`;

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-6 text-gray-900 text-center"
      style={{ backgroundColor: PAGE_BACKGROUND }}
    >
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
      <p className="text-sm text-gray-500 max-w-xs mx-auto mb-6">
        {reason === 'failed'
          ? 'Откройте SPOT CHAT заново через нашего бота в Telegram.'
          : 'SPOT CHAT работает только внутри Telegram. Откройте приложение через нашего бота, чтобы продолжить.'}
      </p>
      <a
        href={href}
        className="px-6 py-3 rounded-xl bg-[#2AABEE] text-white font-semibold hover:bg-[#229ED9] active:scale-95 transition-transform"
      >
        Открыть в Telegram
      </a>
    </div>
  );
}
