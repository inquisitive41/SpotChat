import React, { useEffect } from 'react';
import { HashRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/auth.store.js';
import { useLocationStore } from './store/location.store.js';
import Onboarding from './pages/Onboarding/Onboarding.js';
import MapPlaceholder from './pages/Map/Map.js';
import Discover from './pages/Discover/Discover.js';
import Favorites from './pages/Favorites/Favorites.js';
import Chats from './pages/Chats/Chats.js';
import Chat from './pages/Chat/Chat.js';
import Settings from './pages/Settings/Settings.js';
import ProfilePage from './pages/Profile/Profile.js';
import EditProfile from './pages/EditProfile/EditProfile.js';
import { usePresence } from './hooks/usePresence.js';
import TabBar from './components/navigation/TabBar.js';
import OpenInTelegram from './pages/OpenInTelegram/OpenInTelegram.js';

// Layout wrapper for authenticated pages that should display the bottom navigation bar
function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen flex flex-col">
      <div className="flex-1">
        {children}
      </div>
      <TabBar />
    </div>
  );
}

export default function App() {
  const { authenticate, isAuthenticated, isLoading, isOutsideTelegram, user } = useAuthStore();

  useEffect(() => {
    // Authenticate user via Telegram initData on app start
    authenticate();
  }, [authenticate]);

  usePresence(isAuthenticated);

  useEffect(() => {
    // Access granted on an earlier launch is reused without asking again
    if (isAuthenticated) useLocationStore.getState().refreshIfGranted();
  }, [isAuthenticated]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-tg-bg text-tg-text">
        <img src="/logo.png" alt="Logo" className="w-16 h-16 object-contain mb-6 animate-pulse shadow-sm" />
        <div className="w-8 h-8 rounded-full border-4 border-tg-button/20 border-t-tg-button animate-spin mb-4" />
        <p className="text-sm font-semibold text-tg-hint">Загрузка SPOT CHAT...</p>
      </div>
    );
  }

  if (isOutsideTelegram) {
    return <OpenInTelegram />;
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-tg-bg text-tg-text text-center">
        <img src="/logo.png" alt="Logo" className="w-16 h-16 object-contain mb-6 grayscale opacity-40" />
        <div className="text-tg-destructive text-4xl mb-4 font-bold">⚠️</div>
        <h1 className="text-xl font-bold mb-2">Ошибка авторизации</h1>
        <p className="text-sm text-tg-hint max-w-xs mx-auto">
          Не удалось авторизоваться через Telegram Web App. Пожалуйста, запустите приложение внутри Telegram.
        </p>
      </div>
    );
  }

  // Determine if onboarding is required
  const needsOnboarding = !user?.profile;

  return (
    <Router>
      <Routes>
        <Route
          path="/onboarding"
          element={
            needsOnboarding ? <Onboarding /> : <Navigate to="/map" replace />
          }
        />
        
        {/* Main persistent TabBar routes */}
        <Route
          path="/map"
          element={
            !needsOnboarding ? (
              <AuthenticatedLayout>
                <MapPlaceholder />
              </AuthenticatedLayout>
            ) : (
              <Navigate to="/onboarding" replace />
            )
          }
        />
        <Route
          path="/discover"
          element={
            !needsOnboarding ? (
              <AuthenticatedLayout>
                <Discover />
              </AuthenticatedLayout>
            ) : (
              <Navigate to="/onboarding" replace />
            )
          }
        />
        <Route
          path="/favorites"
          element={
            !needsOnboarding ? (
              <AuthenticatedLayout>
                <Favorites />
              </AuthenticatedLayout>
            ) : (
              <Navigate to="/onboarding" replace />
            )
          }
        />
        <Route
          path="/chats"
          element={
            !needsOnboarding ? (
              <AuthenticatedLayout>
                <Chats />
              </AuthenticatedLayout>
            ) : (
              <Navigate to="/onboarding" replace />
            )
          }
        />
        <Route
          path="/profile"
          element={
            !needsOnboarding ? (
              <AuthenticatedLayout>
                <ProfilePage />
              </AuthenticatedLayout>
            ) : (
              <Navigate to="/onboarding" replace />
            )
          }
        />

        {/* Standalone pages (no TabBar) */}
        <Route
          path="/profile/edit"
          element={
            !needsOnboarding ? <EditProfile /> : <Navigate to="/onboarding" replace />
          }
        />
        <Route
          path="/chats/:id"
          element={
            !needsOnboarding ? <Chat /> : <Navigate to="/onboarding" replace />
          }
        />
        <Route
          path="/settings"
          element={
            !needsOnboarding ? <Settings /> : <Navigate to="/onboarding" replace />
          }
        />

        {/* Fallback routing */}
        <Route
          path="*"
          element={<Navigate to={needsOnboarding ? '/onboarding' : '/map'} replace />}
        />
      </Routes>
    </Router>
  );
}
