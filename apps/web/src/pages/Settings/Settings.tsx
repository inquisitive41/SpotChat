import { useState, useEffect } from 'react';
import axios from 'axios';
import { useAuthStore } from '../../store/auth.store.js';
import BackButton from '../../components/navigation/BackButton.js';
import { showAlert } from '../../telegram.js';
import {
  Settings as SettingsIcon,
  Eye,
  EyeOff,
  Compass,
  Trash2,
  Check,
  AlertTriangle,
  Clock,
  Bell,
} from 'lucide-react';

type Visibility = 'HIDDEN' | 'APPROXIMATE' | 'EXACT';

export default function Settings() {
  const { user, updateProfile } = useAuthStore();

  // Settings State
  const [visibility, setVisibility] = useState<Visibility>('HIDDEN');
  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [trackingInterval, setTrackingInterval] = useState(300); // 5 min default

  // Loader & Success flags
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Initialize values from logged in user profile
  useEffect(() => {
    if (user?.profile) {
      setVisibility(user.profile.locationVisibility as Visibility);
      setTrackingEnabled(user.profile.trackingEnabled ?? false);
      setTrackingInterval(user.profile.trackingInterval ?? 300);
    }
  }, [user]);

  const handleUpdateSetting = async (
    newVisibility: Visibility,
    newTracking: boolean,
    newInterval: number
  ) => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await axios.patch('/me/location-settings', {
        locationVisibility: newVisibility,
        trackingEnabled: newTracking,
        trackingInterval: newInterval,
      });

      updateProfile({
        locationVisibility: newVisibility,
        trackingEnabled: newTracking,
        trackingInterval: newInterval,
      });

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err) {
      console.error('Failed to save settings:', err);
      // Show the values that are really saved
      if (user?.profile) {
        setVisibility(user.profile.locationVisibility);
        setTrackingEnabled(user.profile.trackingEnabled);
        setTrackingInterval(user.profile.trackingInterval);
      }
      showAlert('Не удалось сохранить настройки. Попробуйте ещё раз.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleVisibilityChange = (value: Visibility) => {
    setVisibility(value);
    handleUpdateSetting(value, trackingEnabled, trackingInterval);
  };

  const handleTrackingToggle = () => {
    const nextVal = !trackingEnabled;
    setTrackingEnabled(nextVal);
    handleUpdateSetting(visibility, nextVal, trackingInterval);
  };

  const handleIntervalChange = (interval: number) => {
    setTrackingInterval(interval);
    handleUpdateSetting(visibility, trackingEnabled, interval);
  };

  const notifyMessages = user?.profile?.notifyMessages ?? true;
  const [isSavingNotify, setIsSavingNotify] = useState(false);

  const handleNotifyToggle = async () => {
    const next = !notifyMessages;
    setIsSavingNotify(true);
    updateProfile({ notifyMessages: next });
    try {
      await axios.patch('/profiles/me', { notifyMessages: next });
    } catch (err) {
      console.error('Failed to save notification setting:', err);
      updateProfile({ notifyMessages: !next });
      showAlert('Не удалось сохранить настройку. Попробуйте ещё раз.');
    } finally {
      setIsSavingNotify(false);
    }
  };

  const [testState, setTestState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const handleNotifyTest = async () => {
    setTestState('sending');
    try {
      const response = await axios.post('/telegram/notify-test');
      setTestState(response.data.data.queued ? 'sent' : 'failed');
    } catch {
      setTestState('failed');
    }
  };

  const handleDeleteHistory = async () => {
    setIsDeleting(true);
    try {
      await axios.delete('/me/location/history');
      setShowDeleteModal(false);
      showAlert('История ваших перемещений полностью стерта.');
    } catch (err) {
      console.error('Failed to wipe location history:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Top Header */}
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex justify-between items-center max-w-md mx-auto w-full">
        <div className="flex items-center space-x-2">
          <BackButton />
          <SettingsIcon className="text-tg-accent" size={22} />
          <h1 className="font-bold text-lg">Настройки приватности</h1>
        </div>
        {isSaving && <span className="text-xs text-tg-hint animate-pulse">Сохранение...</span>}
        {saveSuccess && <span className="text-xs text-emerald-500 font-medium">Сохранено</span>}
      </div>

      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-6 pb-24">
        {/* Section 1: Visibility Mode */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">Режим видимости на карте</h3>

          <div className="space-y-2">
            {/* Hidden Choice Card */}
            <div
              onClick={() => handleVisibilityChange('HIDDEN')}
              className={`p-4 rounded-2xl border cursor-pointer flex justify-between items-center transition-all duration-150 ${
                visibility === 'HIDDEN'
                  ? 'bg-tg-secondary-bg border-tg-link'
                  : 'bg-tg-bg border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25'
              }`}
            >
              <div className="flex space-x-3 items-center">
                <div className="p-2 rounded-xl bg-tg-bg text-tg-hint border border-tg-secondary-bg">
                  <EyeOff size={18} />
                </div>
                <div className="text-left">
                  <h4 className="font-bold text-sm">Скрыт от всех</h4>
                  <p className="text-[10px] text-tg-hint mt-0.5">Вы не отображаетесь на карте</p>
                </div>
              </div>
              {visibility === 'HIDDEN' && <Check size={18} className="text-tg-link" />}
            </div>

            {/* Approximate Choice Card */}
            <div
              onClick={() => handleVisibilityChange('APPROXIMATE')}
              className={`p-4 rounded-2xl border cursor-pointer flex justify-between items-center transition-all duration-150 ${
                visibility === 'APPROXIMATE'
                  ? 'bg-tg-secondary-bg border-tg-link'
                  : 'bg-tg-bg border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25'
              }`}
            >
              <div className="flex space-x-3 items-center">
                <div className="p-2 rounded-xl bg-tg-bg text-tg-accent border border-tg-secondary-bg">
                  <Compass size={18} />
                </div>
                <div className="text-left">
                  <h4 className="font-bold text-sm">Приблизительно</h4>
                  <p className="text-[10px] text-tg-hint mt-0.5">Координаты смещены на 500м (безопасно)</p>
                </div>
              </div>
              {visibility === 'APPROXIMATE' && <Check size={18} className="text-tg-link" />}
            </div>

            {/* Exact Choice Card */}
            <div
              onClick={() => handleVisibilityChange('EXACT')}
              className={`p-4 rounded-2xl border cursor-pointer flex justify-between items-center transition-all duration-150 ${
                visibility === 'EXACT'
                  ? 'bg-tg-secondary-bg border-tg-link'
                  : 'bg-tg-bg border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25'
              }`}
            >
              <div className="flex space-x-3 items-center">
                <div className="p-2 rounded-xl bg-tg-bg text-tg-accent border border-tg-secondary-bg">
                  <Eye size={18} />
                </div>
                <div className="text-left">
                  <h4 className="font-bold text-sm">Точное положение</h4>
                  <p className="text-[10px] text-tg-hint mt-0.5">Показывается ваша реальная позиция</p>
                </div>
              </div>
              {visibility === 'EXACT' && <Check size={18} className="text-tg-link" />}
            </div>
          </div>
        </div>

        {/* Chat notifications from the bot */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">Уведомления</h3>
          <div className="bg-tg-bg border border-tg-secondary-bg/60 rounded-3xl p-5">
            <div className="flex justify-between items-center space-x-3">
              <Bell size={20} className="text-tg-accent flex-shrink-0" />
              <div className="flex-1">
                <h4 className="font-bold text-sm">Новые сообщения в Telegram</h4>
                <p className="text-[10px] text-tg-hint mt-0.5">
                  Бот сообщит о новом сообщении или реакции, когда вы не в приложении. Текст сообщений не пересылается.
                </p>
              </div>
              <button
                onClick={handleNotifyToggle}
                disabled={isSavingNotify}
                className={`w-12 h-7 rounded-full flex items-center p-1 cursor-pointer transition-colors duration-250 flex-shrink-0 ${
                  notifyMessages ? 'bg-tg-button justify-end' : 'bg-tg-secondary-bg justify-start'
                }`}
              >
                <div className="w-5 h-5 rounded-full bg-tg-button-text shadow" />
              </button>
            </div>
            {notifyMessages && (
              <button
                onClick={handleNotifyTest}
                disabled={testState === 'sending'}
                className="mt-4 w-full py-2.5 rounded-xl bg-tg-secondary-bg text-tg-accent text-xs font-semibold disabled:opacity-50"
              >
                {testState === 'sending'
                  ? 'Отправка…'
                  : testState === 'sent'
                    ? 'Отправлено: проверьте чат с ботом'
                    : testState === 'failed'
                      ? 'Не удалось отправить. Попробуйте через минуту'
                      : 'Прислать тестовое уведомление'}
              </button>
            )}
          </div>
        </div>

        {/* Section 2: Opt-In Tracking */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">Периодический сбор (Tracking)</h3>

          <div className="bg-tg-bg border border-tg-secondary-bg/60 rounded-3xl p-5 space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <h4 className="font-bold text-sm">Фоновый сбор геопозиции</h4>
                <p className="text-[10px] text-tg-hint mt-0.5">Обновление координат в фоне при открытом приложении</p>
              </div>
              <button
                onClick={handleTrackingToggle}
                className={`w-12 h-7 rounded-full flex items-center p-1 cursor-pointer transition-colors duration-250 ${
                  trackingEnabled ? 'bg-tg-button justify-end' : 'bg-tg-secondary-bg justify-start'
                }`}
              >
                <div className="w-5 h-5 rounded-full bg-tg-button-text shadow" />
              </button>
            </div>

            {trackingEnabled && (
              <div className="pt-3 border-t border-tg-secondary-bg/40 space-y-3">
                <label className="text-xs font-bold text-tg-hint flex items-center space-x-1.5">
                  <Clock size={14} />
                  <span>Интервал обновления</span>
                </label>
                <div className="flex gap-2">
                  {[60, 300, 900].map((sec) => {
                    const label = sec === 60 ? '1 мин' : sec === 300 ? '5 мин' : '15 мин';
                    const active = trackingInterval === sec;
                    return (
                      <button
                        key={sec}
                        onClick={() => handleIntervalChange(sec)}
                        className={`flex-1 py-2 text-xs font-bold rounded-xl border transition-all ${
                          active
                            ? 'bg-tg-button border-tg-button text-tg-button-text'
                            : 'bg-tg-secondary-bg/50 border-transparent text-tg-hint'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Section 3: History Removal */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">История перемещений</h3>
          <div className="bg-tg-bg border border-tg-secondary-bg/60 rounded-3xl p-5 space-y-3">
            <p className="text-xs text-tg-hint leading-relaxed">
              Сервер хранит последние координаты для отображения вас на карте. Вы можете стереть всю историю гео-данных в любой момент.
            </p>
            <button
              onClick={() => setShowDeleteModal(true)}
              className="w-full py-3 bg-tg-destructive/10 text-tg-destructive border border-tg-destructive/20 rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 active:scale-95 transition-transform"
            >
              <Trash2 size={16} />
              <span>Удалить историю геолокаций</span>
            </button>
          </div>
        </div>
      </div>

      {/* CONFIRM DELETE MODAL DIALOG */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-sm bg-tg-bg rounded-3xl p-6 shadow-2xl border border-tg-secondary-bg space-y-4">
            <div className="flex space-x-2.5 items-center text-tg-destructive pb-2 border-b border-tg-secondary-bg">
              <AlertTriangle size={20} />
              <h3 className="font-bold text-base">Стереть гео-историю?</h3>
            </div>

            <p className="text-xs text-tg-hint leading-relaxed">
              Вы уверены, что хотите полностью стереть историю координат? Это действие необратимо, и вы временно исчезнете с радаров других пользователей.
            </p>

            <div className="flex space-x-2 pt-2">
              <button
                onClick={() => setShowDeleteModal(false)}
                className="btn-secondary py-2 text-xs flex-1"
                disabled={isDeleting}
              >
                Отмена
              </button>
              <button
                onClick={handleDeleteHistory}
                disabled={isDeleting}
                className="btn-primary bg-tg-destructive border-tg-destructive text-white py-2 text-xs flex-1"
              >
                {isDeleting ? 'Стирание...' : 'Да, удалить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
