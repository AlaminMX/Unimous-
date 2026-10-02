import React, { useState } from 'react';
import { Plus, LogOut, User as UserIcon, Shield, ChevronDown } from 'lucide-react';
import { Profile } from '../types/unimous';

interface NavbarProps {
  currentUser: Profile | null;
  currentView: 'home' | 'myrooms';
  onNavigateView: (view: 'home' | 'myrooms') => void;
  onOpenAuth: (mode?: 'login' | 'signup') => void;
  onOpenCreateRoom: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
  onLogout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  currentView,
  onNavigateView,
  onOpenAuth,
  onOpenCreateRoom,
  onOpenLegal,
  onLogout,
}) => {
  const [showUserMenu, setShowUserMenu] = useState(false);

  const scrollToFeatures = () => {
    onNavigateView('home');
    setTimeout(() => {
      const el = document.getElementById('features');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--line)] bg-[var(--paper)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
        {/* Brand matching Screen 1 */}
        <div className="flex items-center gap-6 sm:gap-8">
          <button
            onClick={() => onNavigateView('home')}
            className="flex items-baseline gap-2 focus:outline-none group text-left"
          >
            <span className="font-serif text-2xl font-bold tracking-tight text-[var(--ink)]">
              Unimous
            </span>
          </button>

          {/* Navigation Links: Features | How it works | About | My Rooms */}
          <nav className="hidden md:flex items-center gap-6 text-xs text-[var(--muted)]">
            <button
              onClick={scrollToFeatures}
              className="hover:text-[var(--ink)] transition"
            >
              Features
            </button>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition"
            >
              How it works
            </button>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition"
            >
              About
            </button>
            {currentUser && (
              <button
                onClick={() => onNavigateView('myrooms')}
                className={`transition font-medium ${
                  currentView === 'myrooms'
                    ? 'text-[var(--accent)] font-semibold'
                    : 'hover:text-[var(--ink)]'
                }`}
              >
                My Rooms
              </button>
            )}
          </nav>
        </div>

        {/* Right Section: Sign In & Get Started (or Create Room + User Menu when logged in) */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {!currentUser ? (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                onClick={() => onOpenAuth('login')}
                className="text-xs font-medium text-[var(--ink)] hover:text-[var(--accent)] transition px-2 py-1.5"
              >
                Sign In
              </button>
              <button
                onClick={() => onOpenAuth('signup')}
                className="px-3.5 py-1.5 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] transition shadow-sm font-sans"
              >
                Get Started
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                onClick={onOpenCreateRoom}
                className="px-3 sm:px-3.5 py-1.5 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] transition shadow-sm flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Room</span>
              </button>

              {/* User Dropdown / Sign Out */}
              <div className="relative">
                <button
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-[3px] border border-[var(--line)] hover:bg-[var(--surface)] text-xs text-[var(--ink)] transition"
                  title="Account menu"
                >
                  <div className="w-5 h-5 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-[10px] font-mono">
                    <UserIcon className="w-3 h-3 text-[var(--muted)]" />
                  </div>
                  <span className="hidden sm:inline font-mono text-[11px] max-w-[100px] truncate text-[var(--muted)]">
                    {currentUser.username ? `@${currentUser.username}` : currentUser.email.split('@')[0]}
                  </span>
                  <ChevronDown className="w-3 h-3 text-[var(--muted)]" />
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] shadow-xl py-1.5 z-50 animate-fadeIn text-xs">
                    <div className="px-3 py-2 border-b border-[var(--line)]">
                      <p className="font-medium text-[var(--ink)] truncate">
                        {currentUser.full_name || currentUser.display_name || 'Host Account'}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--muted)] truncate">
                        {currentUser.email}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="px-1.5 py-0.5 rounded bg-[var(--paper)] border border-[var(--line)] font-mono text-[9px] text-[var(--accent)] font-semibold">
                          {currentUser.trust_tier}
                        </span>
                        <span className="font-mono text-[9px] text-[var(--muted)]">
                          {currentUser.plan} Plan
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        onNavigateView('myrooms');
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-[var(--paper)] text-[var(--ink)] flex items-center justify-between"
                    >
                      <span>My Rooms</span>
                      <span className="font-mono text-[10px] text-[var(--muted)]">View</span>
                    </button>

                    {onLogout && (
                      <button
                        onClick={() => {
                          setShowUserMenu(false);
                          onLogout();
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-red-500/10 text-red-500 flex items-center gap-2 border-t border-[var(--line)]"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
