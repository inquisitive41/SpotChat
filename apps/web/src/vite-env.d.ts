/// <reference types="vite/client" />

interface TelegramWebApp {
  initData: string;
  platform: string;
  isFullscreen?: boolean;
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  disableVerticalSwipes(): void;
  requestFullscreen(): void;
}

interface Window {
  Telegram?: { WebApp?: TelegramWebApp };
}
