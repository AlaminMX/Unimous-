import React, { lazy, Suspense, useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HomeView } from './components/HomeView';
import { AuthModal } from './components/AuthModal';
import { CreateRoomModal } from './components/CreateRoomModal';
import { CreateRoomPromptModal } from './components/CreateRoomPromptModal';
import { RoomShareModal } from './components/RoomShareModal';
import { AdminAuthModal } from './components/AdminAuthModal';
import { LegalModal } from './components/LegalModal';
import { Footer } from './components/Footer';
import { PWAInstallPopup } from './components/PWAInstallPopup';
import { unimousApi, getAccessToken } from './lib/api';
import { Profile, Room } from './types/unimous';
import { Theme, getInitialTheme, applyTheme } from './lib/theme';

const RoomView = lazy(() => import('./components/RoomView').then(module => ({ default: module.RoomView })));
const AdminView = lazy(() => import('./components/AdminView').then(module => ({ default: module.AdminView })));
const MyRoomsView = lazy(() => import('./components/MyRoomsView').then(module => ({ default: module.MyRoomsView })));

export default function App() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<'home' | 'myrooms'>('home');
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  // Modals
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('signup');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreatePromptModal, setShowCreatePromptModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [createdRoomForShare, setCreatedRoomForShare] = useState<Room | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showAdminAuthModal, setShowAdminAuthModal] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<'terms' | 'privacy' | 'safety' | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  useEffect(() => {
    initApp();

    const handlePopState = () => {
      resolvePath();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeRoomCode, currentView]);

  // Lock window scroll when inside a room so top navbar & room header stay 100% fixed on mobile keyboard
  useEffect(() => {
    if (!activeRoomCode) return;
    const lockWindowScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener('scroll', lockWindowScroll, { passive: true });
    window.scrollTo(0, 0);
    return () => window.removeEventListener('scroll', lockWindowScroll);
  }, [activeRoomCode]);

  const resolvePath = () => {
    try {
      const path = window.location.pathname;
      if (path.startsWith('/room/')) {
        const raw = path.slice(6).split('/')[0].split('?')[0];
        const code = decodeURIComponent(raw).trim();
        if (code) {
          setActiveRoomCode(code);
          return;
        }
      }
      if (path.startsWith('/r/')) {
        const raw = path.slice(3).split('/')[0].split('?')[0];
        const code = decodeURIComponent(raw).trim();
        if (code) {
          setActiveRoomCode(code);
          return;
        }
      }
      if (path.startsWith('/rooms/')) {
        const raw = path.slice(7).split('/')[0].split('?')[0];
        const code = decodeURIComponent(raw).trim();
        if (code) {
          setActiveRoomCode(code);
          return;
        }
      }
    } catch {
      // ignore malformed URI
    }
    setActiveRoomCode(null);
  };

  const initApp = async () => {
    resolvePath();

    const token = getAccessToken();
    if (!token) return;

    try {
      const session = await unimousApi.getMe();
      if (getAccessToken() !== token) return;
      if (!session.user) {
        await unimousApi.logout();
        return;
      }
      setCurrentUser(session.user);
      setIsAdmin(session.isAdmin);
      setAdminRole(session.adminRole);
    } catch {
      // Keep the session available for the next reload after a temporary outage.
    }
  };

  const handleJoinRoom = (publicCode: string) => {
    setActiveRoomCode(publicCode);
    window.history.pushState(null, '', `/room/${publicCode}`);
  };

  const handleBackToHome = () => {
    setActiveRoomCode(null);
    setCurrentView('home');
    window.history.pushState(null, '', '/');
  };

  const handleBackToMyRooms = () => {
    setActiveRoomCode(null);
    setCurrentView('myrooms');
    window.history.pushState(null, '', '/');
  };

  const [pendingCreateAfterAuth, setPendingCreateAfterAuth] = useState(false);

  // Screen 4 Flow: Upon room creation, immediately show Room Link / Share modal
  const handleRoomCreated = (room: Room, inviteUrl: string) => {
    setShowCreateModal(false);
    setCreatedRoomForShare(room);
    setShowShareModal(true);
  };

  const handleOpenCreateRoom = () => {
    if (!currentUser) {
      setShowCreatePromptModal(true);
      return;
    }
    setShowCreateModal(true);
  };

  const handleOpenAuth = (mode: 'login' | 'signup' = 'signup') => {
    setAuthModalMode(mode);
    setShowAuthModal(true);
  };

  const handleLogout = async () => {
    await unimousApi.logout();
    setCurrentUser(null);
    setIsAdmin(false);
    setAdminRole(null);
    setCurrentView('home');
  };

  const handleOpenAdmin = () => {
    // If already verified as an admin, open the dashboard directly
    if (isAdmin && (adminRole === 'SUPER_ADMIN' || adminRole === 'MODERATOR')) {
      setShowAdminModal(true);
    } else {
      // Protected on frontend & backend: prompt for admin password
      setShowAdminAuthModal(true);
    }
  };

  // Track visual viewport height to keep top navbar & chat room fixed when mobile keyboard appears
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    if (!activeRoomCode) {
      setViewportHeight(null);
      return;
    }

    const handleViewportChange = () => {
      if (typeof window !== 'undefined') {
        const height = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        setViewportHeight(height);
        if (window.scrollY !== 0 || window.scrollX !== 0) {
          window.scrollTo(0, 0);
        }
        if (document.body.scrollTop !== 0) {
          document.body.scrollTop = 0;
        }
      }
    };

    handleViewportChange();

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleViewportChange);
      window.visualViewport.addEventListener('scroll', handleViewportChange);
    }
    window.addEventListener('resize', handleViewportChange);

    return () => {
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleViewportChange);
        window.visualViewport.removeEventListener('scroll', handleViewportChange);
      }
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [activeRoomCode]);

  return (
    <div
      style={activeRoomCode && viewportHeight ? { height: `${viewportHeight}px`, maxHeight: `${viewportHeight}px` } : undefined}
      className={`w-full max-w-full overflow-x-hidden bg-[var(--paper)] text-[var(--ink)] flex flex-col font-sans selection:bg-[var(--accent)] selection:text-[var(--accent-ink)] ${
        activeRoomCode ? 'fixed top-0 left-0 right-0 w-full overflow-hidden' : 'min-h-screen'
      }`}
    >
      <div className={activeRoomCode ? 'hidden sm:contents' : 'contents'}>
        <Navbar
          currentUser={currentUser}
          currentView={currentView}
          onNavigateView={(view) => {
            setActiveRoomCode(null);
            setCurrentView(view);
            window.history.pushState(null, '', '/');
          }}
          onOpenAuth={handleOpenAuth}
          onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      </div>

      {/* Main Container */}
      <main className="flex-1 flex flex-col w-full max-w-full min-w-0 min-h-0 overflow-x-hidden">
        <Suspense fallback={<p role="status" className="p-6 text-center text-sm text-[var(--muted)]">Loading…</p>}>
          {activeRoomCode ? (
            <RoomView
              key={activeRoomCode}
              publicCode={activeRoomCode}
              currentUser={currentUser}
              onOpenAuth={() => handleOpenAuth('signup')}
              onBackToHome={handleBackToHome}
              onBackToMyRooms={handleBackToMyRooms}
            />
          ) : currentView === 'myrooms' ? (
            <MyRoomsView
              currentUser={currentUser}
              onJoinRoom={handleJoinRoom}
              onOpenCreateRoom={handleOpenCreateRoom}
              onOpenShareModal={(room) => {
                setCreatedRoomForShare(room);
                setShowShareModal(true);
              }}
            />
          ) : (
            <HomeView
              currentUser={currentUser}
              onJoinRoomByCode={handleJoinRoom}
              onOpenCreateRoom={handleOpenCreateRoom}
              onRequestCreateRoom={handleOpenCreateRoom}
              onOpenAuth={() => handleOpenAuth('signup')}
              onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
            />
          )}
        </Suspense>
      </main>

      {/* Normal Site Footer - Excluded when inside active chat room */}
      {!activeRoomCode && (
        <Footer
          currentUser={currentUser}
          isAdmin={isAdmin}
          onOpenAdmin={handleOpenAdmin}
          onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
          onOpenCreateRoom={handleOpenCreateRoom}
          onNavigateView={(view) => {
            setActiveRoomCode(null);
            setCurrentView(view);
            window.history.pushState(null, '', '/');
          }}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      )}

      {/* Create Room Authorization Pop-up Modal */}
      <CreateRoomPromptModal
        isOpen={showCreatePromptModal}
        onClose={() => {
          setShowCreatePromptModal(false);
          setPendingCreateAfterAuth(false);
        }}
        onSignUp={() => {
          setShowCreatePromptModal(false);
          setPendingCreateAfterAuth(true);
          handleOpenAuth('signup');
        }}
        onSignIn={() => {
          setShowCreatePromptModal(false);
          setPendingCreateAfterAuth(true);
          handleOpenAuth('login');
        }}
      />

      {/* Screen 2: Authentication Modal (Sign Up / Log In) */}
      <AuthModal
        isOpen={showAuthModal}
        defaultMode={authModalMode}
        onClose={() => {
          setShowAuthModal(false);
          setPendingCreateAfterAuth(false);
        }}
        onAuthSuccess={(profile) => {
          setCurrentUser(profile);
          setShowAuthModal(false);
          if (pendingCreateAfterAuth) {
            setPendingCreateAfterAuth(false);
            setShowCreateModal(true);
          }
        }}
      />

      {/* Screen 3: Create Room Modal */}
      <CreateRoomModal
        isOpen={showCreateModal}
        currentUser={currentUser}
        onClose={() => setShowCreateModal(false)}
        onRoomCreated={handleRoomCreated}
        onOpenAuth={() => handleOpenAuth('signup')}
      />

      {/* Screen 4: Room Link / Share Modal ("Your room is ready!") */}
      <RoomShareModal
        isOpen={showShareModal}
        room={createdRoomForShare}
        onClose={() => setShowShareModal(false)}
        onEnterRoom={(code) => {
          setShowShareModal(false);
          handleJoinRoom(code);
        }}
      />

      {/* Admin Password Authentication Modal (Frontend & Backend Protected) */}
      <AdminAuthModal
        isOpen={showAdminAuthModal}
        onClose={() => setShowAdminAuthModal(false)}
        onSuccess={(adminProfile, role) => {
          setCurrentUser(adminProfile);
          setIsAdmin(true);
          setAdminRole(role);
          setShowAdminModal(true);
        }}
      />

      {/* Screen 11 & 12: Admin Dashboard & Moderator Console */}
      {showAdminModal && (
        <Suspense fallback={<p role="status" className="fixed bottom-4 right-4 z-50 rounded-lg bg-[var(--surface)] p-3 text-sm shadow-lg">Loading dashboard…</p>}>
          <AdminView
            onClose={() => setShowAdminModal(false)}
            adminRole={adminRole}
            onEnterRoom={(code) => {
              setShowAdminModal(false);
              handleJoinRoom(code);
            }}
          />
        </Suspense>
      )}

      {/* Legal & Safety Modal */}
      {legalModalTab && (
        <LegalModal
          isOpen={true}
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}

      {/* Friendly PWA Install Popup */}
      <PWAInstallPopup />
    </div>
  );
}
