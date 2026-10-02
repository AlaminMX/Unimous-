import React from 'react';
import { X, Check, Sparkles, Shield, Image, Users, Clock, Lock } from 'lucide-react';
import { Profile } from '../types/unimous';
import { unimousApi } from '../lib/api';

interface UpgradeModalProps {
  isOpen: boolean;
  currentUser: Profile | null;
  featureReason?: string;
  onClose: () => void;
  onUpgraded?: (profile: Profile) => void;
}

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  isOpen,
  currentUser,
  featureReason,
  onClose,
  onUpgraded,
}) => {
  if (!isOpen) return null;

  const handleSimulateUpgrade = async () => {
    try {
      // In dev sandbox, switch or upgrade profile to PREMIUM plan
      if (currentUser) {
        currentUser.plan = 'PREMIUM';
        if (onUpgraded) {
          onUpgraded({ ...currentUser });
        }
      }
      alert('Your account has been upgraded to Unimous Premium!');
      onClose();
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-lg bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-6 text-[var(--ink)] shadow-2xl space-y-6 my-8">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#E5B54F]/15 border border-[#E5B54F]/30 flex items-center justify-center text-[#E5B54F]">
            <Sparkles className="w-6 h-6" />
          </div>
          <h2 className="font-serif text-3xl text-[var(--ink)] font-normal">Unimous Premium</h2>
          <p className="text-xs text-[var(--muted)] max-w-sm mx-auto leading-relaxed">
            {featureReason ||
              'Extended capabilities for campus organizations, lecture halls, and large communities.'}
          </p>
        </div>

        {/* Feature Comparison Grid */}
        <div className="border border-[var(--line)] rounded-[4px] overflow-hidden text-xs">
          <div className="grid grid-cols-3 bg-[var(--paper)] p-3 border-b border-[var(--line)] font-mono text-[11px] font-semibold">
            <span className="text-[var(--muted)]">Capability</span>
            <span className="text-center text-[var(--muted)]">Free</span>
            <span className="text-center text-[#E5B54F]">Premium</span>
          </div>

          <div className="divide-y divide-[var(--line)]/50">
            <div className="grid grid-cols-3 p-3 items-center">
              <span className="font-medium text-[var(--ink)] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Password Rooms</span>
              </span>
              <span className="text-center font-mono text-[11px] text-[var(--muted)]">
                3 Free Trial
              </span>
              <span className="text-center font-mono text-[11px] text-emerald-500 font-semibold">
                Unlimited
              </span>
            </div>

            <div className="grid grid-cols-3 p-3 items-center">
              <span className="font-medium text-[var(--ink)] flex items-center gap-1.5">
                <Image className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Image Uploads</span>
              </span>
              <span className="text-center font-mono text-[11px] text-[var(--muted)]">
                1 / room
              </span>
              <span className="text-center font-mono text-[11px] text-emerald-500 font-semibold">
                5 / room
              </span>
            </div>

            <div className="grid grid-cols-3 p-3 items-center">
              <span className="font-medium text-[var(--ink)] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Participants</span>
              </span>
              <span className="text-center font-mono text-[11px] text-[var(--muted)]">
                Up to 1,100
              </span>
              <span className="text-center font-mono text-[11px] text-emerald-500 font-semibold">
                1,100+
              </span>
            </div>

            <div className="grid grid-cols-3 p-3 items-center">
              <span className="font-medium text-[var(--ink)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span>Room Retention</span>
              </span>
              <span className="text-center font-mono text-[11px] text-[var(--muted)]">
                24 Hours
              </span>
              <span className="text-center font-mono text-[11px] text-emerald-500 font-semibold">
                Up to 7 Days
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={handleSimulateUpgrade}
          className="w-full py-3 bg-[#E5B54F] text-[#12110D] font-medium text-xs uppercase tracking-wider rounded-[3px] hover:bg-[#D4A33E] transition shadow-md min-h-[44px]"
        >
          Upgrade to Premium
        </button>

        <p className="text-[11px] font-mono text-center text-[var(--muted)]">
          Anonymous privacy principles and moderation accountability remain identical on all tiers.
        </p>
      </div>
    </div>
  );
};
