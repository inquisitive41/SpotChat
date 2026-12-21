import { useEffect } from 'react';
import axios from 'axios';

// The server counts a user as online for 5 minutes after the last signal
const INTERVAL_MS = 2 * 60 * 1000;

/** Keeps the user online for as long as the app is open and on screen. */
export function usePresence(isAuthenticated: boolean) {
  useEffect(() => {
    if (!isAuthenticated) return;

    const report = () => {
      if (document.hidden) return;
      axios.post('/me/presence').catch((err) => console.warn('Failed to report presence:', err));
    };

    // No call right away: logging in has just updated the status
    const timer = setInterval(report, INTERVAL_MS);
    document.addEventListener('visibilitychange', report);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', report);
    };
  }, [isAuthenticated]);
}
