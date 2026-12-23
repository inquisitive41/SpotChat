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

export function hapticSuccess() {
  if (supports('6.1')) webApp?.HapticFeedback.notificationOccurred('success');
}

export function hapticSelection() {
  if (supports('6.1')) webApp?.HapticFeedback.selectionChanged();
}

/** Opens a link from a message: t.me links inside Telegram, others in the browser. */
export function openExternalLink(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
  if (webApp && parsed.hostname === 't.me' && supports('6.1')) {
    webApp.openTelegramLink(parsed.toString());
  } else if (webApp && supports('6.1')) {
    webApp.openLink(parsed.toString());
  } else {
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
  }
}

/** Saves a chat file: Telegram's own download dialog where the client has it. */
export function downloadFile(path: string, fileName: string) {
  const url = new URL(path, window.location.origin).toString();
  if (webApp && supports('8.0')) {
    webApp.downloadFile({ url, file_name: fileName });
    return;
  }
  if (webApp && supports('6.1')) {
    webApp.openLink(url);
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
