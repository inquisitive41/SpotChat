/// <reference types="vite/client" />

interface TelegramLocationManager {
  isInited: boolean;
  isLocationAvailable: boolean;
  isAccessRequested: boolean;
  isAccessGranted: boolean;
  init(callback: () => void): void;
  getLocation(
    callback: (
      location?: { latitude: number; longitude: number; horizontal_accuracy: number | null } | null
    ) => void
  ): void;
  openSettings(): void;
}

interface TelegramWebApp {
  LocationManager: TelegramLocationManager;
  initData: string;
  platform: string;
  isFullscreen?: boolean;
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  disableVerticalSwipes(): void;
  requestFullscreen(): void;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor(color: string): void;
  showAlert(message: string, callback: () => void): void;
  showConfirm(message: string, callback: (confirmed: boolean) => void): void;
  HapticFeedback: { impactOccurred(style: 'light' | 'medium' | 'heavy'): void };
  BackButton: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
}

interface Window {
  Telegram?: { WebApp?: TelegramWebApp };
}
