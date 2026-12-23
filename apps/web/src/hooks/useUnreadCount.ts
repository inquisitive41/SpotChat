import { useEffect, useState } from 'react';
import axios from 'axios';

const INTERVAL_MS = 15000;

/** Unread messages across all chats, for the tab bar badge. */
export function useUnreadCount(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.hidden) return;
      axios
        .get('/chats/unread')
        .then((response) => alive && setCount(response.data.data.messages))
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, INTERVAL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  return count;
}
