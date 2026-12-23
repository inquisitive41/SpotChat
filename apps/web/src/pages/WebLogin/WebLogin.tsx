import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Copy, RefreshCw, Send } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store.js';
import { BOT_USERNAME } from '../../platform.js';

const POLL_MS = 2000;

/** Website sign-in: the person confirms this code in the SpotChat Mini App in Telegram. */
export default function WebLogin() {
  const completeWebLogin = useAuthStore((s) => s.completeWebLogin);
  const [code, setCode] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const requestRef = useRef<string | null>(null);
  const expiresRef = useRef(0);

  const start = async () => {
    setError(null);
    setExpired(false);
    setCode(null);
    try {
      const response = await axios.post('/auth/web/start');
      requestRef.current = response.data.data.requestId;
      expiresRef.current = Date.now() + response.data.data.expiresIn * 1000;
      setCode(response.data.data.code);
    } catch (err: any) {
      setError(
        err.response?.status === 429
          ? 'Слишком много попыток входа. Подождите несколько минут.'
          : 'Не удалось связаться с сервером. Проверьте интернет.'
      );
    }
  };

  useEffect(() => {
    start();
  }, []);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    const timer = window.setInterval(async () => {
      if (!requestRef.current || document.hidden) return;
      if (Date.now() > expiresRef.current) {
        setExpired(true);
        window.clearInterval(timer);
        return;
      }
      try {
        const response = await axios.post('/auth/web/poll', { requestId: requestRef.current });
        const data = response.data.data;
        if (alive && data.status === 'approved') {
          window.clearInterval(timer);
          completeWebLogin(data.token, data.user);
        }
      } catch (err: any) {
        if (err.response?.status === 404) {
          setExpired(true);
          window.clearInterval(timer);
        }
      }
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [code, completeWebLogin]);

  const plainCode = code?.replace('-', '') ?? '';
  const telegramLink = `https://t.me/${BOT_USERNAME}?startapp=weblogin-${plainCode}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code ?? '');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be unavailable */
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-tg-bg text-tg-text px-6">
      <div className="w-full max-w-sm space-y-6 text-center">
        <img src="/logo.png" alt="SpotChat" className="w-20 h-20 mx-auto object-contain" />
        <div className="space-y-2">
          <h1 className="text-xl font-bold">Вход в SpotChat</h1>
          <p className="text-sm text-tg-hint">
            Подтвердите этот код в SpotChat в Telegram: «Профиль» → «Вход на сайте». Код действует 5 минут.
          </p>
        </div>

        {error ? (
          <div className="space-y-3">
            <p className="text-sm text-tg-destructive">{error}</p>
            <button onClick={start} className="btn-primary">
              Попробовать снова
            </button>
          </div>
        ) : expired ? (
          <div className="space-y-3">
            <p className="text-sm text-tg-hint">Время кода истекло.</p>
            <button onClick={start} className="btn-primary flex items-center justify-center space-x-2">
              <RefreshCw size={16} />
              <span>Получить новый код</span>
            </button>
          </div>
        ) : code ? (
          <>
            <button
              type="button"
              onClick={copy}
              className="w-full py-5 rounded-3xl bg-tg-secondary-bg font-mono text-3xl font-bold tracking-[0.2em] flex items-center justify-center space-x-3"
            >
              <span>{code}</span>
              <Copy size={18} className="text-tg-hint" />
            </button>
            {copied && <p className="text-xs text-tg-hint -mt-4">Скопировано</p>}
            <a
              href={telegramLink}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary flex items-center justify-center space-x-2"
            >
              <Send size={16} />
              <span>Открыть SpotChat в Telegram</span>
            </a>
            <div className="flex items-center justify-center space-x-2 text-xs text-tg-hint">
              <div className="w-3 h-3 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
              <span>Ждём подтверждения…</span>
            </div>
          </>
        ) : (
          <div className="flex justify-center py-6">
            <div className="w-6 h-6 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>
    </div>
  );
}
