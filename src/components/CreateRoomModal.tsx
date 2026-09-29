import React, { useState } from 'react';
import { X, Lock, Calendar, Clock, AlertCircle } from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile, Room } from '../types/unimous';
import { getEffectiveMaxParticipants, PASSWORD_ROOM_TRIAL_LIMIT } from '../shared/entitlements';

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
  const [participantCap, setParticipantCap] = useState(100);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDelayHours, setScheduledDelayHours] = useState(1);
  const [activeDurationHours, setActiveDurationHours] = useState(6);
  const [enablePassword, setEnablePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  if (!currentUser) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
        <div className="relative w-full max-w-md bg-[var(--paper)] border border-[var(--line)] rounded-[2px] p-6 text-center space-y-4 text-[var(--ink)]">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <X className="w-4 h-4" />
          </button>
          <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
            AUTHORIZATION REQUIRED
          </span>
          <h3 className="font-serif text-3xl text-[var(--ink)]">Sign in to Host</h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Unimous spaces are anonymous to attendees, but host accounts must be verified to prevent spam and enforce community safety.
          </p>
          <button
            onClick={() => {
              onClose();
              onOpenAuth();
            }}
            className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] min-h-[44px]"
          >
            Sign In / Register
          </button>
        </div>
      </div>
    );
  }

  const maxAllowedCap = getEffectiveMaxParticipants(currentUser.trust_tier, currentUser.plan);
  const passwordTrialUsed = currentUser.password_room_trial_used || 0;
  const canUsePassword =
    currentUser.plan === 'PREMIUM' || passwordTrialUsed < PASSWORD_ROOM_TRIAL_LIMIT;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (currentUser.trust_tier === 'T0') {
      setError('Please verify your email before creating campus spaces.');
      return;
    }

    if (participantCap > maxAllowedCap) {
      setError(
        `Your trust tier (${currentUser.trust_tier}) allows up to ${maxAllowedCap} participants. Reach T2 to host 1,100.`
      );
      return;
    }

    if (enablePassword && !password.trim()) {
      setError('Please specify a password or disable password protection.');
      return;
    }

    setLoading(true);
    try {
      const now = Date.now();
      const scheduledAt = isScheduled ? now + scheduledDelayHours * 3600000 : now;
      const activeUntil = scheduledAt + activeDurationHours * 3600000;
      const availableUntil = scheduledAt + 24 * 3600000;

      const res = await unimousApi.createRoom({
        title,
        participant_cap: participantCap,
        scheduled_at: scheduledAt,
        active_until: activeUntil,
        available_until: availableUntil,
        password: enablePassword ? password.trim() : undefined,
      });

      onRoomCreated(res.room, res.invite_url);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create room.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="relative w-full max-w-lg bg-[var(--paper)] border border-[var(--line)] rounded-[2px] p-6 max-h-[90vh] overflow-y-auto text-[var(--ink)]">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1 mb-5">
          <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
            NEW DISPATCH
          </span>
          <h2 className="font-serif text-3xl text-[var(--ink)]">Create Anonymous Room</h2>
          <p className="text-xs text-[var(--muted)]">
            Open a private temporary conversation for a designated cohort or department.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 border border-[var(--line)] bg-[var(--surface)] text-[var(--accent)] font-mono text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 font-sans text-xs">
          {/* Room Title */}
          <div>
            <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1">
              Room Title
            </label>
            <input
              type="text"
              required
              maxLength={100}
              placeholder="e.g. Electrical Engineering vs Computer Science: Curriculum Review"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
            />
          </div>

          {/* Participant Cap */}
          <div className="p-3.5 border border-[var(--line)] rounded-[2px] space-y-2 bg-[var(--surface)]">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="uppercase text-[var(--muted)]">Participant Cap</span>
              <span className="font-bold text-[var(--ink)]">
                {participantCap.toLocaleString()} ATTENDEES
              </span>
            </div>

            <input
              type="range"
              min={2}
              max={maxAllowedCap}
              step={participantCap > 200 ? 50 : 10}
              value={participantCap}
              onChange={(e) => setParticipantCap(Number(e.target.value))}
              className="w-full accent-[var(--ink)] cursor-pointer"
            />

            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--muted)]">
              <span>MIN: 2</span>
              <span>YOUR TIER LIMIT: {maxAllowedCap.toLocaleString()}</span>
            </div>

            {participantCap > 200 && (
              <div className="font-mono text-[10px] text-[var(--accent)] border-t border-[var(--line)] pt-1.5">
                LARGE ROOM MODE: 3-second slow mode and 5-report auto-hide enabled.
              </div>
            )}
          </div>

          {/* Timing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 border border-[var(--line)] rounded-[2px] space-y-2">
              <label className="font-mono text-[11px] uppercase text-[var(--muted)] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Start Schedule</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIsScheduled(false)}
                  className={`flex-1 py-1.5 font-mono text-xs uppercase rounded-[2px] transition ${
                    !isScheduled
                      ? 'bg-[var(--ink)] text-[var(--paper)] font-semibold'
                      : 'border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Immediate
                </button>
                <button
                  type="button"
                  onClick={() => setIsScheduled(true)}
                  className={`flex-1 py-1.5 font-mono text-xs uppercase rounded-[2px] transition ${
                    isScheduled
                      ? 'bg-[var(--ink)] text-[var(--paper)] font-semibold'
                      : 'border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Scheduled
                </button>
              </div>

              {isScheduled && (
                <div className="pt-1">
                  <select
                    value={scheduledDelayHours}
                    onChange={(e) => setScheduledDelayHours(Number(e.target.value))}
                    className="w-full font-mono text-xs bg-[var(--paper)] border border-[var(--line)] p-1.5 text-[var(--ink)] rounded-[2px]"
                  >
                    <option value={1}>Opens in 1 hour</option>
                    <option value={2}>Opens in 2 hours</option>
                    <option value={6}>Opens in 6 hours</option>
                    <option value={12}>Opens in 12 hours</option>
                  </select>
                </div>
              )}
            </div>

            <div className="p-3 border border-[var(--line)] rounded-[2px] space-y-2">
              <label className="font-mono text-[11px] uppercase text-[var(--muted)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>Active Duration</span>
              </label>
              <select
                value={activeDurationHours}
                onChange={(e) => setActiveDurationHours(Number(e.target.value))}
                className="w-full font-mono text-xs bg-[var(--paper)] border border-[var(--line)] p-2 text-[var(--ink)] rounded-[2px]"
              >
                <option value={2}>2 Hours (Fast session)</option>
                <option value={6}>6 Hours (Evening seminar)</option>
                <option value={12}>12 Hours (Full day)</option>
              </select>
              <p className="font-mono text-[10px] text-[var(--muted)]">
                Becomes read-only after this, then purged at 24h.
              </p>
            </div>
          </div>

          {/* Password Protection */}
          <div className="p-3.5 border border-[var(--line)] rounded-[2px] space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono text-[11px] uppercase text-[var(--ink)] flex items-center gap-1.5 font-medium">
                  <Lock className="w-3.5 h-3.5 text-[var(--muted)]" />
                  Passkey Lock
                </span>
                <span className="font-mono text-[10px] text-[var(--muted)]">
                  {currentUser.plan === 'FREE' ? (
                    <>Trial: {passwordTrialUsed} / {PASSWORD_ROOM_TRIAL_LIMIT} used</>
                  ) : (
                    'Unlimited passkey rooms'
                  )}
                </span>
              </div>
              <input
                type="checkbox"
                disabled={!canUsePassword && !enablePassword}
                checked={enablePassword}
                onChange={(e) => setEnablePassword(e.target.checked)}
                className="accent-[var(--ink)] w-4 h-4 cursor-pointer"
              />
            </div>

            {enablePassword && (
              <div className="pt-1">
                <input
                  type="password"
                  required
                  placeholder="Set room passkey"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
                />
              </div>
            )}
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-[var(--accent)] text-[var(--accent-ink)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] hover:opacity-90 transition disabled:opacity-50 min-h-[44px]"
          >
            {loading ? 'Initializing Ledger Entry...' : 'Publish Room'}
          </button>
        </form>
      </div>
    </div>
  );
};
