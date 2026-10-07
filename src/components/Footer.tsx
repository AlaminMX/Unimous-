import React from 'react';
import { Lock, ArrowUpRight, Sun, Moon } from 'lucide-react';
import { Profile } from '../types/unimous';
import { PWAInstallButton } from './PWAInstallButton';
import logoImg from '../assets/images/unimous_logo.png';

interface FooterProps {
  currentUser: Profile | null;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
  onOpenCreateRoom: () => void;
  onNavigateView: (view: 'home' | 'myrooms') => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  currentUser,
  isAdmin,
  onOpenAdmin,
  onOpenLegal,
  onOpenCreateRoom,
  onNavigateView,
  theme,
  onToggleTheme,
}) => {
  return (
    <footer className="w-full border-t border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] mt-auto transition-colors">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14">
        {/* Main Footer Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-12">
          {/* Brand Column */}
          <div className="md:col-span-1 space-y-3.5">
            <button
              onClick={() => onNavigateView('home')}
              className="flex items-center gap-2.5 font-serif text-3xl font-medium tracking-tight text-[var(--ink)] hover:text-[#D4AF37] transition-colors text-left group"
            >
              <img
                src={logoImg}
                alt="Unimous Logo"
                className="w-8 h-8 object-contain rounded-xl shadow-xs group-hover:scale-105 transition-transform"
              />
              <span>Unimous</span>
            </button>
            <p className="text-sm text-[var(--muted)] leading-relaxed font-normal">
              Private, temporary, and anonymous chat rooms. Real human conversations with zero persistent identity footprint.
            </p>
            <div className="pt-1 flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-mono text-xs text-[var(--muted)]">Network Operational</span>
            </div>
            <div className="pt-2">
              <PWAInstallButton />
            </div>
          </div>

          {/* Product Links */}
          <div className="space-y-3">
            <h4 className="text-base font-semibold text-[var(--ink)]">
              Product
            </h4>
            <ul className="space-y-2.5 text-sm sm:text-base text-[var(--muted)]">
              <li>
                <button
                  onClick={() => onNavigateView('home')}
                  className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  onClick={onOpenCreateRoom}
                  className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                >
                  Create a Room
                </button>
              </li>
              {currentUser && (
                <li>
                  <button
                    onClick={() => onNavigateView('myrooms')}
                    className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                  >
                    My Rooms
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Trust & Legal */}
          <div className="space-y-3">
            <h4 className="text-base font-semibold text-[var(--ink)]">
              Trust & Safety
            </h4>
            <ul className="space-y-2.5 text-sm sm:text-base text-[var(--muted)]">
              <li>
                <button
                  onClick={() => onOpenLegal('terms')}
                  className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                >
                  Terms of Service
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenLegal('privacy')}
                  className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenLegal('safety')}
                  className="hover:text-[var(--ink)] transition-colors text-left py-0.5"
                >
                  Community Guidelines
                </button>
              </li>
            </ul>
          </div>

          {/* Platform Management & Theme Switcher */}
          <div className="space-y-3.5">
            <h4 className="text-base font-semibold text-[var(--ink)]">
              Preferences & Access
            </h4>
            <p className="text-sm text-[var(--muted)] leading-relaxed">
              Theme appearance and administrative moderation console.
            </p>
            <div className="pt-1 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--ink)] text-sm font-medium rounded-lg transition-all w-fit cursor-pointer active:scale-95"
                aria-label="Switch theme mode"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-400" />
                    <span>Switch to Light Mode</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-amber-700" />
                    <span>Switch to Dark Mode</span>
                  </>
                )}
              </button>

              <button
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[var(--surface)] border border-[var(--line)] hover:border-[#E5B54F] hover:text-[#E5B54F] text-[var(--ink)] font-mono text-xs rounded-lg transition-all group w-fit cursor-pointer active:scale-95"
                title="Protected Admin Console"
              >
                <Lock className="w-4 h-4 text-[var(--muted)] group-hover:text-[#E5B54F] transition-colors" />
                <span>Admin Dashboard</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--muted)] group-hover:text-[#E5B54F] transition-colors" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-[var(--line)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-[var(--muted)]">
          <div>
            &copy; {new Date().getFullYear()} Unimous. All rights reserved.
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-[var(--ink)] transition-colors"
            >
              Zero-Knowledge Privacy
            </button>
            <span>&bull;</span>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition-colors"
            >
              Ephemeral Security
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
