import { useState } from 'react';
import { X } from 'lucide-react';
import { ApiError, unimousApi } from '../lib/api';
import { ROOM_EXTENSION_MINUTES } from '../shared/entitlements';

interface ExtendRoomTimeModalProps {
  publicCode: string;
  activeUntil: number;
  availableUntil: number;
  onUpdated: (activeUntil: number) => void;
  onClose: () => void;
}

const formatClosingTime = (timestamp: number) =>
  new Date(timestamp).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function ExtendRoomTimeModal({
  publicCode, activeUntil, availableUntil, onUpdated, onClose,
}: ExtendRoomTimeModalProps) {
  const [minutes, setMinutes] = useState<number>(ROOM_EXTENSION_MINUTES[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const nextClosingTime = Math.min(activeUntil + minutes * 60_000, availableUntil);
  const canExtend = nextClosingTime > activeUntil;

  async function extend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canExtend || saving) return;
    setSaving(true);
    setError('');
    setConfirmation('');
    try {
      const result = await unimousApi.extendRoomTime(publicCode, minutes, activeUntil);
      onUpdated(result.active_until);
      setConfirmation(`Room extended until ${formatClosingTime(result.active_until)}.`);
    } catch (error) {
      if (error instanceof ApiError && typeof error.data?.active_until === 'number') onUpdated(error.data.active_until);
      setError(error instanceof Error ? error.message : 'Could not extend the room.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto bg-black/75 p-4">
      <form onSubmit={extend} onKeyDown={event => {
        if (event.key === 'Escape' && !saving) {
          event.stopPropagation();
          onClose();
        }
      }} role="dialog" aria-modal="true" aria-labelledby="extend-room-title"
        className="my-auto w-full max-w-sm space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <h2 id="extend-room-title" className="font-serif text-xl">Extend room time</h2>
          <button type="button" disabled={saving} onClick={onClose} aria-label="Close" className="grid size-10 place-items-center rounded-lg hover:bg-[var(--paper)]">
            <X className="size-5" />
          </button>
        </div>
        <p className="text-sm text-[var(--muted)]">Currently closes {formatClosingTime(activeUntil)}.</p>
        {canExtend ? (
          <>
            <label className="block text-sm">
              Add time
              <select autoFocus value={minutes} disabled={saving} onChange={event => setMinutes(Number(event.target.value))}
                className="mt-1 block w-full rounded-lg border border-[var(--line)] bg-[var(--paper)] p-2.5 text-base">
                {ROOM_EXTENSION_MINUTES.map(option => <option key={option} value={option}>{option} minutes</option>)}
              </select>
            </label>
            <p className="text-sm">New closing time <strong>{formatClosingTime(nextClosingTime)}</strong>
              {nextClosingTime === availableUntil && ' (room lifetime limit)'}
            </p>
            <button type="submit" disabled={saving} className="btn-gold-glow w-full rounded-xl px-4 py-2.5 disabled:opacity-50">
              {saving ? 'Saving…' : 'Extend time'}
            </button>
          </>
        ) : <p className="text-sm">This room is at its lifetime limit.</p>}
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        {confirmation && <p role="status" className="text-sm">{confirmation}</p>}
      </form>
    </div>
  );
}
