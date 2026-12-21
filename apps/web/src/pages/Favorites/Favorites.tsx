import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useStartChat } from '../../hooks/useStartChat.js';
import { Heart, MessageCircle, MapPin, X, AlertCircle } from 'lucide-react';

interface FavoriteUser {
  id: number;
  username?: string;
  firstName: string;
  lastName?: string;
  avatarUrl?: string;
  displayName: string;
  bio?: string;
  country?: string;
  city?: string;
  locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
  latitude: number | null;
  longitude: number | null;
}

export default function Favorites() {
  const { startChat, isStartingChat } = useStartChat();
  const [favorites, setFavorites] = useState<FavoriteUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchFavorites = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await axios.get('/social/favorites');
      setFavorites(response.data.data);
    } catch (err) {
      console.error('Failed to load favorites list:', err);
      setError('Не удалось загрузить список избранного.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchFavorites();
  }, []);

  const handleRemoveFavorite = async (userId: number) => {
    try {
      await axios.post(`/social/favorites/${userId}`);
      // Filter out immediately in UI
      setFavorites(favorites.filter((f) => f.id !== userId));
    } catch (err) {
      console.error('Failed to remove user from favorites:', err);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Header */}
      <div className="sticky top-0 bg-tg-bg/95 backdrop-blur-md z-10 px-4 py-3.5 border-b border-tg-secondary-bg flex items-center space-x-2 max-w-md mx-auto w-full">
        <Heart className="text-tg-destructive fill-tg-destructive" size={22} />
        <h1 className="font-bold text-lg">Избранные собеседники</h1>
      </div>

      {/* Favorites List */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-4 pb-24">
        {isLoading ? (
          // Skeleton loaders
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div key={n} className="w-full bg-tg-secondary-bg/30 rounded-3xl p-5 border border-tg-secondary-bg animate-pulse h-32" />
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-tg-destructive font-medium">{error}</p>
            <button onClick={fetchFavorites} className="btn-primary py-2 px-6 max-w-xs mx-auto">
              Повторить запрос
            </button>
          </div>
        ) : favorites.length === 0 ? (
          // Empty state
          <div className="text-center py-20 space-y-4">
            <div className="text-tg-hint text-6xl">❤️</div>
            <h3 className="font-bold text-lg">Список избранного пуст</h3>
            <p className="text-xs text-tg-hint max-w-xs mx-auto leading-relaxed">
              Добавляйте интересных людей в избранное на интерактивной карте или в поиске, чтобы не потерять контакт с ними.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {favorites.map((fav) => (
              <div
                key={fav.id}
                className="bg-tg-bg border border-tg-secondary-bg rounded-3xl p-4 shadow-sm flex flex-col justify-between space-y-4"
              >
                <div className="flex justify-between items-start">
                  <div className="flex space-x-3.5">
                    <div className="w-12 h-12 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg flex-shrink-0">
                      {fav.avatarUrl ? (
                        <img src={fav.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-lg">
                          {fav.displayName[0]}
                        </div>
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-base flex items-center space-x-1.5">
                        <span>{fav.displayName}</span>
                        {fav.username && (
                          <span className="text-xs font-normal text-tg-hint">@{fav.username}</span>
                        )}
                      </h3>
                      <p className="text-xs text-tg-hint mt-0.5 flex items-center space-x-1">
                        <MapPin size={12} className="text-tg-hint opacity-70" />
                        <span>
                          {fav.city || fav.country ? `${fav.city || ''}, ${fav.country || ''}` : 'Местоположение не указано'}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Remove button */}
                  <button
                    onClick={() => handleRemoveFavorite(fav.id)}
                    className="p-1 rounded-full bg-tg-secondary-bg text-tg-hint active:scale-90 transition-transform"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Bio snippet */}
                {fav.bio && (
                  <p className="text-xs text-tg-text/90 line-clamp-2 leading-relaxed">
                    {fav.bio}
                  </p>
                )}

                {/* Action buttons footer */}
                <div className="flex space-x-2 border-t border-tg-secondary-bg/50 pt-3">
                  <button
                    onClick={() => startChat(fav.id)}
                    disabled={isStartingChat}
                    className="flex-1 py-2 rounded-xl disabled:opacity-50 bg-tg-button text-tg-button-text font-semibold text-xs flex items-center justify-center space-x-2 active:scale-95 transition-transform"
                  >
                    <MessageCircle size={14} />
                    <span>Написать</span>
                  </button>
                  <button className="px-3.5 py-2 rounded-xl bg-tg-secondary-bg text-tg-accent text-xs font-semibold active:scale-95 transition-transform">
                    Анкета
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
