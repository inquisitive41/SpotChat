import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Map, Compass, MessageSquare, Heart, User } from 'lucide-react';
import { hapticTap } from '../../telegram.js';

export default function TabBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentPath = location.pathname;

  const tabs = [
    { name: 'Карта', path: '/map', icon: Map },
    { name: 'Поиск', path: '/discover', icon: Compass },
    { name: 'Чаты', path: '/chats', icon: MessageSquare },
    { name: 'Избранное', path: '/favorites', icon: Heart },
    { name: 'Профиль', path: '/profile', icon: User },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 z-30 bg-tg-bg border-t border-tg-secondary-bg px-2 pt-2 safe-footer max-w-md mx-auto w-full flex justify-around items-center shadow-lg">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        // Simple check if tab path matches current location path
        const isActive = currentPath === tab.path || (tab.path !== '/map' && currentPath.startsWith(tab.path));

        return (
          <button
            key={tab.path}
            onClick={() => {
              hapticTap();
              navigate(tab.path);
            }}
            className={`flex flex-col items-center space-y-1 py-1.5 px-3 rounded-2xl active:scale-95 transition-all duration-100 ${
              isActive ? 'text-tg-accent' : 'text-tg-hint hover:text-tg-text'
            }`}
          >
            <Icon size={20} className={isActive ? 'stroke-[2.5px]' : 'stroke-[2px]'} />
            <span className="text-[10px] font-bold tracking-tight">{tab.name}</span>
          </button>
        );
      })}
    </div>
  );
}
