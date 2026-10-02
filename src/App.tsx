import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HomeView } from './components/HomeView';
import { MyRoomsView } from './components/MyRoomsView';
import { RoomView } from './components/RoomView';
import { AuthModal } from './components/AuthModal';
import { CreateRoomModal } from './components/CreateRoomModal';
import { CreateRoomPromptModal } from './components/CreateRoomPromptModal';
import { RoomShareModal } from './components/RoomShareModal';
import { AdminView } from './components/AdminView';
import { AdminAuthModal } from './components/AdminAuthModal';
import { LegalModal } from './components/LegalModal';
import { Footer } from './components/Footer';
import { unimousApi, getStoredToken } from './lib/api';
import { Profile, Room } from './types/unimous';

export default function App() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<'home' | 'myrooms'>('home');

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
    initApp();

    const handlePopState = () => {
      resolvePath();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const resolvePath = () => {
    const path = window.location.pathname;
    if (path.startsWith('/r/')) {
      const code = path.slice(3).split('/')[0].split('?')[0];
      if (code) {
        setActiveRoomCode(code);
        return;
      }
    }
    setActiveRoomCode(null);
  };

  const initApp = async () => {
    resolvePath();

    // Only restore session if user previously signed in (valid token in storage)
    const token = getStoredToken();
    if (token) {
      try {
        const me = await unimousApi.getMe();
        if (me.user) {
          setCurrentUser(me.user);
          setIsAdmin(me.isAdmin);
          setAdminRole(me.adminRole);
          return;
        }
      } catch {
        // invalid or expired token
      }
    }

    // Default to clean unauthenticated guest state
    setCurrentUser(null);
    setIsAdmin(false);
    setAdminRole(null);
  };

  const handleJoinRoom = (publicCode: string) => {
    setActiveRoomCode(publicCode);
    window.history.pushState(null, '', `/r/${publicCode}`);
  };

  const handleBackToHome = () => {
    setActiveRoomCode(null);
    setCurrentView('home');
    window.history.pushState(null, '', '/');
  };

  // Screen 4 Flow: Upon room creation, immediately show Room Link / Share modal
  const handleRoomCreated = (room: Room, inviteUrl: string) => {
    setShowCreateModal(false);
    setCreatedRoomForShare(room);
    setShowShareModal(true);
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

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)] flex flex-col font-sans selection:bg-[var(--accent)] selection:text-[var(--accent-ink)]">
      {/* Top Navbar */}
      <Navbar
        currentUser={currentUser}
        currentView={currentView}
        onNavigateView={(view) => {
          setActiveRoomCode(null);
          setCurrentView(view);
          window.history.pushState(null, '', '/');
        }}
        onOpenAuth={handleOpenAuth}
        onOpenCreateRoom={() => {
          if (currentUser) {
            setShowCreateModal(true);
          } else {
            setShowCreatePromptModal(true);
          }
        }}
        onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
        onLogout={handleLogout}
      />

      {/* Unverified Email Warning Banner */}
      {currentUser && !currentUser.email_verified_at && (
        <div className="bg-[var(--surface)] border-b border-[var(--accent)] text-[var(--accent)] px-4 py-2.5 font-mono text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold uppercase">[Unverified Account - Tier T0]</span>
            <span>Check your email to verify. Unverified users cannot access protected endpoints or participate in rooms.</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleOpenAuth('signup')}
              className="px-2.5 py-1 bg-[var(--accent)] text-[var(--accent-ink)] font-semibold uppercase text-[11px] rounded-[2px]"
            >
              Enter Code
            </button>
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 flex flex-col">
        {activeRoomCode ? (
          <RoomView
            publicCode={activeRoomCode}
            currentUser={currentUser}
            onOpenAuth={() => handleOpenAuth('signup')}
            onBackToHome={handleBackToHome}
          />
        ) : currentView === 'myrooms' ? (
          <MyRoomsView
            currentUser={currentUser}
            onJoinRoom={handleJoinRoom}
            onOpenCreateRoom={() => {
              if (currentUser) {
                setShowCreateModal(true);
              } else {
                setShowCreatePromptModal(true);
              }
            }}
            onOpenShareModal={(room) => {
              setCreatedRoomForShare(room);
              setShowShareModal(true);
            }}
          />
        ) : (
          <HomeView
            currentUser={currentUser}
            onJoinRoomByCode={handleJoinRoom}
            onOpenCreateRoom={() => setShowCreateModal(true)}
            onRequestCreateRoom={() => setShowCreatePromptModal(true)}
            onOpenAuth={() => handleOpenAuth('signup')}
            onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
          />
        )}
      </main>

      {/* Normal Site Footer */}
      <Footer
        currentUser={currentUser}
        isAdmin={isAdmin}
        onOpenAdmin={handleOpenAdmin}
        onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
        onOpenCreateRoom={() => {
          if (currentUser) {
            setShowCreateModal(true);
          } else {
            setShowCreatePromptModal(true);
          }
        }}
        onNavigateView={(view) => {
          setActiveRoomCode(null);
          setCurrentView(view);
          window.history.pushState(null, '', '/');
        }}
      />

      {/* Create Room Authorization Pop-up Modal */}
      <CreateRoomPromptModal
        isOpen={showCreatePromptModal}
        onClose={() => setShowCreatePromptModal(false)}
        onSignUp={() => {
          setShowCreatePromptModal(false);
          handleOpenAuth('signup');
        }}
        onSignIn={() => {
          setShowCreatePromptModal(false);
          handleOpenAuth('login');
        }}
      />

      {/* Screen 2: Authentication Modal (Sign Up / Log In) */}
      <AuthModal
        isOpen={showAuthModal}
        defaultMode={authModalMode}
        onClose={() => setShowAuthModal(false)}
        onAuthSuccess={(profile) => {
          setCurrentUser(profile);
          setShowAuthModal(false);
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
        <AdminView
          onClose={() => setShowAdminModal(false)}
          adminRole={adminRole}
        />
      )}

      {/* Legal & Safety Modal */}
      {legalModalTab && (
        <LegalModal
          isOpen={true}
          initialTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
        />
      )}
    </div>
  );
}
