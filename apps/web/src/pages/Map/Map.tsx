import { useEffect, useRef, useState } from 'react';
import { showAlert, showConfirm } from '../../telegram.js';
import axios from 'axios';
import VisibilityNotice from '../../components/profile/VisibilityNotice.js';
import { useStartChat } from '../../hooks/useStartChat.js';
import WaveBar from '../../components/chat/WaveBar.js';
import { LiveMapButton } from '../../components/live/LiveStrip.js';
import FilterButton from '../../components/filters/FilterButton.js';
import FilterDrawer from '../../components/filters/FilterDrawer.js';
import { toQueryParams, useFiltersStore } from '../../store/filters.store.js';
import { useLocationStore } from '../../store/location.store.js';
import { LeafletMapProvider } from '../../components/map/LeafletMapProvider.js';
import { DiscoveryUser, ViewportBounds } from '../../components/map/MapProvider.js';
import {
  MapPin,
  Compass,
  MessageCircle,
  X,
  Heart,
  Ban,
  ShieldAlert,
  AlertTriangle,
} from 'lucide-react';

export default function MapPage() {
  const { startChat, isStartingChat } = useStartChat();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapProviderRef = useRef<LeafletMapProvider | null>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const boundsRef = useRef<ViewportBounds | null>(null);
  const requestIdRef = useRef(0);

  // States
  const { languageId, goalId, onlineOnly } = useFiltersStore();
  const [showFilters, setShowFilters] = useState(false);
  const {
    coords,
    error: gpsError,
    isRequesting,
    isChecked,
    isBannerDismissed,
    requestPermission,
    refreshIfGranted,
    dismissBanner,
  } = useLocationStore();
  const [users, setUsers] = useState<DiscoveryUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<DiscoveryUser | null>(null);

  // Social Relations States
  const [favoritedIds, setFavoritedIds] = useState<Set<number>>(new Set());
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<'SPAM' | 'HARASSMENT' | 'FAKE_PROFILE' | 'SCAM' | 'INAPPROPRIATE_CONTENT' | 'OTHER'>('SPAM');
  const [reportComment, setReportComment] = useState('');
  const [isReporting, setIsReporting] = useState(false);

  // Fetch initial favorites on mount
  useEffect(() => {
    async function loadFavorites() {
      try {
        const response = await axios.get('/social/favorites');
        const ids = new Set<number>(response.data.data.map((f: any) => f.id));
        setFavoritedIds(ids);
      } catch (err) {
        console.error('Failed to load favorites in map:', err);
      }
    }
    loadFavorites();
  }, []);

  // Kept above the map setup: on mount there are no bounds yet, and the map itself does the first load
  useEffect(() => {
    loadUsers();
  }, [languageId, goalId, onlineOnly]);

  // Initialize Map Provider once on mount
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const provider = new LeafletMapProvider();
    mapProviderRef.current = provider;

    const defaultCenter: [number, number] = [55.7558, 37.6173];
    const defaultZoom = 12;

    provider.initialize(mapContainerRef.current, {
      center: defaultCenter,
      zoom: defaultZoom,
      onViewportChange: (bounds) => {
        handleViewportChange(bounds);
      },
      onMarkerClick: (clickedUser) => {
        setSelectedUser(clickedUser);
      },
    });

    return () => {
      provider.destroy();
      mapProviderRef.current = null;
    };
  }, []);

  // Update current user marker when GPS coordinates change
  useEffect(() => {
    if (coords && mapProviderRef.current) {
      const { latitude, longitude } = coords;
      mapProviderRef.current.updateCurrentUserMarker(latitude, longitude);
      mapProviderRef.current.setCenter(latitude, longitude);
    }
  }, [coords]);

  // Update users markers when the dynamic users list changes
  useEffect(() => {
    if (mapProviderRef.current) {
      mapProviderRef.current.updateUserMarkers(users);
    }
  }, [users]);

  const loadUsers = async () => {
    const bounds = boundsRef.current;
    if (!bounds) return;
    const requestId = ++requestIdRef.current;
    try {
      const response = await axios.get('/discovery/users', {
        params: {
          minLat: bounds.south,
          maxLat: bounds.north,
          minLng: bounds.west,
          maxLng: bounds.east,
          // Read here: the map keeps calling the handler created on the first render
          ...toQueryParams(useFiltersStore.getState()),
        },
      });
      // A slower answer to an earlier request must not replace a newer one
      if (requestId === requestIdRef.current) setUsers(response.data.data);
    } catch (err) {
      console.error('Failed to load discovery users:', err);
    }
  };

  // Viewport bounds change handler with 350ms debounce
  const handleViewportChange = (bounds: ViewportBounds) => {
    boundsRef.current = bounds;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(loadUsers, 350);
  };

  const handleCenterOnMe = () => {
    if (coords && mapProviderRef.current) {
      mapProviderRef.current.setCenter(coords.latitude, coords.longitude);
      refreshIfGranted();
    } else {
      requestPermission();
    }
  };

  const handleToggleFavorite = async () => {
    if (!selectedUser) return;

    try {
      const response = await axios.post(`/social/favorites/${selectedUser.id}`);
      const isFavorite = response.data.data.isFavorite;

      const nextIds = new Set(favoritedIds);
      if (isFavorite) {
        nextIds.add(selectedUser.id);
      } else {
        nextIds.delete(selectedUser.id);
      }
      setFavoritedIds(nextIds);
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
    }
  };

  const handleBlockUser = async () => {
    if (!selectedUser) return;

    const confirmBlock = await showConfirm(`Вы уверены, что хотите заблокировать ${selectedUser.displayName}?`);
    if (!confirmBlock) return;

    try {
      await axios.post(`/social/blocks/${selectedUser.id}`);
      // Remove blocked user marker and close sheet
      setUsers(users.filter((u) => u.id !== selectedUser.id));
      setSelectedUser(null);
      showAlert('Пользователь заблокирован');
    } catch (err) {
      console.error('Failed to block user:', err);
    }
  };

  const handleSendReport = async () => {
    if (!selectedUser) return;
    setIsReporting(true);
    try {
      await axios.post('/social/reports', {
        targetUserId: selectedUser.id,
        reason: reportReason,
        comment: reportComment || undefined,
      });
      setShowReportModal(false);
      setReportComment('');
      showAlert('Жалоба успешно отправлена. Модераторы проверят профиль.');
    } catch (err) {
      console.error('Failed to submit report:', err);
    } finally {
      setIsReporting(false);
    }
  };

  const isFavorited = selectedUser ? favoritedIds.has(selectedUser.id) : false;

  return (
    <div className="relative w-full h-screen overflow-hidden bg-tg-bg text-tg-text">
      {/* Map Element */}
      <div ref={mapContainerRef} className="w-full h-full z-0 absolute top-0 left-0" />

      {/* Top Floating Controls */}
      <div className="absolute safe-top-4 left-4 right-4 z-10 flex space-x-2 pointer-events-none">
        <div className="flex-1 bg-tg-bg pl-4 pr-2 py-1.5 rounded-2xl shadow-lg border border-tg-secondary-bg flex items-center justify-between pointer-events-auto">
          <div className="flex items-center space-x-2">
            <Compass className="text-tg-accent animate-spin-slow" size={20} />
            <span className="font-bold text-sm">SPOT CHAT</span>
          </div>
          <FilterButton onClick={() => setShowFilters(true)} />
        </div>
      </div>

      {/* GPS Opt-In Banner */}
      {isChecked && !isBannerDismissed && !coords ? (
        <div className="absolute safe-top-20 left-4 right-4 z-10 bg-tg-bg p-4 rounded-2xl shadow-xl border border-tg-secondary-bg space-y-3">
          <div className="flex items-start space-x-3">
            <div className="p-2 rounded-xl bg-tg-secondary-bg text-tg-accent">
              <MapPin size={20} />
            </div>
            <div className="flex-1">
              <h4 className="font-bold text-sm">Поделитесь геопозицией</h4>
              <p className="text-xs text-tg-hint mt-0.5">
                Это позволит видеть людей поблизости и общаться на карте.
              </p>
            </div>
            <button onClick={dismissBanner} className="text-tg-hint hover:text-tg-text">
              <X size={18} />
            </button>
          </div>
          {gpsError && <p className="text-xs text-tg-destructive px-1">{gpsError}</p>}
          <button onClick={requestPermission} disabled={isRequesting} className="btn-primary py-2 text-xs">
            {isRequesting ? 'Запрос прав...' : 'Разрешить геолокацию'}
          </button>
        </div>
      ) : (
        <div className="absolute safe-top-20 left-4 right-4 z-10">
          <VisibilityNotice />
        </div>
      )}

      {/* Bottom Right Float Action Buttons */}
      <div className="absolute left-4 safe-bottom-24 z-10">
        <LiveMapButton />
      </div>

      <div className="absolute right-4 safe-bottom-24 z-10 flex flex-col space-y-2">
        <button
          onClick={handleCenterOnMe}
          className="p-3.5 bg-tg-bg text-tg-accent rounded-full shadow-lg border border-tg-secondary-bg active:scale-95 transition-transform focus:outline-none"
        >
          <Compass size={24} />
        </button>
      </div>

      {/* Selected User Preview (Bottom Sheet Card) */}
      {selectedUser && (
        <div className="absolute safe-bottom-24 left-4 right-4 z-20 bg-tg-bg rounded-3xl p-5 shadow-2xl border border-tg-secondary-bg space-y-4 transition-all duration-300 animate-slide-up">
          {/* Card Header Profile preview */}
          <div className="flex justify-between items-start">
            <div className="flex space-x-3.5">
              <div className="w-14 h-14 rounded-full border border-tg-secondary-bg overflow-hidden bg-tg-secondary-bg flex-shrink-0">
                {selectedUser.avatarUrl ? (
                  <img src={selectedUser.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-tg-secondary-bg text-tg-accent font-bold text-lg">
                    {selectedUser.displayName[0]}
                  </div>
                )}
              </div>
              <div>
                <h3 className="font-bold text-base flex items-center space-x-1.5">
                  <span>{selectedUser.displayName}</span>
                  {selectedUser.username && (
                    <span className="text-xs font-normal text-tg-hint">@{selectedUser.username}</span>
                  )}
                </h3>
                <p className="text-xs text-tg-hint mt-0.5 flex items-center space-x-1">
                  <MapPin size={12} className="text-tg-hint opacity-70" />
                  <span>
                    {selectedUser.locationVisibility === 'APPROXIMATE'
                      ? 'Район поблизости'
                      : 'Точные координаты'}
                  </span>
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedUser(null)}
              className="p-1 rounded-full bg-tg-secondary-bg text-tg-hint active:scale-90 transition-transform"
            >
              <X size={18} />
            </button>
          </div>

          {/* User Bio */}
          {selectedUser.bio && (
            <p className="text-xs text-tg-text/90 bg-tg-secondary-bg/50 p-3 rounded-xl line-clamp-2 leading-relaxed">
              {selectedUser.bio}
            </p>
          )}

          {/* Quick reaction without opening the chat */}
          <WaveBar key={selectedUser.id} targetUserId={selectedUser.id} />

          {/* User Actions footer */}
          <div className="flex space-x-2 pt-1">
            <button
              onClick={() => startChat(selectedUser.id)}
              disabled={isStartingChat}
              className="flex-1 py-3 px-4 rounded-xl disabled:opacity-50 bg-tg-button text-tg-button-text font-semibold text-xs flex items-center justify-center space-x-2 active:scale-95 transition-transform"
            >
              <MessageCircle size={16} />
              <span>Написать</span>
            </button>
            
            {/* Toggle Favorite Heart Button */}
            <button
              onClick={handleToggleFavorite}
              className={`p-3 rounded-xl border font-semibold text-xs flex items-center justify-center active:scale-95 transition-transform ${
                isFavorited
                  ? 'bg-tg-destructive/10 border-tg-destructive text-tg-destructive'
                  : 'bg-tg-secondary-bg border-transparent text-tg-accent'
              }`}
            >
              <Heart size={18} className={isFavorited ? 'fill-tg-destructive' : ''} />
            </button>

            {/* Block Button */}
            <button
              onClick={handleBlockUser}
              className="p-3 rounded-xl bg-tg-secondary-bg text-tg-destructive border border-transparent active:scale-95 transition-transform"
              title="Заблокировать"
            >
              <Ban size={18} />
            </button>

            {/* Report Button */}
            <button
              onClick={() => setShowReportModal(true)}
              className="p-3 rounded-xl bg-tg-secondary-bg text-tg-hint border border-transparent active:scale-95 transition-transform"
              title="Пожаловаться"
            >
              <ShieldAlert size={18} />
            </button>
          </div>
        </div>
      )}

      {showFilters && <FilterDrawer onClose={() => setShowFilters(false)} />}

      {/* REPORT MODAL DIALOG */}
      {showReportModal && selectedUser && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-sm bg-tg-bg rounded-3xl p-6 shadow-2xl border border-tg-secondary-bg space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-tg-secondary-bg">
              <h3 className="font-bold text-base flex items-center space-x-2 text-tg-destructive">
                <AlertTriangle size={18} />
                <span>Пожаловаться</span>
              </h3>
              <button
                onClick={() => setShowReportModal(false)}
                className="text-tg-hint hover:text-tg-text"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-tg-hint">
              Вы отправляете жалобу на профиль <strong>{selectedUser.displayName}</strong>. Выберите причину:
            </p>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-tg-hint">Причина</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as any)}
                className="w-full px-3 py-2.5 bg-tg-secondary-bg text-tg-text rounded-xl border border-transparent focus:border-tg-link focus:outline-none text-xs font-medium"
              >
                <option value="SPAM">Спам / Реклама</option>
                <option value="HARASSMENT">Оскорбления / Преследование</option>
                <option value="FAKE_PROFILE">Фейковый аккаунт</option>
                <option value="SCAM">Мошенничество</option>
                <option value="INAPPROPRIATE_CONTENT">Неприемлемый контент</option>
                <option value="OTHER">Другое</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-tg-hint">Комментарий (мин. 3 символа)</label>
              <textarea
                value={reportComment}
                onChange={(e) => setReportComment(e.target.value)}
                placeholder="Опишите подробнее нарушение..."
                className="input-field h-24 text-xs resize-none"
              />
            </div>

            <div className="flex space-x-2 pt-2">
              <button
                onClick={() => setShowReportModal(false)}
                className="btn-secondary py-2 text-xs flex-1"
              >
                Отмена
              </button>
              <button
                onClick={handleSendReport}
                disabled={isReporting || reportComment.trim().length < 3}
                className="btn-primary py-2 text-xs flex-1"
              >
                {isReporting ? 'Отправка...' : 'Отправить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
