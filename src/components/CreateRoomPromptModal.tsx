import React from 'react';
import { X, Lock, ArrowRight, ShieldCheck, UserPlus, LogIn } from 'lucide-react';

interface CreateRoomPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSignUp: () => void;
  onSignIn: () => void;
}

export const CreateRoomPromptModal: React.FC<CreateRoomPromptModalProps> = ({
  isOpen,
  onClose,
  onSignUp,
  onSignIn,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-6 sm:p-8 text-[var(--ink)] shadow-2xl space-y-6 overflow-hidden min-w-0">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[var(--muted)] hover:text-[var(--ink)] rounded-xl hover:bg-[var(--paper)] transition cursor-pointer"
          title="Close"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header Icon */}
        <div className="flex flex-col items-center text-center space-y-3.5 pt-1">
          <div className="w-14 h-14 rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37]/35 flex items-center justify-center text-[#D4AF37] shadow-[0_0_15px_rgba(212,175,55,0.25)]">
            <Lock className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h3 className="font-serif text-3xl sm:text-4xl text-[var(--ink)] font-normal tracking-tight">
              Sign Up Required
            </h3>
            <p className="text-sm sm:text-base font-semibold text-[var(--ink)]">
              You have to sign up before you can create a room.
            </p>
            <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed max-w-sm pt-0.5">
              Participants join rooms anonymously, but room creators must have an account to create and manage rooms.
            </p>
          </div>
        </div>

        {/* Trust Badges */}
        <div className="p-3.5 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-2.5 text-xs font-mono text-[var(--muted)]">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-xs sm:text-sm">Encrypted ephemeral chat rooms</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-xs sm:text-sm">Customize participant limits (up to 1,100)</span>
          </div>
        </div>

        {/* Action Buttons: Sign Up & Sign In with glowing gold */}
        <div className="space-y-3 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignUp();
            }}
            className="btn-gold-glow w-full py-3.5 text-sm sm:text-base rounded-xl flex items-center justify-center gap-2 min-h-[48px] cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Sign Up</span>
            <ArrowRight className="w-4 h-4 ml-1" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSignIn();
            }}
            className="btn-gold-outline w-full py-3.5 text-sm sm:text-base rounded-xl flex items-center justify-center gap-2 min-h-[48px] cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In</span>
          </button>
        </div>
      </div>
    </div>
  );
};
