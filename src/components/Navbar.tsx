import React, { useState } from 'react';
import { Plus, LogOut, User as UserIcon, ChevronDown, Sun, Moon } from 'lucide-react';
import { Profile } from '../types/unimous';

interface NavbarProps {
  currentUser: Profile | null;
  currentView: 'home' | 'myrooms';
  onNavigateView: (view: 'home' | 'myrooms') => void;
  onOpenAuth: (mode?: 'login' | 'signup') => void;
  onOpenCreateRoom: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
  onLogout?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  currentView,
  onNavigateView,
  onOpenAuth,
  onOpenCreateRoom,
  onOpenLegal,
  onLogout,
  theme,
  onToggleTheme,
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
    <header className="sticky top-0 z-40 w-full border-b border-[var(--line)] bg-[var(--paper)]/90 backdrop-blur-md transition-colors">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 sm:h-18 flex items-center justify-between">
        {/* Brand matching Screen 1 with curvy serif */}
        <div className="flex items-center gap-6 sm:gap-8">
          <button
            onClick={() => onNavigateView('home')}
            className="flex items-baseline gap-2 focus:outline-none group text-left rounded-lg p-1 transition-transform active:scale-[0.98]"
          >
            <span className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
              Unimous
            </span>
          </button>

          {/* Navigation Links: Features | How it works | About | My Rooms */}
          <nav className="hidden md:flex items-center gap-7 text-base font-medium text-[var(--muted)]">
            <button
              onClick={scrollToFeatures}
              className="hover:text-[var(--ink)] transition-colors py-1"
            >
              Features
            </button>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition-colors py-1"
            >
              How it works
            </button>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition-colors py-1"
            >
              About
            </button>
            {currentUser && (
              <button
                onClick={() => onNavigateView('myrooms')}
                className={`transition-colors font-semibold py-1 ${
                  currentView === 'myrooms'
                    ? 'text-[var(--accent)]'
                    : 'hover:text-[var(--ink)]'
                }`}
              >
                My Rooms
              </button>
            )}
          </nav>
        </div>

        {/* Right Section: Theme Toggle + Sign In / Get Started (or Create Room + User Menu) */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Functional Dark/Light Mode Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 sm:p-2.5 rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)] transition-all flex items-center justify-center cursor-pointer shadow-xs active:scale-95"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400 animate-fadeIn" />
            ) : (
              <Moon className="w-4 h-4 text-amber-700 animate-fadeIn" />
            )}
          </button>

          {!currentUser ? (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                onClick={() => onOpenAuth('login')}
                className="text-sm sm:text-base font-medium text-[var(--ink)] hover:text-[var(--accent)] transition px-3.5 py-2 rounded-lg hover:bg-[var(--surface)]"
              >
                Sign In
              </button>
              <button
                onClick={() => onOpenAuth('signup')}
                className="px-4 sm:px-5 py-2 sm:py-2.5 bg-[#E5B54F] text-[#12110D] font-semibold text-sm sm:text-base rounded-lg hover:bg-[#D4A33E] active:scale-[0.98] transition-all shadow-sm"
              >
                Get Started
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                onClick={onOpenCreateRoom}
                className="px-4 sm:px-5 py-2 sm:py-2.5 bg-[#E5B54F] text-[#12110D] font-semibold text-sm sm:text-base rounded-lg hover:bg-[#D4A33E] active:scale-[0.98] transition-all shadow-sm flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Create Room</span>
              </button>

              {/* User Dropdown / Sign Out */}
              <div className="relative">
                <button
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--line)] hover:bg-[var(--surface)] text-sm text-[var(--ink)] transition-colors"
                  title="Account menu"
                >
                  <div className="w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-xs font-mono">
                    <UserIcon className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </div>
                  <span className="hidden sm:inline font-mono text-xs max-w-[110px] truncate text-[var(--muted)]">
                    {currentUser.username ? `@${currentUser.username}` : currentUser.email.split('@')[0]}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--muted)]" />
                </button>

                {showUserMenu && (
                  <div className="absolute right-0 mt-2 w-56 bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-xl py-2 z-50 animate-fadeIn text-sm">
                    <div className="px-4 py-2.5 border-b border-[var(--line)]">
                      <p className="font-semibold text-[var(--ink)] truncate">
                        {currentUser.full_name || currentUser.display_name || 'Host Account'}
                      </p>
                      <p className="font-mono text-xs text-[var(--muted)] truncate">
                        {currentUser.email}
                      </p>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-[var(--paper)] border border-[var(--line)] font-mono text-[10px] text-[var(--accent)] font-semibold">
                          {currentUser.trust_tier}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--muted)]">
                          {currentUser.plan} Plan
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        onNavigateView('myrooms');
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[var(--paper)] text-[var(--ink)] flex items-center justify-between transition-colors"
                    >
                      <span className="font-medium">My Rooms</span>
                      <span className="font-mono text-xs text-[var(--muted)]">View</span>
                    </button>

                    {onLogout && (
                      <button
                        onClick={() => {
                          setShowUserMenu(false);
                          onLogout();
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-red-500/10 text-red-500 font-medium flex items-center gap-2 border-t border-[var(--line)] transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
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
