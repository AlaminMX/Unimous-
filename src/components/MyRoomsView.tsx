import React, { useState, useEffect } from 'react';
import {
  Users,
  ChevronRight,
  Plus,
  Clock,
  Lock,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile, Room } from '../types/unimous';

interface MyRoomsViewProps {
  currentUser: Profile | null;
  onJoinRoom: (publicCode: string) => void;
  onOpenCreateRoom: () => void;
  onOpenShareModal: (room: Room) => void;
}

export const MyRoomsView: React.FC<MyRoomsViewProps> = ({
  currentUser,
  onJoinRoom,
  onOpenCreateRoom,
  onOpenShareModal,
}) => {
  const [tab, setTab] = useState<'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'DELETED'>('ACTIVE');
  const [rooms, setRooms] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser) {
      loadRooms();
    }
  }, [currentUser]);

  const loadRooms = async () => {
    setLoading(true);
    try {
      const res = await unimousApi.getMyRooms();
      setRooms(res.rooms || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const getFilteredRooms = () => {
    const now = Date.now();
    return rooms.filter((r) => {
      const status = r.status;
      if (tab === 'ACTIVE') {
        return status === 'ACTIVE' || status === 'READ_ONLY';
      }
      if (tab === 'SCHEDULED') {
        return status === 'SCHEDULED' || (r.scheduled_for && r.scheduled_for > now);
      }
      if (tab === 'EXPIRED') {
        return status === 'EXPIRED' || (r.available_until && r.available_until <= now);
      }
      if (tab === 'DELETED') {
        return status === 'PURGED' || status === 'DELETED';
      }
      return true;
    });
  };

  const formatExpires = (room: any) => {
    const now = Date.now();
    if (room.status === 'SCHEDULED' && room.scheduled_for) {
      const diffHours = Math.max(0, Math.round((room.scheduled_for - now) / 3600000));
      return `Opens in ${diffHours > 0 ? `${diffHours}h` : 'less than 1h'}`;
    }
    if (room.active_until) {
      const diffMinutes = Math.round((room.active_until - now) / 60000);
      if (diffMinutes <= 0) return 'Expired';
      const hours = Math.floor(diffMinutes / 60);
      const mins = diffMinutes % 60;
      return `Expires in ${hours > 0 ? `${hours}h ` : ''}${mins}m`;
    }
    return '24h window';
  };

  const handleCopy = (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    const url = `${window.location.origin}/r/${code}`;
    navigator.clipboard.writeText(url);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const filtered = getFilteredRooms();

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl text-[var(--ink)] tracking-tight">
            My Rooms
          </h1>
          <p className="text-xs sm:text-sm text-[var(--muted)] pt-1">
            Manage your created rooms and view their status.
          </p>
        </div>
        <button
          onClick={onOpenCreateRoom}
          className="px-3.5 py-2 bg-[var(--accent)] text-[var(--accent-ink)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] hover:opacity-90 transition flex items-center gap-1.5 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Room</span>
        </button>
      </div>

      {/* Segmented Filter Tabs matching Screen 5 */}
      <div className="flex items-center gap-1.5 p-1 bg-[var(--surface)] border border-[var(--line)] rounded-[4px]">
        {(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'DELETED'] as const).map((t) => {
          const isActive = tab === t;
          return (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-1.5 px-3 text-xs font-mono uppercase tracking-wider rounded-[2px] transition ${
                isActive
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </button>
          );
        })}
      </div>

      {/* Room List */}
      <div className="space-y-2.5">
        {loading ? (
          <div className="py-12 text-center text-xs font-mono text-[var(--muted)]">
            Loading rooms...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-[var(--line)] rounded-[4px] p-6 space-y-3">
            <p className="text-xs text-[var(--muted)]">
              No {tab.toLowerCase()} rooms found.
            </p>
            {tab === 'ACTIVE' && (
              <button
                onClick={onOpenCreateRoom}
                className="px-4 py-2 border border-[var(--line)] text-xs font-mono uppercase tracking-wider text-[var(--ink)] hover:bg-[var(--surface)] transition rounded-[2px]"
              >
                Create your first room
              </button>
            )}
          </div>
        ) : (
          filtered.map((room) => {
            const isScheduled = room.status === 'SCHEDULED';
            const isExpired = room.status === 'EXPIRED' || (room.available_until && room.available_until < Date.now());
            const count = room.participant_count || 0;
            const cap = room.participant_cap || 50;

            return (
              <div
                key={room.id}
                onClick={() => onJoinRoom(room.public_code)}
                className="group relative flex items-center justify-between p-3.5 sm:p-4 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] hover:border-[var(--accent)] cursor-pointer transition"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {/* Avatar / Icon badge */}
                  <div className="w-10 h-10 rounded-full bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--ink)] shrink-0">
                    <Users className="w-4 h-4 text-[var(--muted)]" />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium text-sm text-[var(--ink)] truncate">
                        {room.title}
                      </h3>
                      {room.password_hash && (
                        <Lock className="w-3 h-3 text-[var(--muted)] shrink-0" />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isExpired
                              ? 'bg-[var(--muted)]'
                              : isScheduled
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <span className="text-[var(--muted)]">
                          {isExpired
                            ? 'Expired'
                            : isScheduled
                            ? 'Scheduled'
                            : 'Active'}
                          {' • '}
                          {formatExpires(room)}
                        </span>
                      </span>
                    </div>

                    <div className="text-[11px] font-mono text-[var(--muted)] truncate max-w-[260px] sm:max-w-md">
                      {window.location.origin}/r/{room.public_code}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 pl-2">
                  <span className="font-mono text-xs text-[var(--muted)]">
                    {count}/{cap}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)] group-hover:text-[var(--accent)] transition" />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
