import { create } from 'zustand';
import axios from 'axios';

interface CatalogItem {
  id: number;
  name: string;
}

export interface Profile {
  displayName: string;
  bio?: string | null;
  birthDate?: string | null;
  country?: string | null;
  city?: string | null;
  locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
  isVisible: boolean;
  trackingEnabled: boolean;
  trackingInterval: number;
  notifyMessages?: boolean;
  languages: CatalogItem[];
  interests: CatalogItem[];
  goals: CatalogItem[];
}

interface User {
  id: number;
  telegramId: string;
  username?: string;
  firstName: string;
  lastName?: string;
  avatarUrl?: string | null;
  displayName: string;
  profile?: Profile | null;
}

interface AuthState {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** Opened outside Telegram: there is no initData to sign in with */
  isOutsideTelegram: boolean;
  error: string | null;
  authenticate: () => Promise<void>;
  updateUser: (updatedUser: User) => void;
  updateProfile: (changes: Partial<Profile>) => void;
  logout: () => void;
}

// Setup Axios defaults
axios.defaults.baseURL = '/api/v1';

export const useAuthStore = create<AuthState>((set) => ({
  token: localStorage.getItem('spot_chat_token'),
  user: null,
  isAuthenticated: false,
  // authenticate() runs on start; until then neither the app nor the sign-in screen is shown
  isLoading: true,
  isOutsideTelegram: false,
  error: null,

  authenticate: async () => {
    set({ isLoading: true, error: null });
    try {
      // Get initData from Telegram WebApp
      const initData = window.Telegram?.WebApp?.initData || '';
      
      // Outside Telegram there is nothing to sign in with. Local development uses mock initData,
      // which the server accepts only with DEMO_AUTH_ENABLED.
      let finalInitData = initData;
      if (!finalInitData && !import.meta.env.DEV) {
        set({ isLoading: false, isOutsideTelegram: true });
        return;
      }
      if (!finalInitData) {
        console.warn('Telegram WebApp is not available. Using mock initData.');
        finalInitData = 'query_id=AAHAAAAAA&user=%7B%22id%22%3A987654321%2C%22first_name%22%3A%22Guest%22%2C%22username%22%3A%22guest_user%22%7D&auth_date=1700000000&hash=mocked_hash_value';
      }

      // Authenticate with backend
      const response = await axios.post('/auth/telegram', {
        initData: finalInitData,
      });

      const { token, user } = response.data.data;

      // Persist token
      localStorage.setItem('spot_chat_token', token);
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;

      set({
        token,
        user,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (err: any) {
      console.error('Authentication failed:', err);
      const errMsg = err.response?.data?.error?.message || 'Authentication failed';
      set({
        isLoading: false,
        error: errMsg,
        isAuthenticated: false,
      });
    }
  },

  updateUser: (updatedUser: User) => {
    set({ user: updatedUser });
  },

  // Merges saved changes locally. authenticate() would show the full-screen loader again.
  updateProfile: (changes: Partial<Profile>) => {
    set((state) => {
      if (!state.user?.profile) return {};
      const profile = { ...state.user.profile, ...changes };
      return { user: { ...state.user, displayName: profile.displayName, profile } };
    });
  },

  logout: () => {
    localStorage.removeItem('spot_chat_token');
    delete axios.defaults.headers.common['Authorization'];
    set({ token: null, user: null, isAuthenticated: false });
  },
}));
