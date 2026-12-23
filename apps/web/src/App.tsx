import React, { useEffect } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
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
import WebLogin from './pages/WebLogin/WebLogin.js';
import WebLoginApprove from './pages/WebLoginApprove/WebLoginApprove.js';
import { telegramStartParam } from './platform.js';
import LiveList from './pages/Live/LiveList.js';
import LiveHost from './pages/Live/LiveHost.js';
import LiveWatch from './pages/Live/LiveWatch.js';

/** A t.me/...?startapp=weblogin-CODE link opens the website sign-in confirmation. */
function StartParamRedirect({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (enabled && telegramStartParam().startsWith('weblogin-')) navigate('/web-login');
  }, [enabled, navigate]);
  return null;
}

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
  const { authenticate, isAuthenticated, isLoading, isOutsideTelegram, needsWebLogin, user } = useAuthStore();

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

  if (needsWebLogin && !isAuthenticated) {
    return <WebLogin />;
  }

  if (isOutsideTelegram) {
    return <OpenInTelegram />;
  }

  if (!isAuthenticated) {
    return <OpenInTelegram reason="failed" />;
  }

  // Determine if onboarding is required
  const needsOnboarding = !user?.profile;

  return (
    <Router>
      <StartParamRedirect enabled={!needsOnboarding} />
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
        <Route path="/live" element={!needsOnboarding ? <LiveList /> : <Navigate to="/onboarding" replace />} />
        <Route path="/live/host" element={!needsOnboarding ? <LiveHost /> : <Navigate to="/onboarding" replace />} />
        <Route path="/live/:id" element={!needsOnboarding ? <LiveWatch /> : <Navigate to="/onboarding" replace />} />
        <Route
          path="/web-login"
          element={!needsOnboarding ? <WebLoginApprove /> : <Navigate to="/onboarding" replace />}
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
