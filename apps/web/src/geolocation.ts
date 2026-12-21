import { getLocationManager } from './telegram.js';

export interface Coords {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

const TIMEOUT_MS = 15000;

/** True when a position can be read without showing the user a permission prompt. */
export async function isLocationGranted(): Promise<boolean> {
  const manager = await getLocationManager();
  if (manager) return manager.isAccessGranted;
  try {
    const permission = await navigator.permissions.query({ name: 'geolocation' });
    return permission.state === 'granted';
  } catch {
    return false; // Some webviews cannot tell
  }
}

/** Reads the position, asking for permission if needed. Rejects with a message for the user. */
export async function readPosition(): Promise<Coords> {
  // Telegram remembers the permission between launches, the browser API in a webview may not
  const manager = await getLocationManager();
  if (!manager) return readBrowserPosition();

  if (manager.isAccessRequested && !manager.isAccessGranted) {
    manager.openSettings();
    throw new Error('Доступ к геолокации отклонен. Разрешите его в настройках бота и попробуйте ещё раз.');
  }

  return new Promise((resolve, reject) => {
    // No limit while the permission dialog is open: the user may take their time
    const timer = manager.isAccessGranted
      ? setTimeout(() => reject(new Error('Время ожидания запроса геолокации истекло.')), TIMEOUT_MS)
      : undefined;

    manager.getLocation((location) => {
      clearTimeout(timer);
      if (location) {
        const { latitude, longitude, horizontal_accuracy } = location;
        resolve({ latitude, longitude, accuracy: horizontal_accuracy });
      } else {
        reject(
          new Error(
            manager.isAccessGranted
              ? 'Информация о местоположении недоступна. Проверьте, включена ли геолокация на устройстве.'
              : 'Доступ к геолокации отклонен.'
          )
        );
      }
    });
  });
}

function readBrowserPosition(): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Геолокация не поддерживается вашим браузером/устройством'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (error) => {
        const messages: Record<number, string> = {
          [error.PERMISSION_DENIED]: 'Доступ к геолокации отклонен. Пожалуйста, разрешите доступ в настройках.',
          [error.POSITION_UNAVAILABLE]: 'Информация о местоположении недоступна.',
          [error.TIMEOUT]: 'Время ожидания запроса геолокации истекло.',
        };
        reject(new Error(messages[error.code] ?? 'Произошла неизвестная ошибка при получении геопозиции.'));
      },
      { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 0 }
    );
  });
}
