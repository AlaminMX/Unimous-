import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Share2,
  Calendar,
  Clock,
  Lock,
  Users,
  MessageCircle,
  ExternalLink,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Room } from '../types/unimous';

interface RoomShareModalProps {
  isOpen: boolean;
  room: Room | null;
  onClose: () => void;
  onEnterRoom: (publicCode: string) => void;
}

export const RoomShareModal: React.FC<RoomShareModalProps> = ({
  isOpen,
  room,
  onClose,
  onEnterRoom,
}) => {
  const [copied, setCopied] = useState(false);
  const [copyHelp, setCopyHelp] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);

  const publicCode = room?.public_code;
  const [attendance, setAttendance] = useState<{ code: string; participant_count: number; participant_cap: number } | null>(null);

  useEffect(() => {
    if (!isOpen || !publicCode) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const info = await unimousApi.getRoomInfo(publicCode);
        if (!stopped) setAttendance({ code: publicCode, ...info });
      } catch {
        // Keep the last known count if the connection drops.
      } finally {
        if (!stopped) timer = setTimeout(refresh, 5000);
      }
    };
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [isOpen, publicCode]);

  if (!isOpen || !room) return null;
  const count = attendance && attendance.code === publicCode ? attendance : room;

  const roomUrl = `${window.location.origin}/room/${room.public_code}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl);
      setCopyHelp(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyHelp(true);
      linkInput.current?.focus();
      linkInput.current?.select();
    }
  };

  const handleWhatsApp = () => {
    const text = encodeURIComponent(`Join my anonymous room on Unimous: ${room.title}\n${roomUrl}`);
    window.open(`https://api.whatsapp.com/send?text=${text}`, '_blank');
  };

  const handleTelegram = () => {
    const text = encodeURIComponent(`Join my anonymous room on Unimous: ${room.title}`);
    window.open(`https://t.me/share/url?url=${encodeURIComponent(roomUrl)}&text=${text}`, '_blank');
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: room.title,
          text: `Join my anonymous room on Unimous: ${room.title}`,
          url: roomUrl,
        });
      } catch {
        // User cancelled
      }
    } else {
      handleCopy();
    }
  };

  const formatDateTime = (ts?: number) => {
    if (!ts) return 'Immediately';
    const date = new Date(ts);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3.5 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-5 sm:p-7 text-[var(--ink)] shadow-2xl space-y-5 my-auto overflow-hidden min-w-0">
        {/* Top Back Navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 text-sm text-[var(--muted)] hover:text-[var(--ink)] transition p-1 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="font-mono text-xs uppercase tracking-wider">Back</span>
          </button>
        </div>

        {/* Success Icon & Heading */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shadow-sm">
            <Check className="w-7 h-7" />
          </div>
          <h2 className="font-serif text-3xl sm:text-4xl text-[var(--ink)] font-normal tracking-tight">
            Your room is ready!
          </h2>
          <p className="text-xs sm:text-sm text-[var(--muted)]">
            Share this link with people you want to join.
          </p>
        </div>

        {/* Link Input Box */}
        <div className="flex items-center gap-2 p-1.5 bg-[var(--paper)] border border-[var(--line)] rounded-xl">
          <input
            type="text"
            ref={linkInput}
            readOnly
            aria-label="Room invite link"
            value={roomUrl}
            className="min-w-0 flex-1 px-3 py-2 bg-transparent font-mono text-xs sm:text-sm text-[var(--ink)] focus:outline-none select-all truncate"
          />
          <button
            onClick={handleCopy}
            className="btn-gold-glow px-3.5 sm:px-4 py-2 text-xs uppercase tracking-wider rounded-lg flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {copyHelp && <p role="status" className="text-sm text-[var(--muted)]">Press and hold the link, then choose Copy.</p>}

        {/* Quick Share Icons */}
        <div className="grid grid-cols-4 gap-2 text-center pt-1">
          <button
            onClick={handleWhatsApp}
            className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-[var(--paper)] active:scale-95 transition group"
          >
            <div className="w-10 h-10 rounded-full bg-emerald-600/20 text-emerald-500 flex items-center justify-center group-hover:scale-105 transition">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-xs font-mono text-[var(--muted)] group-hover:text-[var(--ink)]">
              WhatsApp
            </span>
          </button>

          <button
            onClick={handleTelegram}
            className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-[var(--paper)] active:scale-95 transition group"
          >
            <div className="w-10 h-10 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center group-hover:scale-105 transition">
              <Share2 className="w-5 h-5" />
            </div>
            <span className="text-xs font-mono text-[var(--muted)] group-hover:text-[var(--ink)]">
              Telegram
            </span>
          </button>

          <button
            onClick={handleCopy}
            className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-[var(--paper)] active:scale-95 transition group"
          >
            <div className="w-10 h-10 rounded-full bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] flex items-center justify-center group-hover:scale-105 transition">
              <Copy className="w-5 h-5" />
            </div>
            <span className="text-xs font-mono text-[var(--muted)] group-hover:text-[var(--ink)]">
              Copy Link
            </span>
          </button>

          <button
            onClick={handleNativeShare}
            className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-[var(--paper)] active:scale-95 transition group"
          >
            <div className="w-10 h-10 rounded-full bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] flex items-center justify-center group-hover:scale-105 transition">
              <ExternalLink className="w-5 h-5" />
            </div>
            <span className="text-xs font-mono text-[var(--muted)] group-hover:text-[var(--ink)]">
              More
            </span>
          </button>
        </div>

        {/* Room Details Table */}
        <div className="border-t border-[var(--line)] pt-4 space-y-3">
          <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
            Room Details
          </h3>
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between py-1 border-b border-[var(--line)]/50">
              <span className="text-[var(--muted)]">Room name</span>
              <span className="font-medium text-[var(--ink)] truncate max-w-[200px]">
                {room.title}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-[var(--line)]/50">
              <span className="text-[var(--muted)]">Opens</span>
              <span className="font-mono text-xs text-[var(--ink)]">
                {room.scheduled_at ? formatDateTime(room.scheduled_at) : 'Immediately'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-[var(--line)]/50">
              <span className="text-[var(--muted)]">Posting closes</span>
              <span className="font-mono text-xs text-[var(--ink)]">
                {formatDateTime(room.active_until || room.available_until)}
              </span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-[var(--line)]/50">
              <span className="text-[var(--muted)]">Link expires</span>
              <span className="font-mono text-xs text-[var(--ink)]">{formatDateTime(room.available_until)}</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-[var(--line)]/50">
              <span className="text-[var(--muted)]">Password</span>
              <span className="font-mono text-xs text-[var(--ink)]">
                {room.password_hash ? 'Set (Protected)' : 'Not set'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-[var(--muted)]">Participants</span>
              <span className="font-mono text-xs text-[var(--ink)]">
                {count.participant_count ?? 0} / {count.participant_cap}
              </span>
            </div>
          </div>
        </div>

        {/* Enter Room Button with glowing gold gradient */}
        <button
          onClick={() => {
            onClose();
            onEnterRoom(room.public_code);
          }}
          className="btn-gold-glow w-full py-3.5 text-sm sm:text-base rounded-xl transition shadow-md min-h-[46px] cursor-pointer"
        >
          Enter Room
        </button>
      </div>
    </div>
  );
};
