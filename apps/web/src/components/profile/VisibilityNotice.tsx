import { useState } from 'react';
import axios from 'axios';
import { EyeOff } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store.js';

/** Tells hidden users that nobody can find them and lets them opt in. */
export default function VisibilityNotice() {
  const { user, updateProfile } = useAuthStore();
  const [isSaving, setIsSaving] = useState(false);
  const [hasError, setHasError] = useState(false);

  const profile = user?.profile;
  if (!profile || (profile.isVisible && profile.locationVisibility !== 'HIDDEN')) return null;

  const locationVisibility = profile.locationVisibility === 'HIDDEN' ? 'APPROXIMATE' : profile.locationVisibility;

  const showMe = async () => {
    setIsSaving(true);
    setHasError(false);
    try {
      await axios.patch('/profiles/me', { isVisible: true, locationVisibility });
      updateProfile({ isVisible: true, locationVisibility });
    } catch (err) {
      console.error('Failed to change visibility:', err);
      setHasError(true);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-tg-bg p-4 rounded-2xl shadow-lg border border-tg-secondary-bg space-y-3">
      <div className="flex items-start space-x-3">
        <EyeOff className="text-tg-accent flex-shrink-0" size={20} />
        <div>
          <h4 className="font-bold text-sm">Вас никто не видит</h4>
          <p className="text-xs text-tg-hint mt-0.5 leading-relaxed">
            {locationVisibility === 'APPROXIMATE'
              ? 'Люди рядом не найдут вас, пока вы скрыты. На карте будет показан только примерный район.'
              : 'Люди рядом не найдут вас, пока анкета скрыта. На карте будет показано ваше точное место.'}
          </p>
        </div>
      </div>
      {hasError && (
        <p role="alert" className="text-xs text-tg-destructive">
          Не удалось сохранить. Попробуйте ещё раз.
        </p>
      )}
      <button type="button" onClick={showMe} disabled={isSaving} className="btn-primary py-2.5 text-sm">
        {isSaving ? 'Сохранение...' : 'Показать меня'}
      </button>
    </div>
  );
}
