import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HomeView } from './components/HomeView';
import { RoomView } from './components/RoomView';
import { AuthModal } from './components/AuthModal';
import { CreateRoomModal } from './components/CreateRoomModal';
import { AdminView } from './components/AdminView';
import { AcceptanceTestModal } from './components/AcceptanceTestModal';
import { LegalModal } from './components/LegalModal';
import { unimousApi, getStoredToken } from './lib/api';
import { Profile, Room } from './types/unimous';

export default function App() {
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<string | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);

  // Modals
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showAcceptanceModal, setShowAcceptanceModal] = useState(false);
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

    // Check stored user session or auto-seed a default T1 user for smooth sandbox experience
    try {
      const me = await unimousApi.getMe();
      if (me.user) {
        setCurrentUser(me.user);
        setIsAdmin(me.isAdmin);
        setAdminRole(me.adminRole);
        return;
      }
    } catch {
      // no session
    }

    // Default to T1 Verified persona for instant exploration
    try {
      const devRes = await unimousApi.devSwitchUser('T1');
      setCurrentUser(devRes.profile);
      setIsAdmin(devRes.isAdmin);
      setAdminRole(devRes.adminRole);
    } catch {
      // fallback
    }
  };

  const handleJoinRoom = (publicCode: string) => {
    setActiveRoomCode(publicCode);
    window.history.pushState(null, '', `/r/${publicCode}`);
  };

  const handleBackToHome = () => {
    setActiveRoomCode(null);
    window.history.pushState(null, '', '/');
  };

  const handleRoomCreated = (room: Room) => {
    handleJoinRoom(room.public_code);
  };

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)] flex flex-col font-sans selection:bg-[var(--accent)] selection:text-[var(--accent-ink)]">
      {/* Navigation */}
      <Navbar
        currentUser={currentUser}
        isAdmin={isAdmin}
        adminRole={adminRole}
        onOpenAuth={() => setShowAuthModal(true)}
        onOpenCreateRoom={() => setShowCreateModal(true)}
        onOpenMyRooms={() => {
          handleBackToHome();
        }}
        onOpenAdmin={() => setShowAdminModal(true)}
        onOpenAcceptanceTests={() => setShowAcceptanceModal(true)}
        onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
        onNavigateHome={handleBackToHome}
        onUserChanged={(user, admin, role) => {
          setCurrentUser(user);
          setIsAdmin(admin);
          setAdminRole(role);
        }}
      />

      {/* Unverified Email Warning Banner (Phase 1) */}
      {currentUser && !currentUser.email_verified_at && (
        <div className="bg-[var(--surface)] border-b border-[var(--accent)] text-[var(--accent)] px-4 py-2.5 font-mono text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold uppercase">[Unverified Account - Tier T0]</span>
            <span>Check your email to verify. Unverified users cannot access protected endpoints or participate in rooms.</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowAuthModal(true)}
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
            onOpenAuth={() => setShowAuthModal(true)}
            onBackToHome={handleBackToHome}
          />
        ) : (
          <HomeView
            currentUser={currentUser}
            onJoinRoomByCode={handleJoinRoom}
            onOpenCreateRoom={() => setShowCreateModal(true)}
            onOpenAuth={() => setShowAuthModal(true)}
            onOpenAcceptanceTests={() => setShowAcceptanceModal(true)}
            onOpenLegal={(tab) => setLegalModalTab(tab || 'terms')}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--line)] bg-[var(--paper)] py-8 text-xs text-[var(--muted)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-baseline justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <span className="font-mono uppercase tracking-widest text-[11px] font-semibold text-[var(--ink)]">
              UNIMOUS
            </span>
            <span className="font-mono text-[11px]">
              № v1 • 24H EPHEMERAL ARCHITECTURE
            </span>
          </div>
          <div className="flex items-center gap-6 font-mono text-[11px]">
            <button
              onClick={() => setLegalModalTab('terms')}
              className="hover:text-[var(--ink)] transition underline underline-offset-4 decoration-[var(--line)]"
            >
              Terms of Service
            </button>
            <button
              onClick={() => setLegalModalTab('privacy')}
              className="hover:text-[var(--ink)] transition underline underline-offset-4 decoration-[var(--line)]"
            >
              Privacy & Retention
            </button>
            <button
              onClick={() => setLegalModalTab('safety')}
              className="hover:text-[var(--ink)] transition underline underline-offset-4 decoration-[var(--line)]"
            >
              Safety Rules
            </button>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthSuccess={(profile, admin, role) => {
          setCurrentUser(profile);
          setIsAdmin(admin);
          setAdminRole(role);
        }}
      />

      <CreateRoomModal
        isOpen={showCreateModal}
        currentUser={currentUser}
        onClose={() => setShowCreateModal(false)}
        onRoomCreated={handleRoomCreated}
        onOpenAuth={() => setShowAuthModal(true)}
      />

      {showAdminModal && (
        <AdminView
          adminRole={adminRole}
          onClose={() => setShowAdminModal(false)}
        />
      )}

      <AcceptanceTestModal
        isOpen={showAcceptanceModal}
        onClose={() => setShowAcceptanceModal(false)}
      />

      <LegalModal
        isOpen={legalModalTab !== null}
        initialTab={legalModalTab || 'terms'}
        onClose={() => setLegalModalTab(null)}
      />
    </div>
  );
}
