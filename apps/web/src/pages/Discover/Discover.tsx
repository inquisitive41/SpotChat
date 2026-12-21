import React, { useState, useEffect } from 'react';
import axios from 'axios';
import VisibilityNotice from '../../components/profile/VisibilityNotice.js';
import { useStartChat } from '../../hooks/useStartChat.js';
import { useLocationStore } from '../../store/location.store.js';
import { useNativeBack } from '../../hooks/useNativeBack.js';
import { useAuthStore } from '../../store/auth.store.js';
import {
  Compass,
  MapPin,
  SlidersHorizontal,
  MessageCircle,
  Heart,
  X,
  Languages,
  Sparkles,
  Target,
  Check,
} from 'lucide-react';

interface NearbyUser {
  id: number;
  username?: string;
  displayName: string;
  bio?: string;
  birthDate?: string;
  country?: string;
  city?: string;
  avatarUrl?: string;
  latitude: number;
  longitude: number;
  locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
  distance: number;
  isOnline: boolean;
  score: number;
  languages: { id: number; name: string }[];
  interests: { id: number; name: string }[];
  goals: { id: number; name: string }[];
}

interface CatalogItem {
  id: number;
  name: string;
}

export default function Discover() {
  const { startChat, isStartingChat } = useStartChat();
  const { coords, error: gpsError, isChecked, requestPermission } = useLocationStore();
  const { user: currentUser } = useAuthStore();

  // Search Results State
  const [nearbyUsers, setNearbyUsers] = useState<NearbyUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters State
  const [showFilters, setShowFilters] = useState(false);
  useNativeBack(showFilters ? () => setShowFilters(false) : null);
  const [radius, setRadius] = useState<number>(10);
  const [selectedLanguageId, setSelectedLanguageId] = useState<number | null>(null);
  const [selectedGoalId, setSelectedGoalId] = useState<number | null>(null);
  const [selectedInterestId, setSelectedInterestId] = useState<number | null>(null);
  const [onlineOnly, setOnlineOnly] = useState<boolean>(false);

  // Catalogs for filters
  const [languages, setLanguages] = useState<CatalogItem[]>([]);
  const [goals, setGoals] = useState<CatalogItem[]>([]);
  const [interests, setInterests] = useState<CatalogItem[]>([]);

  // Load catalogs on mount
  useEffect(() => {
    async function loadCatalogs() {
      try {
        const [langRes, goalRes, intRes] = await Promise.all([
          axios.get('/profiles/languages'),
          axios.get('/profiles/goals'),
          axios.get('/profiles/interests'),
        ]);
        setLanguages(langRes.data.data);
        setGoals(goalRes.data.data);
        setInterests(intRes.data.data);
      } catch (err) {
        console.error('Failed to load filter catalogs:', err);
      }
    }
    loadCatalogs();
  }, []);

  // Fetch nearby users when coordinates or filters change
  const fetchNearbyUsers = async () => {
    // If we don't have GPS coordinates yet, default to Moscow center for testing/viewing
    const lat = coords?.latitude ?? 55.7558;
    const lng = coords?.longitude ?? 37.6173;

    setIsLoading(true);
    setError(null);
    try {
      const response = await axios.get('/discovery/nearby', {
        params: {
          latitude: lat,
          longitude: lng,
          radius,
          languageId: selectedLanguageId || undefined,
          goalId: selectedGoalId || undefined,
          interestId: selectedInterestId || undefined,
          onlineOnly,
          limit: 30,
        },
      });
      setNearbyUsers(response.data.data);
    } catch (err: any) {
      console.error('Failed to load nearby users:', err);
      setError('Не удалось загрузить список пользователей.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchNearbyUsers();
  }, [coords, radius, selectedLanguageId, selectedGoalId, selectedInterestId, onlineOnly]);

  const handleResetFilters = () => {
    setRadius(10);
    setSelectedLanguageId(null);
    setSelectedGoalId(null);
    setSelectedInterestId(null);
    setOnlineOnly(false);
  };

  // Check what the current user has in common with a candidate to highlight chips
  const myLangs = currentUser?.profile?.languages?.map((l: any) => l.id) || [];
  const myGoals = currentUser?.profile?.goals?.map((g: any) => g.id) || [];
  const myInterests = currentUser?.profile?.interests?.map((i: any) => i.id) || [];

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      {/* Sticky Top Header */}
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex justify-between items-center max-w-md mx-auto w-full">
        <div className="flex items-center space-x-2">
          <Compass className="text-tg-accent animate-spin-slow" size={22} />
          <h1 className="font-bold text-lg">Поиск людей</h1>
        </div>
        <button
          onClick={() => setShowFilters(true)}
          className="p-2 rounded-xl bg-tg-secondary-bg text-tg-text active:scale-95 transition-transform"
        >
          <SlidersHorizontal size={20} />
        </button>
      </div>

      {/* Main List Wrapper */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 py-6 space-y-5 pb-24">
        <VisibilityNotice />

        {/* GPS Permission banner if location is missing */}
        {isChecked && !coords && (
          <div className="bg-tg-secondary-bg/50 p-4 rounded-2xl flex items-start space-x-3 text-sm">
            <MapPin className="text-tg-accent flex-shrink-0" size={20} />
            <div className="flex-1 space-y-2">
              <p className="text-xs text-tg-hint leading-relaxed">
                Для более точного поиска по расстоянию разрешите доступ к вашей геопозиции. Сейчас показаны результаты относительно центра города.
              </p>
              <button onClick={requestPermission} className="text-xs text-tg-link font-bold active:opacity-75">
                Поделиться геопозицией →
              </button>
              {gpsError && <p className="text-xs text-tg-destructive">{gpsError}</p>}
            </div>
          </div>
        )}

        {isLoading ? (
          // Skeleton loading state
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="w-full bg-tg-secondary-bg/30 border border-tg-secondary-bg rounded-3xl p-5 animate-pulse space-y-4">
                <div className="flex space-x-3">
                  <div className="w-14 h-14 rounded-full bg-tg-secondary-bg" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-4 bg-tg-secondary-bg rounded w-3/4" />
                    <div className="h-3 bg-tg-secondary-bg rounded w-1/2" />
                  </div>
                </div>
                <div className="h-10 bg-tg-secondary-bg rounded-xl" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-tg-destructive font-medium">{error}</p>
            <button onClick={fetchNearbyUsers} className="btn-primary py-2 px-6 max-w-xs mx-auto">
              Попробовать снова
            </button>
          </div>
        ) : nearbyUsers.length === 0 ? (
          // Empty State
          <div className="text-center py-16 space-y-4">
            <div className="text-tg-hint text-5xl">🔍</div>
            <h3 className="font-bold text-lg">Никого не найдено</h3>
            <p className="text-xs text-tg-hint max-w-xs mx-auto">
              Попробуйте увеличить радиус поиска или изменить фильтры интересов и целей общения.
            </p>
            <button onClick={handleResetFilters} className="btn-secondary py-2.5 px-6 max-w-xs mx-auto text-xs">
              Сбросить фильтры
            </button>
          </div>
        ) : (
          // Scored Cards List
          <div className="space-y-4">
            {nearbyUsers.map((candidate) => {
              // Convert distance to standard human strings
              const km = candidate.distance / 1000;
              const distanceText =
                candidate.locationVisibility === 'APPROXIMATE'
                  ? `~${Math.round(km)} км от вас`
                  : `${km.toFixed(1)} км от вас`;

              return (
                <div
                  key={candidate.id}
                  className="bg-tg-bg border border-tg-secondary-bg rounded-3xl p-5 shadow-sm space-y-4 flex flex-col justify-between"
                >
                  {/* Card Header */}
                  <div className="flex justify-between items-start">
                    <div className="flex space-x-3.5">
                      <div className="relative">
                        <div className="w-14 h-14 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg">
                          {candidate.avatarUrl ? (
                            <img src={candidate.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-lg">
                              {candidate.displayName[0]}
                            </div>
                          )}
                        </div>
                        {/* Online Indicator Badge */}
                        {candidate.isOnline && (
                          <div className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 border-2 border-tg-bg rounded-full" />
                        )}
                      </div>
                      <div>
                        <h3 className="font-bold text-base flex items-center space-x-1.5">
                          <span>{candidate.displayName}</span>
                          {candidate.username && (
                            <span className="text-xs font-normal text-tg-hint">@{candidate.username}</span>
                          )}
                        </h3>
                        <p className="text-xs text-tg-hint mt-0.5 flex items-center space-x-1">
                          <MapPin size={12} className="text-tg-hint opacity-70" />
                          <span>{distanceText}</span>
                        </p>
                      </div>
                    </div>

                    {/* Match Score Badge */}
                    <div className="px-2.5 py-1 bg-tg-secondary-bg text-tg-accent text-xs font-bold rounded-full border border-tg-accent/10">
                      {candidate.score}%
                    </div>
                  </div>

                  {/* Bio */}
                  {candidate.bio && (
                    <p className="text-xs text-tg-text/90 leading-relaxed line-clamp-3">
                      {candidate.bio}
                    </p>
                  )}

                  {/* Highlighted Common parameter tags */}
                  <div className="space-y-2">
                    {/* Goals */}
                    {candidate.goals.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <Target size={12} className="text-tg-hint" />
                        {candidate.goals.map((g) => (
                          <span
                            key={g.id}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              myGoals.includes(g.id)
                                ? 'bg-tg-button/15 text-tg-accent border border-tg-link/25'
                                : 'bg-tg-secondary-bg text-tg-hint'
                            }`}
                          >
                            {g.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Languages */}
                    {candidate.languages.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <Languages size={12} className="text-tg-hint" />
                        {candidate.languages.map((l) => (
                          <span
                            key={l.id}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              myLangs.includes(l.id)
                                ? 'bg-tg-button/15 text-tg-accent border border-tg-link/25'
                                : 'bg-tg-secondary-bg text-tg-hint'
                            }`}
                          >
                            {l.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Interests */}
                    {candidate.interests.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 items-center">
                        <Sparkles size={12} className="text-tg-hint" />
                        {candidate.interests.map((i) => (
                          <span
                            key={i.id}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              myInterests.includes(i.id)
                                ? 'bg-tg-button/15 text-tg-accent border border-tg-link/25'
                                : 'bg-tg-secondary-bg text-tg-hint'
                            }`}
                          >
                            #{i.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Actions Row */}
                  <div className="flex space-x-2 pt-2 border-t border-tg-secondary-bg/50">
                    <button
                      onClick={() => startChat(candidate.id)}
                      disabled={isStartingChat}
                      className="flex-1 py-2.5 px-4 rounded-xl disabled:opacity-50 bg-tg-button text-tg-button-text font-semibold text-xs flex items-center justify-center space-x-2 active:scale-95 transition-transform"
                    >
                      <MessageCircle size={14} />
                      <span>Написать</span>
                    </button>
                    <button className="py-2.5 px-4 rounded-xl bg-tg-secondary-bg text-tg-accent font-semibold text-xs flex items-center justify-center active:scale-95 transition-transform">
                      <Heart size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* FILTER DRAWER SIDEBAR MODAL */}
      {showFilters && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-sm z-40 flex justify-end">
          {/* Backdrop click close */}
          <div className="absolute inset-0 z-0" onClick={() => setShowFilters(false)} />

          {/* Drawer Body container */}
          <div className="relative z-10 w-full max-w-sm bg-tg-bg h-full flex flex-col justify-between px-6 safe-page shadow-2xl overflow-y-auto">
            <div className="space-y-6">
              <div className="flex justify-between items-center pb-2 border-b border-tg-secondary-bg">
                <h2 className="font-bold text-lg flex items-center space-x-2">
                  <SlidersHorizontal size={18} />
                  <span>Фильтры</span>
                </h2>
                <button
                  onClick={() => setShowFilters(false)}
                  className="p-1.5 rounded-full bg-tg-secondary-bg text-tg-hint active:scale-90"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Radius Filter */}
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-semibold text-tg-hint px-1">
                  <span>Радиус поиска</span>
                  <span className="text-tg-accent font-bold">{radius} км</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="100"
                  value={radius}
                  onChange={(e) => setRadius(parseInt(e.target.value))}
                  className="w-full h-1.5 bg-tg-secondary-bg rounded-lg appearance-none cursor-pointer accent-tg-button"
                />
              </div>

              {/* Online Only toggle */}
              <button
                onClick={() => setOnlineOnly(!onlineOnly)}
                className="w-full p-4 bg-tg-secondary-bg/50 border border-transparent rounded-2xl flex justify-between items-center active:scale-[0.99] transition-transform"
              >
                <div className="text-left">
                  <h4 className="font-semibold text-xs text-tg-text">Только в сети</h4>
                  <p className="text-[10px] text-tg-hint mt-0.5">Показывать активных участников</p>
                </div>
                <div
                  className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all ${
                    onlineOnly ? 'bg-tg-button border-tg-button text-tg-button-text' : 'border-tg-hint/40'
                  }`}
                >
                  {onlineOnly && <Check size={14} />}
                </div>
              </button>

              {/* Languages select */}
              <div className="space-y-2.5">
                <label className="text-xs font-bold text-tg-hint px-1 flex items-center space-x-1">
                  <Languages size={14} />
                  <span>По языку</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {languages.map((l) => {
                    const isSelected = selectedLanguageId === l.id;
                    return (
                      <button
                        key={l.id}
                        onClick={() => setSelectedLanguageId(isSelected ? null : l.id)}
                        className={`px-3 py-1.5 rounded-full border text-xs font-semibold active:scale-95 transition-all ${
                          isSelected
                            ? 'bg-tg-button border-tg-button text-tg-button-text shadow-sm shadow-tg-button/25'
                            : 'bg-tg-secondary-bg border-transparent text-tg-text'
                        }`}
                      >
                        {l.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Communication goals select */}
              <div className="space-y-2.5">
                <label className="text-xs font-bold text-tg-hint px-1 flex items-center space-x-1">
                  <Target size={14} />
                  <span>По целям</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {goals.map((g) => {
                    const isSelected = selectedGoalId === g.id;
                    return (
                      <button
                        key={g.id}
                        onClick={() => setSelectedGoalId(isSelected ? null : g.id)}
                        className={`px-3 py-1.5 rounded-full border text-xs font-semibold active:scale-95 transition-all ${
                          isSelected
                            ? 'bg-tg-button border-tg-button text-tg-button-text shadow-sm shadow-tg-button/25'
                            : 'bg-tg-secondary-bg border-transparent text-tg-text'
                        }`}
                      >
                        {g.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Footer buttons */}
            <div className="flex space-x-3 pt-6 border-t border-tg-secondary-bg mt-8">
              <button onClick={handleResetFilters} className="btn-secondary py-2.5 text-xs">
                Сбросить
              </button>
              <button onClick={() => setShowFilters(false)} className="btn-primary py-2.5 text-xs">
                Применить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
