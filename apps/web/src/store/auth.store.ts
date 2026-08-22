import { create } from 'zustand';
import axios from 'axios';

interface User {
  id: number;
  telegramId: string;
  username?: string;
  firstName: string;
  lastName?: string;
  avatarUrl?: string;
  displayName: string;
  profile?: {
    displayName: string;
    bio?: string;
    birthDate?: string;
    country?: string;
    city?: string;
    locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
    isVisible: boolean;
  } | null;
}

interface AuthState {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  authenticate: () => Promise<void>;
  updateUser: (updatedUser: User) => void;
  logout: () => void;
}

// Setup Axios defaults
axios.defaults.baseURL = '/api/v1';

export const useAuthStore = create<AuthState>((set) => ({
  token: localStorage.getItem('spot_chat_token'),
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,

  authenticate: async () => {
    set({ isLoading: true, error: null });
    try {
      // Get initData from Telegram WebApp
      const initData = window.Telegram?.WebApp?.initData || '';
      
      // FALLBACK for development outside Telegram: Use mock initData if empty
      let finalInitData = initData;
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

  logout: () => {
    localStorage.removeItem('spot_chat_token');
    delete axios.defaults.headers.common['Authorization'];
    set({ token: null, user: null, isAuthenticated: false });
  },
}));
