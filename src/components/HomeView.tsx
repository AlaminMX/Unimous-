import React, { useState } from 'react';
import {
  ArrowRight,
  Lock,
  Clock,
  EyeOff,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { Profile } from '../types/unimous';
import { PWAInstallButton } from './PWAInstallButton';
import heroImage from '../assets/images/neutral_hero_bg.webp';

interface HomeViewProps {
  currentUser: Profile | null;
  onJoinRoomByCode: (code: string) => void;
  onOpenCreateRoom: () => void;
  onRequestCreateRoom?: () => void;
  onOpenAuth: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  currentUser,
  onJoinRoomByCode,
  onOpenCreateRoom,
  onRequestCreateRoom,
  onOpenAuth,
  onOpenLegal,
}) => {
  const [codeInput, setCodeInput] = useState('');

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;

    let cleanCode = codeInput.trim();
    if (cleanCode.includes('/room/')) {
      const parts = cleanCode.split('/room/');
      cleanCode = parts[1]?.split('?')[0]?.split('/')[0] || cleanCode;
    } else if (cleanCode.includes('/rooms/')) {
      const parts = cleanCode.split('/rooms/');
      cleanCode = parts[1]?.split('?')[0]?.split('/')[0] || cleanCode;
    } else if (cleanCode.includes('/r/')) {
      const parts = cleanCode.split('/r/');
      cleanCode = parts[1]?.split('?')[0]?.split('/')[0] || cleanCode;
    }
    onJoinRoomByCode(cleanCode.trim());
  };

  return (
    <div className="flex-1 flex flex-col transition-colors">
      {/* Landing Page Hero with neutral background fitting both light & dark modes */}
      <section className="relative w-full min-w-full flex items-center justify-center overflow-hidden bg-[var(--paper)] text-[var(--ink)] border-b border-[var(--line)] transition-colors">
        {/* Background neutral photo with 100% width filling the entire screen */}
        <div className="absolute inset-0 z-0 w-full min-w-full h-full overflow-hidden pointer-events-none">
          <img
            src={heroImage}
            alt=""
            decoding="async"
            fetchPriority="low"
            referrerPolicy="no-referrer"
            className="w-full min-w-full h-full object-cover object-center opacity-30 dark:opacity-20 transition-opacity duration-500"
            style={{ width: '100%', minWidth: '100%' }}
          />
          {/* Neutral theme-adaptive gradient overlays for seamless light & dark blend */}
          <div className="absolute inset-0 bg-gradient-to-b from-[var(--paper)]/85 via-[var(--paper)]/55 to-[var(--paper)]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--paper)]/50 via-transparent to-[var(--paper)]/50" />
        </div>

        {/* Hero Content with reduced font sizes */}
        <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-20 text-center sm:text-left flex flex-col justify-between w-full">
          <div className="space-y-5 pt-2">
            <h1 className="font-serif text-3xl sm:text-4xl md:text-5xl font-normal leading-[1.16] tracking-tight text-[var(--ink)] max-w-2xl">
              Private chats. <br />
              No identities. <br />
              <span className="text-[#B45309] dark:text-[#E5B54F] italic font-normal">Just real conversations.</span>
            </h1>

            <p className="text-sm sm:text-base text-[var(--muted)] max-w-lg font-normal leading-relaxed">
              Create a room, share a link, and chat anonymously. Temporary, private, and secure spaces built for honest dialogue.
            </p>

            {/* CTAs with glowing gold gradient and refined border radius */}
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1">
              <button
                onClick={onOpenCreateRoom}
                className="btn-gold-glow px-5 py-2.5 sm:px-6 sm:py-3 text-sm sm:text-base rounded-xl flex items-center gap-2 cursor-pointer"
              >
                <span>Create a Room</span>
                <ArrowRight className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </button>

              <button
                onClick={() => onOpenLegal('terms')}
                className="btn-gold-outline px-5 py-2.5 sm:px-6 sm:py-3 font-medium text-sm sm:text-base rounded-xl transition-all cursor-pointer"
              >
                Learn More
              </button>
            </div>

            {/* Direct Room Code Input bar with glowing focus */}
            <form
              onSubmit={handleJoinSubmit}
              className="pt-2 max-w-md mx-auto sm:mx-0 flex items-center gap-2.5 w-full"
            >
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Enter room code or link..."
                  className="w-full px-3.5 py-2 sm:py-2.5 bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] text-xs sm:text-sm font-mono placeholder:text-[var(--muted)] rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/50 transition-all"
                />
              </div>
              <button
                type="submit"
                disabled={!codeInput.trim()}
                className="btn-gold-glow px-4 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold rounded-xl disabled:opacity-40 disabled:pointer-events-none cursor-pointer font-sans"
              >
                Join
              </button>
            </form>
          </div>

          {/* 3 Pillars / Feature cards with reduced font sizes */}
          <div className="flex flex-row items-start justify-between gap-3 sm:gap-6 pt-8 sm:pt-10 border-t border-[var(--line)] mt-8 w-full">
            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shrink-0 mt-0.5 shadow-xs">
                <EyeOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[var(--ink)]">Anonymous</h3>
                <p className="text-[11px] sm:text-xs text-[var(--muted)] leading-normal mt-0.5">
                  No one sees your real identity.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shrink-0 mt-0.5 shadow-xs">
                <Lock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[var(--ink)]">Private</h3>
                <p className="text-[11px] sm:text-xs text-[var(--muted)] leading-normal mt-0.5">
                  Only people with the link can join.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shrink-0 mt-0.5 shadow-xs">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[var(--ink)]">Temporary</h3>
                <p className="text-[11px] sm:text-xs text-[var(--muted)] leading-normal mt-0.5">
                  Rooms expire automatically.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Light & Dark Canvas Feature Section */}
      <section id="features" className="py-14 sm:py-20 px-4 sm:px-6 max-w-5xl mx-auto w-full space-y-12 sm:space-y-14 transition-colors overflow-hidden">
        <div className="text-center space-y-3.5 max-w-2xl mx-auto">
          <span className="font-mono text-xs uppercase tracking-widest text-[#D4AF37] font-semibold">
            How Unimous Works
          </span>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-5xl font-medium tracking-tight text-[var(--ink)]">
            Effortless anonymous collaboration
          </h2>
          <p className="text-sm sm:text-base md:text-lg text-[var(--muted)] leading-relaxed">
            Everything you need for candid group feedback, casual study discussions, and protected campus dialogue.
          </p>
        </div>

        {/* 3 Step Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
          <div className="p-6 sm:p-7 bg-[var(--surface)] border border-[var(--line)] rounded-2xl space-y-4 hover:border-[#D4AF37] transition-all group">
            <div className="w-12 h-12 rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shadow-sm group-hover:scale-105 transition-transform">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl sm:text-2xl font-medium text-[var(--ink)]">
              1. Create in seconds
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              Name your room, set duration active hours, and optionally lock with a password. No complicated setups.
            </p>
          </div>

          <div className="p-6 sm:p-7 bg-[var(--surface)] border border-[var(--line)] rounded-2xl space-y-4 hover:border-[#D4AF37] transition-all group">
            <div className="w-12 h-12 rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shadow-sm group-hover:scale-105 transition-transform">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl sm:text-2xl font-medium text-[var(--ink)]">
              2. Share the link
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              Anyone with the link enters instantly. Guests receive a random anonymous identifier with zero accounts needed.
            </p>
          </div>

          <div className="p-6 sm:p-7 bg-[var(--surface)] border border-[var(--line)] rounded-2xl space-y-4 hover:border-[#D4AF37] transition-all group">
            <div className="w-12 h-12 rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[#D4AF37] shadow-sm group-hover:scale-105 transition-transform">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-xl sm:text-2xl font-medium text-[var(--ink)]">
              3. Closes on schedule
            </h3>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
              When the posting window ends, the room becomes read-only. The invite link expires 24 hours after the room was created.
            </p>
          </div>
        </div>

        {/* PWA Install Banner */}
        <PWAInstallButton variant="banner" className="w-full" />

        {/* Bottom Banner Card */}
        <div className="p-6 sm:p-10 bg-[var(--surface)] border border-[var(--line)] rounded-3xl flex flex-col sm:flex-row items-center justify-between gap-6 shadow-sm">
          <div className="space-y-2 text-center sm:text-left">
            <h3 className="font-serif text-2xl sm:text-3xl font-medium text-[var(--ink)]">
              Ready to host your own room?
            </h3>
            <p className="text-xs sm:text-sm md:text-base text-[var(--muted)]">
              Free accounts can host rooms up to 1,100 participants.
            </p>
          </div>
          <button
            onClick={onOpenCreateRoom}
            className="btn-gold-glow px-6 py-3 sm:py-3.5 text-sm sm:text-base rounded-xl shrink-0 flex items-center gap-2 cursor-pointer"
          >
            <span>Start a Room Now</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </section>
    </div>
  );
};
