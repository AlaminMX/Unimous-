import React, { useState, useEffect } from 'react';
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

import { CrossCheckSetting } from './CrossCheckSetting';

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
  const [crossCheck, setCrossCheck] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The modal stays mounted while closed, so the default times above were frozen at page load.
  // Refresh them every time it opens, otherwise "now" can be hours old.
  useEffect(() => {
    if (!isOpen) return;
    const fmt = (d: Date) =>
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const t = Date.now();
    setOpeningTime(fmt(new Date(t)));
    setClosingTime(fmt(new Date(t + 2 * 3600000)));
    setError(null);
  }, [isOpen]);

  if (!isOpen) return null;
  if (!currentUser) return null;

  const numericCap = Number(participantLimit);
  const isCapTooHigh = !isNaN(numericCap) && numericCap > 1100;
  const isCapTooLow = !isNaN(numericCap) && numericCap < 2 && participantLimit.trim() !== '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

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

      // If closing time is earlier than or equal to opening time, roll over to tomorrow
      if (closeDate.getTime() <= openDate.getTime()) {
        closeDate.setDate(closeDate.getDate() + 1);
      }

      // If user sets a future opening time (> 1 minute ahead), schedule with delay;
      // otherwise the room opens immediately.
      const isFutureScheduled = openDate.getTime() > now.getTime() + 60000;
      const scheduleDelayMs = isFutureScheduled ? Math.max(0, openDate.getTime() - now.getTime()) : 0;

      // The room is open from its real start (now, or the future opening time) until the closing time.
      const effectiveStartMs = isFutureScheduled ? openDate.getTime() : now.getTime();
      const durationMs = closeDate.getTime() - effectiveStartMs;

      if (durationMs <= 0) {
        setError('That closing time has already passed. Pick a closing time later than now.');
        setLoading(false);
        return;
      }
      if (durationMs < 10 * 60 * 1000) {
        setError('A room must stay open for at least 10 minutes. Move the closing time later.');
        setLoading(false);
        return;
      }

      if (scheduleDelayMs + durationMs > 24 * 60 * 60 * 1000) {
        setError('Choose a closing time within 24 hours of creating the room.');
        return;
      }

      const res = await unimousApi.createRoom({
        title: title.trim() || 'Untitled Room',
        participant_cap: numericCap,
        duration_ms: durationMs,
        duration_hours: durationMs / 3600000,
        schedule_delay_ms: scheduleDelayMs,
        password: passwordProtection ? password.trim() : undefined,
        allow_images: allowImageUpload,
        cross_check: crossCheck,
      });

      onRoomCreated(res.room, res.invite_url);
    } catch (err: any) {
      setError(err.message || 'Failed to create room.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3.5 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-5 sm:p-7 text-[var(--ink)] shadow-2xl space-y-5 my-auto overflow-hidden min-w-0">
        {/* Top Back Navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--ink)] transition p-1 rounded-lg"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="font-mono text-xs uppercase tracking-wider">Back</span>
          </button>
        </div>

        {/* Title & Subhead */}
        <div className="text-center space-y-1">
          <h2 className="font-serif text-3xl sm:text-4xl text-[var(--ink)] font-normal tracking-tight">Create a Room</h2>
          <p className="text-sm text-[var(--muted)]">
            Set up your room details and preferences.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-500 text-sm rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Room name / title */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[var(--ink)]">
              Room name / title
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Study Group, Book Club, etc."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-lg focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
            />
          </div>

          {/* Opening time & Closing time side-by-side (no opening date, no schedule toggle) */}
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[var(--ink)]">
              Room Active Hours
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <span className="block font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
                  Opening Time
                </span>
                <div className="relative flex items-center">
                  <div className="absolute left-2.5 text-[var(--muted)] pointer-events-none">
                    <Clock className="w-4 h-4" />
                  </div>
                  <input
                    type="time"
                    required
                    value={openingTime}
                    onChange={(e) => setOpeningTime(e.target.value)}
                    className="w-full pl-8 pr-2 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-lg focus:outline-none focus:border-[var(--accent)] font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="block font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
                  Closing Time
                </span>
                <div className="relative flex items-center">
                  <div className="absolute left-2.5 text-[var(--muted)] pointer-events-none">
                    <Clock className="w-4 h-4" />
                  </div>
                  <input
                    type="time"
                    required
                    value={closingTime}
                    onChange={(e) => setClosingTime(e.target.value)}
                    className="w-full pl-8 pr-2 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-lg focus:outline-none focus:border-[var(--accent)] font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Optional settings */}
          <div className="space-y-3.5 pt-2 border-t border-[var(--line)]">
            <span className="block font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
              Optional settings
            </span>

            {/* Password protection toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[var(--muted)]" />
                  <span className="text-sm text-[var(--ink)]">Password protection</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPasswordProtection(!passwordProtection)}
                  className={`w-9 h-5 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                    passwordProtection ? 'bg-[#D4AF37]' : 'bg-[var(--line)]'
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
                    className="w-full px-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-lg focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 text-[var(--muted)] hover:text-[var(--ink)] transition p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>

            {/* Participant limit: default 500, text field with auto-suggestions, max 1100 indication */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--muted)]" />
                  <span className="text-sm text-[var(--ink)]">Participant limit</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  value={participantLimit}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setParticipantLimit(val);
                  }}
                  placeholder="Enter limit (e.g. 500)"
                  className={`w-full px-3.5 py-2.5 bg-[var(--paper)] border ${
                    isCapTooHigh ? 'border-red-500 text-red-400' : 'border-[var(--line)] text-[var(--ink)]'
                  } text-sm font-mono rounded-lg focus:outline-none focus:border-[var(--accent)]`}
                />

                {isCapTooHigh && (
                  <p className="text-red-400 font-mono text-xs flex items-center gap-1 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Participant limit cannot exceed 1,100.</span>
                  </p>
                )}

                {isCapTooLow && (
                  <p className="text-amber-400 font-mono text-xs flex items-center gap-1 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Minimum limit is 2 participants.</span>
                  </p>
                )}

                {/* Auto-suggestions */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs font-mono text-[var(--muted)]">Suggestions:</span>
                  {[50, 100, 250, 500, 1000, 1100].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setParticipantLimit(String(val))}
                      className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition cursor-pointer ${
                        participantLimit === String(val)
                          ? 'btn-gold-glow text-[#12110D]'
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
                <ImageIcon className="w-4 h-4 text-[var(--muted)]" />
                <span className="text-sm text-[var(--ink)]">Allow image upload?</span>
              </div>
              <button
                type="button"
                onClick={() => setAllowImageUpload(!allowImageUpload)}
                className={`w-9 h-5 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                  allowImageUpload ? 'bg-[#D4AF37]' : 'bg-[var(--line)]'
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

          <CrossCheckSetting enabled={crossCheck} onChange={setCrossCheck} />

          {/* Create Room Button with glowing gold gradient */}
          <button
            type="submit"
            disabled={loading || isCapTooHigh}
            className="btn-gold-glow w-full py-3.5 text-sm sm:text-base rounded-xl disabled:opacity-50 min-h-[46px] cursor-pointer"
          >
            {loading ? 'Creating Room...' : 'Create Room'}
          </button>
        </form>
      </div>
    </div>
  );
};
    
