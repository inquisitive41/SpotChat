import { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/auth.store.js';
import { showConfirm } from '../../telegram.js';
import {
  User as UserIcon,
  Settings,
  Shield,
  Eye,
  EyeOff,
  LogOut,
  MapPin,
  Pencil, Globe, Radio } from 'lucide-react';
import { isWebHost } from '../../platform.js';

export default function ProfilePage() {
  const { user, updateProfile, logout } = useAuthStore();
  const navigate = useNavigate();
  const [isUpdating, setIsUpdating] = useState(false);

  const toggleProfileVisibility = async () => {
    if (!user?.profile || isUpdating) return;
    setIsUpdating(true);
    try {
      // Toggle isVisible boolean on backend via standard profile update PATCH /profiles/me
      const isVisible = !user.profile.isVisible;
      await axios.patch('/profiles/me', { isVisible });
      updateProfile({ isVisible });
    } catch (err) {
      console.error('Failed to toggle visibility:', err);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleLogout = async () => {
    if (await showConfirm('Вы действительно хотите выйти из аккаунта?')) {
      logout();
      navigate('/onboarding');
    }
  };

  if (!user) return null;

  const profile = user.profile;
  const location = [profile?.city, profile?.country].filter(Boolean).join(', ');
  const sections = [
    { title: 'Языки', items: profile?.languages ?? [] },
    { title: 'Цели общения', items: profile?.goals ?? [] },
    { title: 'Интересы', items: profile?.interests ?? [] },
  ].filter((section) => section.items.length > 0);
  const isIncomplete = !profile?.bio || !location || sections.length < 3;

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Header */}
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex justify-between items-center max-w-md mx-auto w-full">
        <div className="flex items-center space-x-2">
          <img src="/logo.png" alt="Logo" className="w-6 h-6 object-contain" />
          <h1 className="font-bold text-lg">Мой профиль</h1>
        </div>
        <button
          onClick={() => navigate('/settings')}
          className="p-2 rounded-xl bg-tg-secondary-bg text-tg-text active:scale-95 transition-transform"
        >
          <Settings size={20} />
        </button>
      </div>

      {/* Profile Details */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-6 pb-24">
        {/* User Card */}
        <div className="bg-tg-bg border border-tg-secondary-bg rounded-3xl p-5 flex flex-col items-center text-center space-y-4 shadow-sm">
          {/* Avatar bubble */}
          <div className="w-20 h-20 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg flex items-center justify-center">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              <UserIcon size={36} className="text-tg-hint" />
            )}
          </div>

          <div>
            <h2 className="font-bold text-lg">{user.profile?.displayName || user.firstName}</h2>
            {user.username && <p className="text-xs text-tg-hint">@{user.username}</p>}
          </div>

          {/* Location details */}
          {location && (
            <p className="text-xs text-tg-hint flex items-center space-x-1 justify-center">
              <MapPin size={12} className="text-tg-accent" />
              <span>{location}</span>
            </p>
          )}

          {isIncomplete && (
            <p className="text-xs text-tg-hint leading-relaxed">
              Расскажите о себе, чтобы вас было проще найти по языку, целям и интересам.
            </p>
          )}

          <button
            onClick={() => navigate('/profile/edit')}
            className="btn-primary py-3 text-sm flex items-center justify-center space-x-2"
          >
            <Pencil size={16} />
            <span>{isIncomplete ? 'Заполнить анкету' : 'Редактировать анкету'}</span>
          </button>
        </div>

        {/* Bio Section */}
        {user.profile?.bio && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">О себе</h3>
            <div className="bg-tg-bg border border-tg-secondary-bg/60 rounded-2xl p-4 text-xs leading-relaxed text-tg-text/90">
              {user.profile.bio}
            </div>
          </div>
        )}

        {/* Languages, goals and interests */}
        {sections.map((section) => (
          <div key={section.title} className="space-y-2">
            <h3 className="text-xs font-bold text-tg-hint uppercase tracking-wider px-1">{section.title}</h3>
            <div className="flex flex-wrap gap-2">
              {section.items.map((item) => (
                <span key={item.id} className="px-3 py-1.5 rounded-full bg-tg-secondary-bg text-xs font-medium">
                  {item.name}
                </span>
              ))}
            </div>
          </div>
        ))}

        {/* Visibility Card Switcher */}
        <button
          onClick={toggleProfileVisibility}
          disabled={isUpdating}
          className="w-full p-4 bg-tg-secondary-bg/50 border border-transparent rounded-2xl flex justify-between items-center active:scale-[0.99] transition-transform"
        >
          <div className="text-left flex space-x-3 items-center">
            <div className="p-2 rounded-xl bg-tg-bg text-tg-accent border border-tg-secondary-bg">
              {user.profile?.isVisible ? <Eye size={18} /> : <EyeOff size={18} />}
            </div>
            <div>
              <h4 className="font-bold text-sm">Отображать анкету в поиске</h4>
              <p className="text-[10px] text-tg-hint mt-0.5">
                {user.profile?.isVisible ? 'Ваш профиль виден другим пользователям' : 'Вы скрыты из поиска и радаров'}
              </p>
            </div>
          </div>
          <div
            className={`w-12 h-6 rounded-full flex items-center p-1 transition-colors ${
              user.profile?.isVisible ? 'bg-tg-button justify-end' : 'bg-tg-hint/30 justify-start'
            }`}
          >
            <div className="w-4 h-4 rounded-full bg-tg-bg shadow" />
          </div>
        </button>

        {/* Action settings links */}
        <div className="space-y-2">
          <button
            onClick={() => navigate('/live/host')}
            className="w-full p-4 bg-tg-bg border border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25 rounded-2xl flex items-center space-x-3 text-left transition-colors"
          >
            <div className="p-2 rounded-xl bg-red-600/10 text-red-600">
              <Radio size={18} />
            </div>
            <div className="flex-1">
              <h4 className="font-bold text-sm">Начать прямой эфир</h4>
              <p className="text-[10px] text-tg-hint mt-0.5">Видео с камеры для людей рядом</p>
            </div>
          </button>
          <button
            onClick={() => navigate('/settings')}
            className="w-full p-4 bg-tg-bg border border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25 rounded-2xl flex items-center space-x-3 text-left transition-colors"
          >
            <div className="p-2 rounded-xl bg-tg-secondary-bg text-tg-accent">
              <Shield size={18} />
            </div>
            <div className="flex-1">
              <h4 className="font-bold text-sm">Гео-приватность и трекинг</h4>
              <p className="text-[10px] text-tg-hint mt-0.5">Управление координатами и историей</p>
            </div>
          </button>
          {!isWebHost() && (
            <button
              onClick={() => navigate('/web-login')}
              className="w-full p-4 bg-tg-bg border border-tg-secondary-bg/60 hover:bg-tg-secondary-bg/25 rounded-2xl flex items-center space-x-3 text-left transition-colors"
            >
              <div className="p-2 rounded-xl bg-tg-secondary-bg text-tg-accent">
                <Globe size={18} />
              </div>
              <div className="flex-1">
                <h4 className="font-bold text-sm">Вход на сайте</h4>
                <p className="text-[10px] text-tg-hint mt-0.5">SpotChat в браузере: app.spotchat.uz</p>
              </div>
            </button>
          )}
        </div>

        {/* Logout Section */}
        <button
          onClick={handleLogout}
          className="w-full py-3.5 bg-tg-secondary-bg text-tg-destructive border border-transparent rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 active:scale-95 transition-transform"
        >
          <LogOut size={16} />
          <span>Выйти из сессии</span>
        </button>
      </div>
    </div>
  );
}
