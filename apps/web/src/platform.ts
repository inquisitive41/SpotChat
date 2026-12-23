/** The website app.spotchat.uz: an ordinary browser, signed in without Telegram's initData. */
export function isWebHost(): boolean {
  const host = window.location.hostname;
  return host.startsWith('app.') || new URLSearchParams(window.location.search).has('web');
}

/** The Mini App was opened from a t.me/...?startapp= link carrying this value. */
export function telegramStartParam(): string {
  const unsafe = (window.Telegram?.WebApp as { initDataUnsafe?: { start_param?: string } } | undefined)?.initDataUnsafe;
  return unsafe?.start_param || '';
}

export const BOT_USERNAME =
  (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined)?.replace(/^@/, '') || 'Spot_Chat_bot';
