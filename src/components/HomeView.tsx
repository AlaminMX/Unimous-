import React, { useState } from 'react';
import {
  ArrowRight,
  Lock,
  Clock,
  EyeOff,
} from 'lucide-react';
import { Profile } from '../types/unimous';
import heroImage from '../assets/images/unimous_hero_bg.jpg';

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
    <div className="flex-1 flex flex-col">
      {/* Landing Page Hero matching Screen 1 */}
      <section className="relative w-full min-h-[620px] sm:min-h-[700px] flex items-center justify-center overflow-hidden bg-black text-white">
        {/* Background photo with atmospheric dark overlay */}
        <div className="absolute inset-0 z-0">
          <img
            src={heroImage}
            alt="Atmospheric courtyard silhouette"
            className="w-full h-full object-cover object-center opacity-45 scale-105 transition-transform duration-1000"
          />
          {/* Radial & directional gradient overlays */}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-black/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-transparent to-black/80" />
        </div>

        {/* Hero Content */}
        <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 py-16 sm:py-24 text-center sm:text-left flex flex-col justify-between min-h-[580px]">
          <div className="space-y-6 pt-6">
            <h1 className="font-serif text-4xl sm:text-6xl md:text-7xl font-normal leading-[1.08] tracking-tight text-[#ECE8DC]">
              Private chats. <br />
              No identities. <br />
              <span className="text-[#E5B54F] italic">Just real conversations.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#A8A497] max-w-xl font-normal leading-relaxed">
              Create a room, share a link, and chat anonymously. Temporary, private, and secure.
            </p>

            {/* CTAs */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={onOpenCreateRoom}
                className="px-6 py-3 bg-[#E5B54F] text-[#12110D] font-medium text-sm rounded-[3px] hover:bg-[#D4A33E] transition shadow-lg flex items-center gap-2"
              >
                <span>Create a Room</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => onOpenLegal('terms')}
                className="px-6 py-3 bg-black/40 border border-white/20 text-[#ECE8DC] font-medium text-sm rounded-[3px] hover:bg-white/10 transition backdrop-blur-sm"
              >
                Learn More
              </button>
            </div>

            {/* Direct Room Code Input bar */}
            <form
              onSubmit={handleJoinSubmit}
              className="pt-4 max-w-md flex items-center gap-2"
            >
              <div className="relative flex-1">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Have a room code or link? Enter here..."
                  className="w-full px-3.5 py-2.5 bg-black/60 border border-white/20 text-[#ECE8DC] text-xs font-mono placeholder:text-neutral-500 rounded-[2px] focus:outline-none focus:border-[#E5B54F]"
                />
              </div>
              <button
                type="submit"
                disabled={!codeInput.trim()}
                className="px-4 py-2.5 bg-white/10 border border-white/20 text-[#ECE8DC] text-xs font-mono uppercase tracking-wider rounded-[2px] hover:bg-white/20 disabled:opacity-40 transition"
              >
                Join
              </button>
            </form>
          </div>

          {/* 3 Pillars / Feature cards: flex horizontal display on all screen sizes */}
          <div className="flex flex-row items-start justify-between gap-2.5 sm:gap-6 pt-8 sm:pt-12 border-t border-white/10 mt-8 w-full">
            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-[#E5B54F] shrink-0 mt-0.5">
                <EyeOff className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[#ECE8DC]">Anonymous</h3>
                <p className="text-[11px] sm:text-xs text-[#8F8A7B] leading-tight sm:leading-normal mt-0.5">
                  No one sees your real identity.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-[#E5B54F] shrink-0 mt-0.5">
                <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[#ECE8DC]">Private</h3>
                <p className="text-[11px] sm:text-xs text-[#8F8A7B] leading-tight sm:leading-normal mt-0.5">
                  Only people with the link can join
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 sm:gap-3 flex-1 min-w-0">
              <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-[#E5B54F] shrink-0 mt-0.5">
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-xs sm:text-sm text-[#ECE8DC]">Temporary</h3>
                <p className="text-[11px] sm:text-xs text-[#8F8A7B] leading-tight sm:leading-normal mt-0.5">
                  Rooms expire automatically
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
