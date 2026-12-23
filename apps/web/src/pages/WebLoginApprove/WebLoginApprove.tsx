import { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { Globe, ShieldAlert, Check } from 'lucide-react';
import BackButton from '../../components/navigation/BackButton.js';
import { hapticSuccess } from '../../telegram.js';
import { telegramStartParam } from '../../platform.js';

function codeFromStartParam(): string {
  const param = telegramStartParam();
  return param.startsWith('weblogin-') ? param.slice('weblogin-'.length) : '';
}

function browserName(ua: string): string {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Браузер';
  return os ? `${browser}, ${os}` : browser;
}

/** In the Mini App: confirms a sign-in on the website app.spotchat.uz. */
export default function WebLoginApprove() {
  const navigate = useNavigate();
  const [code, setCode] = useState(codeFromStartParam);
  const [request, setRequest] = useState<{ userAgent: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const lookup = async (value: string) => {
    setError(null);
    setBusy(true);
    try {
      const response = await axios.post('/auth/web/lookup', { code: value });
      setRequest(response.data.data);
    } catch (err: any) {
      setRequest(null);
      setError(err.response?.status === 404 ? 'Код неверный или устарел. Обновите его на сайте.' : 'Не удалось проверить код.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (code.replace(/[^A-Za-z0-9]/g, '').length === 8) lookup(code);
    // Only the code from the start link is checked automatically
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await axios.post('/auth/web/approve', { code });
      hapticSuccess();
      setDone(true);
    } catch (err: any) {
      setError(err.response?.status === 404 ? 'Код неверный или устарел. Обновите его на сайте.' : 'Не удалось подтвердить вход.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex items-center max-w-md mx-auto w-full">
        <BackButton />
        <h1 className="font-bold text-lg">Вход на сайте</h1>
      </div>

      <div className="max-w-md mx-auto w-full px-4 py-6 space-y-5">
        {done ? (
          <div className="text-center space-y-4 py-10">
            <div className="w-14 h-14 mx-auto rounded-full bg-tg-button text-tg-button-text flex items-center justify-center">
              <Check size={28} />
            </div>
            <p className="font-bold">Вход подтверждён</p>
            <p className="text-sm text-tg-hint">Вернитесь в браузер: сайт откроется сам.</p>
            <button onClick={() => navigate('/profile')} className="btn-secondary">
              Готово
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-start space-x-3 p-4 rounded-2xl bg-tg-secondary-bg/60">
              <Globe size={20} className="text-tg-accent flex-shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed">
                Откройте <strong>app.spotchat.uz</strong> в браузере и введите здесь код с экрана входа. Так вы войдёте в тот
                же аккаунт без Telegram.
              </p>
            </div>

            <input
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase().slice(0, 9));
                setRequest(null);
                setError(null);
              }}
              placeholder="XXXX-XXXX"
              autoCapitalize="characters"
              className="input-field text-center font-mono text-2xl tracking-[0.2em] py-4"
            />

            {request && (
              <div className="flex items-start space-x-3 p-4 rounded-2xl border border-tg-destructive/40 bg-tg-destructive/5">
                <ShieldAlert size={20} className="text-tg-destructive flex-shrink-0 mt-0.5" />
                <p className="text-xs leading-relaxed">
                  Вход запрашивает: <strong>{browserName(request.userAgent)}</strong>. Подтверждайте, только если вы сами
                  открыли сайт. Никому не сообщайте этот код: с ним можно войти в ваш аккаунт.
                </p>
              </div>
            )}

            {error && <p className="text-xs text-tg-destructive text-center">{error}</p>}

            {request ? (
              <button onClick={approve} disabled={busy} className="btn-primary">
                {busy ? 'Подтверждение…' : 'Подтвердить вход'}
              </button>
            ) : (
              <button
                onClick={() => lookup(code)}
                disabled={busy || code.replace(/[^A-Za-z0-9]/g, '').length !== 8}
                className="btn-primary"
              >
                {busy ? 'Проверка…' : 'Проверить код'}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
