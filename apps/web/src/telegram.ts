// Phones only: on desktop fullscreen would take over the whole monitor
const FULLSCREEN_PLATFORMS = ['android', 'ios'];

// Outside Telegram the script reports version 6.0, so every feature check below fails there
const webApp = window.Telegram?.WebApp;
const supports = (version: string) => Boolean(webApp?.isVersionAtLeast(version));

export function initTelegramApp() {
  if (!webApp) return;

  webApp.ready();
  webApp.expand();

  // Telegram's own bars follow the page colour, in the light and dark themes
  if (supports('6.1')) {
    webApp.setHeaderColor('bg_color');
    webApp.setBackgroundColor('bg_color');
  }
  if (supports('7.10')) {
    webApp.setBottomBarColor('bg_color');
  }

  // Without this, dragging the map down collapses the Mini App
  if (supports('7.7')) {
    webApp.disableVerticalSwipes();
  }

  if (
    supports('8.0') &&
    FULLSCREEN_PLATFORMS.includes(webApp.platform) &&
    !webApp.isFullscreen
  ) {
    webApp.requestFullscreen();
  }
}

/** Telegram's back button. Undefined where the page has to draw its own. */
export const nativeBackButton = supports('6.1') ? webApp?.BackButton : undefined;

export function showAlert(message: string): Promise<void> {
  if (!webApp || !supports('6.2')) {
    window.alert(message);
    return Promise.resolve();
  }
  return new Promise((resolve) => webApp.showAlert(message, resolve));
}

export function showConfirm(message: string): Promise<boolean> {
  if (!webApp || !supports('6.2')) {
    return Promise.resolve(window.confirm(message));
  }
  return new Promise((resolve) => webApp.showConfirm(message, resolve));
}

export function hapticTap() {
  if (supports('6.1')) webApp?.HapticFeedback.impactOccurred('light');
}

/** Telegram's location API, or null where the client or device does not offer it. */
export function getLocationManager(): Promise<TelegramLocationManager | null> {
  const manager = supports('8.0') ? webApp?.LocationManager : undefined;
  if (!manager) return Promise.resolve(null);
  const available = () => (manager.isLocationAvailable ? manager : null);
  if (manager.isInited) return Promise.resolve(available());

  return new Promise((resolve) => {
    // Some clients never answer
    const timer = setTimeout(() => resolve(null), 3000);
    manager.init(() => {
      clearTimeout(timer);
      resolve(available());
    });
  });
}
