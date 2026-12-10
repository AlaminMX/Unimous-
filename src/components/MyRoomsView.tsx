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
import { ExtendRoomTimeModal } from './ExtendRoomTimeModal';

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
  const [extendRoomCode, setExtendRoomCode] = useState<string | null>(null);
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
      const createdAt = Number(r.created_at || r.scheduled_at || 0);
      const isPast24hFromCreation = createdAt > 0 && (now - createdAt >= 24 * 3600000);

      // User requirement: any room that has gone passed 24hrs from the time the room was created
      // should completely disappear from the users account, there should be no evidence of the room any more.
      if (isPast24hFromCreation) {
        return false;
      }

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
        const isNotExpired = (r.active_until ? now < Number(r.active_until) : true) && r.closed_at === null;
        return (status === 'ACTIVE' || status === 'READ_ONLY') && (availableUntil === 0 || now < availableUntil) && isNotExpired;
      }
      if (tab === 'SCHEDULED') {
        return status === 'SCHEDULED' || (scheduledAt > now && r.closed_at === null);
      }
      if (tab === 'EXPIRED') {
        // "The expired tab in the my rooms page should only hold rooms that have expired but have not yet reached 24hrs"
        const isExpired = status === 'EXPIRED' || (r.active_until && now >= Number(r.active_until)) || r.closed_at !== null;
        return isExpired && !isPast24hFromCreation;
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
    const createdAt = Number(room.created_at || room.scheduled_at || 0);
    const activeUntil = Number(room.active_until || 0);
    const isExpired = status === 'EXPIRED' || (activeUntil > 0 && now >= activeUntil) || room.closed_at !== null;
    if (isExpired) {
      if (createdAt > 0) {
        const remainingTo24hMs = (createdAt + 24 * 3600000) - now;
        if (remainingTo24hMs > 0) {
          const remHours = Math.floor(remainingTo24hMs / 3600000);
          const remMins = Math.floor((remainingTo24hMs % 3600000) / 60000);
          return `Expired · Disappears in ${remHours > 0 ? `${remHours}h ` : ''}${remMins}m`;
        }
      }
      return 'Expired';
    }
    if (activeUntil > 0) {
      const diffMinutes = Math.round((activeUntil - now) / 60000);
      if (diffMinutes <= 0) return 'Expired';
      const hours = Math.floor(diffMinutes / 60);
      const mins = diffMinutes % 60;
      return `Expires in ${hours > 0 ? `${hours}h ` : ''}${mins}m`;
    }
    return 'Active';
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
  const roomToExtend = extendRoomCode && rooms.find(room => room.public_code === extendRoomCode);

  return (
    <div className="w-full max-w-2xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-4 sm:space-y-6 min-w-0 max-w-full overflow-x-hidden box-border">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 min-w-0 max-w-full">
        <div className="min-w-0 max-w-full">
          <h1 className="font-serif text-2xl sm:text-4xl lg:text-5xl font-medium text-[var(--ink)] tracking-tight truncate">
            My Rooms
          </h1>
          <p className="text-xs sm:text-sm md:text-base text-[var(--muted)] pt-0.5 sm:pt-1">
            Manage your created rooms and view their status across Active, Scheduled, Expired, and Deleted lists.
          </p>
        </div>
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 self-start sm:self-auto">
          <button
            onClick={loadRooms}
            className="p-2 sm:p-2.5 bg-[var(--surface)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] rounded-xl transition-all active:scale-95 cursor-pointer flex items-center justify-center shrink-0"
            title="Refresh rooms"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={onOpenCreateRoom}
            className="btn-gold-glow px-3.5 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm md:text-base rounded-xl flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Room</span>
          </button>
        </div>
      </div>

      {/* Segmented Filter Tabs */}
      <div className="w-full max-w-full overflow-x-auto no-scrollbar p-1 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex items-center gap-1 box-border">
        {(['ACTIVE', 'SCHEDULED', 'EXPIRED', 'DELETED'] as const).map((t) => {
          const isActive = tab === t;
          return (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 min-w-[64px] sm:min-w-0 py-1.5 sm:py-2 px-1.5 sm:px-3 text-[11px] sm:text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap text-center ${
                isActive
                  ? 'btn-gold-glow'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)]/50'
              }`}
            >
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </button>
          );
        })}
      </div>

      {/* Room List */}
      <div className="space-y-2.5 sm:space-y-3 w-full min-w-0 max-w-full">
        {loading && rooms.length === 0 ? (
          <div className="py-12 text-center text-sm sm:text-base font-mono text-[var(--muted)]">
            Loading rooms...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 sm:py-14 text-center border border-dashed border-[var(--line)] rounded-2xl p-5 sm:p-8 space-y-3 sm:space-y-4">
            <p className="text-xs sm:text-sm md:text-base text-[var(--muted)]">
              No {tab.toLowerCase()} rooms found.
            </p>
            {tab === 'ACTIVE' && (
              <button
                onClick={onOpenCreateRoom}
                className="btn-gold-glow px-4 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-semibold rounded-xl active:scale-[0.98] inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create your first room</span>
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
                className={`group relative w-full max-w-full min-w-0 flex items-center justify-between p-3 sm:p-4 bg-[var(--surface)] border border-[var(--line)] rounded-xl sm:rounded-2xl transition-all ${
                  isDeleted ? 'opacity-75 cursor-default' : 'hover:border-[#D4AF37] hover:shadow-[0_0_15px_rgba(212,175,55,0.15)] cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-2.5 sm:gap-4 min-w-0 flex-1 pr-2 overflow-hidden">
                  {/* Avatar / Icon badge */}
                  <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-lg sm:rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--ink)] shrink-0 shadow-xs">
                    <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[var(--muted)]" />
                  </div>

                  <div className="min-w-0 flex-1 overflow-hidden space-y-0.5 sm:space-y-1">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-hidden">
                      <h3 className="font-semibold text-xs sm:text-base md:text-lg text-[var(--ink)] truncate max-w-full">
                        {room.title}
                      </h3>
                      {room.password_hash && (
                        <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#D4AF37] shrink-0" />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] sm:text-xs font-mono">
                      <span className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-hidden">
                        <span
                          className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${
                            isDeleted
                              ? 'bg-red-500'
                              : isExpired
                              ? 'bg-[var(--muted)]'
                              : isScheduled
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <span className="text-[var(--muted)] font-medium truncate max-w-[180px] sm:max-w-none">
                          {isDeleted
                            ? 'Deleted'
                            : isExpired
                            ? 'Expired'
                            : isScheduled
                            ? 'Scheduled'
                            : 'Active'}
                          {' · '}
                          {formatExpires(room)}
                        </span>
                      </span>
                    </div>

                    <div className="text-[10px] sm:text-xs font-mono text-[var(--muted)] truncate max-w-full">
                      /room/{room.public_code}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                  <span className="font-mono text-[11px] sm:text-sm text-[var(--muted)] bg-[var(--paper)] px-1.5 sm:px-2 py-0.5 rounded border border-[var(--line)] whitespace-nowrap">
                    {count}/{cap}
                  </span>
                  {!isDeleted && !isExpired && (status === 'ACTIVE' || status === 'SCHEDULED') && (
                    <button
                      type="button"
                      onClick={event => {
                        event.stopPropagation();
                        setExtendRoomCode(room.public_code);
                      }}
                      className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                      aria-label={`Extend room time for ${room.title}`}
                      title="Extend room time"
                    >
                      <Clock className="size-4" />
                    </button>
                  )}
                  {!isDeleted && (
                    <button
                      onClick={(e) => handleDeleteRoom(e, room.public_code)}
                      className="p-1 sm:p-2 text-[var(--muted)] hover:text-red-500 rounded-lg hover:bg-red-500/10 transition cursor-pointer"
                      title="Delete room"
                    >
                      <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </button>
                  )}
                  <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[var(--muted)] group-hover:text-[#D4AF37] transition-transform group-hover:translate-x-0.5 shrink-0" />
                </div>
              </div>
            );
          })
        )}
      </div>
      {roomToExtend && (
        <ExtendRoomTimeModal
          publicCode={roomToExtend.public_code}
          activeUntil={roomToExtend.active_until}
          availableUntil={roomToExtend.available_until}
          onUpdated={activeUntil => setRooms(previous => previous.map(room =>
            room.public_code === extendRoomCode ? { ...room, active_until: Math.max(room.active_until, activeUntil) } : room,
          ))}
          onClose={() => setExtendRoomCode(null)}
        />
      )}
    </div>
  );
};
