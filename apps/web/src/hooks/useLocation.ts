import { useState, useCallback } from 'react';
import axios from 'axios';

interface LocationCoords {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

export function useLocation() {
  const [coords, setCoords] = useState<LocationCoords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRequesting, setIsRequesting] = useState(false);
  const [isSending, setIsSending] = useState(false);

  /**
   * Send coordinate payload directly to NestJS backend
   */
  const sendLocationToBackend = useCallback(async (latitude: number, longitude: number, accuracy: number | null) => {
    setIsSending(true);
    try {
      await axios.post('/me/location', {
        latitude,
        longitude,
        accuracy: accuracy || undefined,
        source: 'GPS',
      });
      setError(null);
    } catch (err: any) {
      console.error('Failed to sync location with server:', err);
      // Handle the "TOO_FREQUENT" rate limiter error cleanly in the UI
      const isTooFrequent = err.response?.data?.error?.code === 'LOCATION_UPDATE_TOO_FREQUENT';
      if (err.response?.status === 429 || isTooFrequent) {
        // Do not block user flow since coords are already fetched locally, just log warning
        console.warn('Location sync rate limit reached');
      } else {
        setError('Не удалось отправить геопозицию на сервер');
      }
    } finally {
      setIsSending(false);
    }
  }, []);

  /**
   * Request GPS permission and fetch current position
   */
  const requestPermission = useCallback(async () => {
    if (!navigator.geolocation) {
      setError('Геолокация не поддерживается вашим браузером/устройством');
      return;
    }

    setIsRequesting(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude, accuracy } = position.coords;

        // Save first: the nearby search measures from the location stored on the server
        await sendLocationToBackend(latitude, longitude, accuracy);
        setCoords({ latitude, longitude, accuracy });
        setIsRequesting(false);
      },
      (geoError) => {
        setIsRequesting(false);
        switch (geoError.code) {
          case geoError.PERMISSION_DENIED:
            setError('Доступ к геолокации отклонен. Пожалуйста, разрешите доступ в настройках.');
            break;
          case geoError.POSITION_UNAVAILABLE:
            setError('Информация о местоположении недоступна.');
            break;
          case geoError.TIMEOUT:
            setError('Время ожидания запроса геолокации истекло.');
            break;
          default:
            setError('Произошла неизвестная ошибка при получении геопозиции.');
            break;
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  }, [sendLocationToBackend]);

  return {
    coords,
    error,
    isRequesting,
    isSending,
    requestPermission,
  };
}
