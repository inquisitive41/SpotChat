// Shown when the app is opened outside Telegram, where there is no initData to sign in with
const BOT_USERNAME = (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined)?.replace(/^@/, '');

export default function OpenInTelegram() {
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
      <h1 className="text-xl font-bold mb-2">Войдите через Telegram</h1>
      <p className="text-sm text-tg-hint max-w-xs mx-auto mb-6">
        SPOT CHAT работает только внутри Telegram. Откройте приложение через нашего бота, чтобы продолжить.
      </p>
      {BOT_USERNAME && (
        <a
          href={`https://t.me/${BOT_USERNAME}`}
          className="px-6 py-3 rounded-xl bg-tg-button text-tg-button-text font-semibold active:scale-95 transition-transform"
        >
          Открыть в Telegram
        </a>
      )}
    </div>
  );
}
