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
  Trash2,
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
      const status = r.status || r.computed_status;
      const scheduledAt = r.scheduled_at || r.scheduled_for || 0;
      const availableUntil = r.available_until || 0;
      const isDeleted = r.purged_at !== null || status === 'PURGED' || status === 'DELETED';

      if (tab === 'DELETED') {
        return isDeleted;
      }
      if (isDeleted) {
        return false;
      }

      if (tab === 'ACTIVE') {
        return (status === 'ACTIVE' || status === 'READ_ONLY') && (availableUntil === 0 || now < availableUntil) && r.closed_at === null;
      }
      if (tab === 'SCHEDULED') {
        return status === 'SCHEDULED' || (scheduledAt > now && r.closed_at === null && (availableUntil === 0 || now < availableUntil));
      }
      if (tab === 'EXPIRED') {
        return status === 'EXPIRED' || status === 'UNAVAILABLE' || (availableUntil > 0 && now >= availableUntil) || r.closed_at !== null;
      }
      return true;
    });
  };

  const formatExpires = (room: any) => {
    const now = Date.now();
    const status = room.status || room.computed_status;
    const scheduledAt = room.scheduled_at || room.scheduled_for || 0;
    if (status === 'PURGED' || room.purged_at !== null) return 'Deleted / Purged';
    if (status === 'SCHEDULED' || (scheduledAt > now)) {
      const diffHours = Math.max(0, Math.round((scheduledAt - now) / 3600000));
      return `Opens in ${diffHours > 0 ? `${diffHours}h` : 'less than 1h'}`;
    }
    if (room.available_until && room.available_until <= now) {
      return 'Expired';
    }
    if (room.closed_at !== null) {
      return 'Closed (Read-Only)';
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

  const handleDeleteRoom = async (e: React.MouseEvent, publicCode: string) => {
    e.stopPropagation();
    if (!confirm('Delete this room? All messages and data will be permanently removed.')) {
      return;
    }
    try {
      await unimousApi.purgeRoom(publicCode);
      loadRooms();
    } catch (err: any) {
      alert(err.message || 'Failed to delete room');
    }
  };

  const filtered = getFilteredRooms();

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-5xl font-medium text-[var(--ink)] tracking-tight">
            My Rooms
          </h1>
          <p className="text-sm sm:text-base text-[var(--muted)] pt-1.5">
            Manage your created rooms and view their status across Active, Scheduled, Expired, and Deleted tables.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={loadRooms}
            className="p-2.5 bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] rounded-lg transition-all active:scale-95 cursor-pointer"
            title="Refresh rooms"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onOpenCreateRoom}
            className="px-4 sm:px-5 py-2.5 bg-[#E5B54F] text-[#12110D] font-semibold text-sm sm:text-base rounded-lg hover:bg-[#D4A33E] active:scale-[0.98] transition-all shadow-sm flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Room</span>
          </button>
        </div>
      </div>

      {/* Segmented Filter Tabs */}
      <div className="flex items-center gap-1.5 p-1 bg-[var(--surface)] border border-[var(--line)] rounded-xl">
        {(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'DELETED'] as const).map((t) => {
          const isActive = tab === t;
          return (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#E5B54F] text-[#12110D] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </button>
          );
        })}
      </div>

      {/* Room List */}
      <div className="space-y-3">
        {loading && rooms.length === 0 ? (
          <div className="py-12 text-center text-base font-mono text-[var(--muted)]">
            Loading rooms...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-14 text-center border border-dashed border-[var(--line)] rounded-2xl p-8 space-y-4">
            <p className="text-base text-[var(--muted)]">
              No {tab.toLowerCase()} rooms found.
            </p>
            {tab === 'ACTIVE' && (
              <button
                onClick={onOpenCreateRoom}
                className="px-5 py-2.5 border border-[var(--line)] text-sm sm:text-base font-semibold text-[var(--ink)] hover:bg-[var(--surface)] transition-all rounded-lg active:scale-[0.98]"
              >
                Create your first room
              </button>
            )}
          </div>
        ) : (
          filtered.map((room) => {
            const status = room.status || room.computed_status;
            const scheduledAt = room.scheduled_at || room.scheduled_for || 0;
            const isScheduled = status === 'SCHEDULED' || scheduledAt > Date.now();
            const isExpired = status === 'EXPIRED' || status === 'UNAVAILABLE' || (room.available_until && room.available_until < Date.now()) || room.closed_at !== null;
            const isDeleted = room.purged_at !== null || status === 'PURGED' || status === 'DELETED';
            const count = room.participant_count || 0;
            const cap = room.participant_cap || 50;

            return (
              <div
                key={room.id}
                onClick={() => !isDeleted && onJoinRoom(room.public_code)}
                className={`group relative flex items-center justify-between p-4 sm:p-5 bg-[var(--surface)] border border-[var(--line)] rounded-2xl transition-all ${
                  isDeleted ? 'opacity-75 cursor-default' : 'hover:border-[var(--accent)] hover:shadow-sm cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  {/* Avatar / Icon badge */}
                  <div className="w-11 h-11 rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--ink)] shrink-0 shadow-sm">
                    <Users className="w-5 h-5 text-[var(--muted)]" />
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-semibold text-base sm:text-lg text-[var(--ink)] truncate">
                        {room.title}
                      </h3>
                      {room.password_hash && (
                        <Lock className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isDeleted
                              ? 'bg-red-500'
                              : isExpired
                              ? 'bg-[var(--muted)]'
                              : isScheduled
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <span className="text-[var(--muted)] font-medium">
                          {isDeleted
                            ? 'Deleted'
                            : isExpired
                            ? 'Expired'
                            : isScheduled
                            ? 'Scheduled'
                            : 'Active'}
                          {' • '}
                          {formatExpires(room)}
                        </span>
                      </span>
                    </div>

                    <div className="text-xs font-mono text-[var(--muted)] truncate max-w-[280px] sm:max-w-md">
                      {window.location.origin}/room/{room.public_code}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3.5 shrink-0 pl-3">
                  <span className="font-mono text-xs sm:text-sm text-[var(--muted)]">
                    {count}/{cap}
                  </span>
                  {!isDeleted && (
                    <button
                      onClick={(e) => handleDeleteRoom(e, room.public_code)}
                      className="p-2 text-[var(--muted)] hover:text-red-500 rounded-lg hover:bg-red-500/10 transition opacity-0 group-hover:opacity-100"
                      title="Delete room"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--muted)] group-hover:text-[var(--accent)] transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
