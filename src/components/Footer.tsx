import React from 'react';
import { Lock, Shield, ArrowUpRight } from 'lucide-react';
import { Profile } from '../types/unimous';

interface FooterProps {
  currentUser: Profile | null;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
  onOpenCreateRoom: () => void;
  onNavigateView: (view: 'home' | 'myrooms') => void;
}

export const Footer: React.FC<FooterProps> = ({
  currentUser,
  isAdmin,
  onOpenAdmin,
  onOpenLegal,
  onOpenCreateRoom,
  onNavigateView,
}) => {
  return (
    <footer className="w-full border-t border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] mt-auto">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        {/* Main Footer Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-12">
          {/* Brand Column */}
          <div className="md:col-span-1 space-y-3">
            <button
              onClick={() => onNavigateView('home')}
              className="font-serif text-2xl font-bold tracking-tight text-[var(--ink)] hover:text-[#E5B54F] transition text-left"
            >
              UNIMOUS
            </button>
            <p className="text-xs text-[var(--muted)] leading-relaxed font-normal">
              Private, temporary, and anonymous chat rooms. Real human conversations with zero persistent identity footprint.
            </p>
            <div className="pt-1 flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-mono text-[11px] text-[var(--muted)]">Network Operational</span>
            </div>
          </div>

          {/* Product Links */}
          <div className="space-y-3">
            <h4 className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--ink)]">
              Product
            </h4>
            <ul className="space-y-2 text-xs text-[var(--muted)]">
              <li>
                <button
                  onClick={() => onNavigateView('home')}
                  className="hover:text-[var(--ink)] transition text-left"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  onClick={onOpenCreateRoom}
                  className="hover:text-[var(--ink)] transition text-left"
                >
                  Create a Room
                </button>
              </li>
              {currentUser && (
                <li>
                  <button
                    onClick={() => onNavigateView('myrooms')}
                    className="hover:text-[var(--ink)] transition text-left"
                  >
                    My Rooms
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Trust & Legal */}
          <div className="space-y-3">
            <h4 className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--ink)]">
              Trust & Safety
            </h4>
            <ul className="space-y-2 text-xs text-[var(--muted)]">
              <li>
                <button
                  onClick={() => onOpenLegal('terms')}
                  className="hover:text-[var(--ink)] transition text-left"
                >
                  Terms of Service
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenLegal('privacy')}
                  className="hover:text-[var(--ink)] transition text-left"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  onClick={() => onOpenLegal('safety')}
                  className="hover:text-[var(--ink)] transition text-left"
                >
                  Community Guidelines
                </button>
              </li>
            </ul>
          </div>

          {/* Platform Management / Administration */}
          <div className="space-y-3">
            <h4 className="font-mono text-xs uppercase tracking-wider font-semibold text-[var(--ink)]">
              Administration
            </h4>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Platform administration, room surveillance, and content moderation tools.
            </p>
            <div className="pt-1">
              <button
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--surface)] border border-[var(--line)] hover:border-[#E5B54F] hover:text-[#E5B54F] text-[var(--ink)] font-mono text-xs rounded transition group"
                title="Protected Admin Console"
              >
                <Lock className="w-3.5 h-3.5 text-[var(--muted)] group-hover:text-[#E5B54F] transition" />
                <span>Admin Dashboard</span>
                <ArrowUpRight className="w-3 h-3 text-[var(--muted)] group-hover:text-[#E5B54F] transition" />
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-[var(--line)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-[var(--muted)]">
          <div>
            &copy; {new Date().getFullYear()} UNIMOUS. All rights reserved.
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-[var(--ink)] transition"
            >
              Zero-Knowledge Privacy
            </button>
            <span>&bull;</span>
            <button
              onClick={() => onOpenLegal('terms')}
              className="hover:text-[var(--ink)] transition"
            >
              Ephemeral Security
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
