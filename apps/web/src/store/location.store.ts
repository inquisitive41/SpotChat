import { create } from 'zustand';
import axios from 'axios';
import { isLocationGranted, readPosition } from '../geolocation.js';
import type { Coords } from '../geolocation.js';

interface LocationState {
  coords: Coords | null;
  error: string | null;
  isRequesting: boolean;
  /** False until it is known whether access was granted earlier, so the banner does not flash */
  isChecked: boolean;
  isBannerDismissed: boolean;
  requestPermission: () => Promise<void>;
  refreshIfGranted: () => Promise<void>;
  dismissBanner: () => void;
}

async function saveLocation({ latitude, longitude, accuracy }: Coords): Promise<string | null> {
  try {
    await axios.post('/me/location', {
      latitude,
      longitude,
      accuracy: accuracy || undefined,
      source: 'GPS',
    });
    return null;
  } catch (err: any) {
    // The server accepts one update a minute; the previous one is recent enough
    if (err.response?.data?.error?.code === 'LOCATION_UPDATE_TOO_FREQUENT') return null;
    console.error('Failed to sync location with server:', err);
    return 'Не удалось отправить геопозицию на сервер';
  }
}

// Shared by all pages: kept in a page, the position would be lost on every navigation
export const useLocationStore = create<LocationState>((set, get) => ({
  coords: null,
  error: null,
  isRequesting: false,
  isChecked: false,
  isBannerDismissed: false,

  requestPermission: async () => {
    if (get().isRequesting) return;
    set({ isRequesting: true, error: null });
    try {
      const coords = await readPosition();
      // Save first: the nearby search measures from the location stored on the server
      const error = await saveLocation(coords);
      set({ coords, error });
    } catch (err: any) {
      set({ error: err.message });
    } finally {
      set({ isRequesting: false });
    }
  },

  refreshIfGranted: async () => {
    if (await isLocationGranted()) await get().requestPermission();
    set({ isChecked: true });
  },

  dismissBanner: () => set({ isBannerDismissed: true }),
}));
