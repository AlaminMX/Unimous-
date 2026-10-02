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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[6px] p-6 sm:p-7 text-[var(--ink)] shadow-2xl space-y-6">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] rounded-full hover:bg-[var(--paper)] transition"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header Icon */}
        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <div className="w-12 h-12 rounded-full bg-[#E5B54F]/15 border border-[#E5B54F]/30 flex items-center justify-center text-[#E5B54F]">
            <Lock className="w-6 h-6" />
          </div>

          <div className="space-y-1.5">
            <h3 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] font-normal tracking-tight">
              Create an Account
            </h3>
            <p className="text-sm font-medium text-[var(--ink)]">
              You have to create an account before you can create a room.
            </p>
            <p className="text-xs text-[var(--muted)] leading-relaxed max-w-sm pt-1">
              Participants join your rooms completely anonymously, but hosts must be registered to maintain safety, enforce room policies, and manage settings.
            </p>
          </div>
        </div>

        {/* Trust Badges */}
        <div className="p-3 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2 text-xs font-mono text-[var(--muted)]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Encrypted ephemeral chat rooms</span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Customize participant limits (up to 1,100)</span>
          </div>
        </div>

        {/* Action Buttons: Sign Up & Sign In */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignUp();
            }}
            className="w-full py-3 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] transition shadow-md flex items-center justify-center gap-2 min-h-[44px]"
          >
            <UserPlus className="w-4 h-4" />
            <span>Sign Up / Get Started</span>
            <ArrowRight className="w-3.5 h-3.5 ml-1" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSignIn();
            }}
            className="w-full py-3 bg-[var(--paper)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--ink)] font-medium text-xs rounded-[3px] hover:bg-[var(--surface)] transition flex items-center justify-center gap-2 min-h-[44px]"
          >
            <LogIn className="w-4 h-4" />
            <span>Already have an account? Sign In</span>
          </button>
        </div>
      </div>
    </div>
  );
};
