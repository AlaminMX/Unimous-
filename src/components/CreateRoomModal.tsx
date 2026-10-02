import React, { useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Lock,
  Users,
  Image as ImageIcon,
  AlertCircle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile, Room } from '../types/unimous';
import { PASSWORD_ROOM_TRIAL_LIMIT } from '../shared/entitlements';

interface CreateRoomModalProps {
  isOpen: boolean;
  currentUser: Profile | null;
  onClose: () => void;
  onRoomCreated: (room: Room, inviteUrl: string) => void;
  onOpenAuth: () => void;
}

export const CreateRoomModal: React.FC<CreateRoomModalProps> = ({
  isOpen,
  currentUser,
  onClose,
  onRoomCreated,
  onOpenAuth,
}) => {
  const [title, setTitle] = useState('');

  // Opening time: automatically set to current time as default (HH:mm)
  const [openingTime, setOpeningTime] = useState(() => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  });

  // Closing time: automatically set to 2 hours later as default (HH:mm)
  const [closingTime, setClosingTime] = useState(() => {
    const d = new Date(Date.now() + 2 * 3600000);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  });

  const [passwordProtection, setPasswordProtection] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Participant limit: default 500, editable text field
  const [participantLimit, setParticipantLimit] = useState('500');

  // Allow image upload: toggle switch (off by default)
  const [allowImageUpload, setAllowImageUpload] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  if (!currentUser) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
        <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[6px] p-6 text-center space-y-4 text-[var(--ink)] shadow-2xl">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-12 h-12 mx-auto rounded-full bg-[#E5B54F]/15 border border-[#E5B54F]/30 flex items-center justify-center text-[#E5B54F]">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] font-normal">Account Required</h3>
          <p className="text-sm font-medium text-[var(--ink)]">
            You have to create an account before you can create a room.
          </p>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Unimous spaces are anonymous to attendees, but host accounts must be registered to create rooms and enforce safety policies.
          </p>
          <div className="space-y-2 pt-2">
            <button
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="w-full py-2.5 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] transition min-h-[44px]"
            >
              Sign Up / Get Started
            </button>
            <button
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="w-full py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] font-medium text-xs rounded-[3px] hover:bg-[var(--surface)] transition min-h-[44px]"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const numericCap = Number(participantLimit);
  const isCapTooHigh = !isNaN(numericCap) && numericCap > 1100;
  const isCapTooLow = !isNaN(numericCap) && numericCap < 2 && participantLimit.trim() !== '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (currentUser.trust_tier === 'T0') {
      setError('Please verify your email before creating campus spaces.');
      return;
    }

    if (isNaN(numericCap) || numericCap < 2) {
      setError('Participant limit must be at least 2.');
      return;
    }

    if (numericCap > 1100) {
      setError('Participant limit cannot exceed 1,100.');
      return;
    }

    if (passwordProtection && !password.trim()) {
      setError('Please specify a password or turn off password protection.');
      return;
    }

    setLoading(true);
    try {
      const now = new Date();
      const [openH, openM] = openingTime.split(':').map(Number);
      const [closeH, closeM] = closingTime.split(':').map(Number);

      const openDate = new Date();
      openDate.setHours(openH, openM, 0, 0);

      const closeDate = new Date();
      closeDate.setHours(closeH, closeM, 0, 0);

      // If closing time is earlier than or equal to opening time, roll over to the next day
      if (closeDate.getTime() <= openDate.getTime()) {
        closeDate.setDate(closeDate.getDate() + 1);
      }

      // If user sets a future time today, schedule for that time; otherwise open immediately
      const scheduledAt = openDate.getTime() > now.getTime() ? openDate.getTime() : now.getTime();
      const activeUntil = closeDate.getTime();
      const availableUntil = activeUntil + 24 * 3600000;

      const res = await unimousApi.createRoom({
        title: title.trim() || 'Untitled Room',
        participant_cap: numericCap,
        scheduled_at: scheduledAt,
        active_until: activeUntil,
        available_until: availableUntil,
        password: passwordProtection ? password.trim() : undefined,
        allow_images: allowImageUpload,
      });

      onRoomCreated(res.room, res.invite_url);
    } catch (err: any) {
      setError(err.message || 'Failed to create room.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-6 text-[var(--ink)] shadow-2xl space-y-5 my-8">
        {/* Top Back Navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--ink)] transition p-1"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Title & Subhead */}
        <div className="text-center space-y-1">
          <h2 className="font-serif text-3xl text-[var(--ink)] font-normal">Create a Room</h2>
          <p className="text-xs text-[var(--muted)]">
            Set up your room details and preferences.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-500 text-xs rounded-[2px] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Room name / title */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--ink)]">
              Room name / title
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Study Group, Book Club, etc."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
            />
          </div>

          {/* Opening time & Closing time side-by-side (no opening date, no schedule toggle) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--ink)]">
              Room Active Hours
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  Opening Time
                </span>
                <div className="relative flex items-center">
                  <div className="absolute left-2.5 text-[var(--muted)] pointer-events-none">
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <input
                    type="time"
                    required
                    value={openingTime}
                    onChange={(e) => setOpeningTime(e.target.value)}
                    className="w-full pl-8 pr-2 py-2 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                  Closing Time
                </span>
                <div className="relative flex items-center">
                  <div className="absolute left-2.5 text-[var(--muted)] pointer-events-none">
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <input
                    type="time"
                    required
                    value={closingTime}
                    onChange={(e) => setClosingTime(e.target.value)}
                    className="w-full pl-8 pr-2 py-2 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Optional settings */}
          <div className="space-y-3.5 pt-2 border-t border-[var(--line)]">
            <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
              Optional settings
            </span>

            {/* Password protection toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
                  <span className="text-xs text-[var(--ink)]">Password protection</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPasswordProtection(!passwordProtection)}
                  className={`w-9 h-5 rounded-full transition-colors relative p-0.5 ${
                    passwordProtection ? 'bg-[#E5B54F]' : 'bg-[var(--line)]'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-[var(--surface)] transition-transform ${
                      passwordProtection ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {passwordProtection && (
                <div className="relative flex items-center pt-1">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter room password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 text-[var(--muted)] hover:text-[var(--ink)] transition"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}
            </div>

            {/* Participant limit: default 500, text field with auto-suggestions, max 1100 indication */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-[var(--muted)]" />
                  <span className="text-xs text-[var(--ink)]">Participant limit</span>
                </div>
              </div>

              <div className="space-y-1">
                <input
                  type="text"
                  inputMode="numeric"
                  value={participantLimit}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setParticipantLimit(val);
                  }}
                  placeholder="Enter limit (e.g. 500)"
                  className={`w-full px-3 py-2 bg-[var(--paper)] border ${
                    isCapTooHigh ? 'border-red-500 text-red-400' : 'border-[var(--line)] text-[var(--ink)]'
                  } text-xs font-mono rounded-[2px] focus:outline-none focus:border-[var(--accent)]`}
                />

                {isCapTooHigh && (
                  <p className="text-red-400 font-mono text-[11px] flex items-center gap-1 pt-0.5">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>Participant limit cannot exceed 1,100.</span>
                  </p>
                )}

                {isCapTooLow && (
                  <p className="text-amber-400 font-mono text-[11px] flex items-center gap-1 pt-0.5">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>Minimum limit is 2 participants.</span>
                  </p>
                )}

                {/* Auto-suggestions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] font-mono text-[var(--muted)]">Suggestions:</span>
                  {[50, 100, 250, 500, 1000, 1100].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setParticipantLimit(String(val))}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded border transition ${
                        participantLimit === String(val)
                          ? 'bg-[#E5B54F] text-[#12110D] border-[#E5B54F] font-semibold'
                          : 'bg-[var(--paper)] text-[var(--muted)] border-[var(--line)] hover:text-[var(--ink)] hover:border-[var(--ink)]'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* "Allow image upload?" with toggle switch */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-3.5 h-3.5 text-[var(--muted)]" />
                <span className="text-xs text-[var(--ink)]">Allow image upload?</span>
              </div>
              <button
                type="button"
                onClick={() => setAllowImageUpload(!allowImageUpload)}
                className={`w-9 h-5 rounded-full transition-colors relative p-0.5 ${
                  allowImageUpload ? 'bg-[#E5B54F]' : 'bg-[var(--line)]'
                }`}
                title="Toggle image upload permissions for attendees"
              >
                <div
                  className={`w-4 h-4 rounded-full bg-[var(--surface)] transition-transform ${
                    allowImageUpload ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Create Room Button matching Screen 3 */}
          <button
            type="submit"
            disabled={loading || isCapTooHigh}
            className="w-full py-3 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] disabled:opacity-50 transition shadow-sm min-h-[44px]"
          >
            {loading ? 'Creating Room...' : 'Create Room'}
          </button>
        </form>
      </div>
    </div>
  );
};
