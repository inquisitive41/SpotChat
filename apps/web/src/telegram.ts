// Phones only: on desktop fullscreen would take over the whole monitor
const FULLSCREEN_PLATFORMS = ['android', 'ios'];

export function initTelegramApp() {
  const webApp = window.Telegram?.WebApp;
  if (!webApp) return;

  webApp.ready();
  webApp.expand();

  // Without this, dragging the map down collapses the Mini App
  if (webApp.isVersionAtLeast('7.7')) {
    webApp.disableVerticalSwipes();
  }

  if (
    webApp.isVersionAtLeast('8.0') &&
    FULLSCREEN_PLATFORMS.includes(webApp.platform) &&
    !webApp.isFullscreen
  ) {
    webApp.requestFullscreen();
  }
}
