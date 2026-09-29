import React, { useState, useEffect, useRef } from 'react';
import {
  Copy,
  Check,
  Send,
  Lock,
  Flag,
  RefreshCw,
  PowerOff,
  ChevronUp,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { ClientMessage, ClientRoomJoinResponse, ClientScheduledRoomResponse, Profile } from '../types/unimous';
import { ReportModal } from './ReportModal';

interface RoomViewProps {
  publicCode: string;
  currentUser: Profile | null;
  onOpenAuth: () => void;
  onBackToHome: () => void;
}

export const RoomView: React.FC<RoomViewProps> = ({
  publicCode,
  currentUser,
  onOpenAuth,
  onBackToHome,
}) => {
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);

  // Room state
  const [roomData, setRoomData] = useState<ClientRoomJoinResponse | null>(null);
  const [scheduledData, setScheduledData] = useState<ClientScheduledRoomResponse | null>(null);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ClientMessage[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [hasEarlierMessages, setHasEarlierMessages] = useState(true);

  // Reporting
  const [reportingMessage, setReportingMessage] = useState<{ id: string | null; body?: string } | null>(null);

  // Countdown timer for scheduled room or active room
  const [countdownText, setCountdownText] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Reconnection & Realtime SSE tracking
  const eventSourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    attemptJoin();
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, [publicCode, currentUser]);

  const attemptJoin = async (pwd?: string) => {
    if (!currentUser) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setPasswordError(null);

    try {
      const res = await unimousApi.joinRoom(publicCode, pwd);

      if (res.status === 'SCHEDULED') {
        setScheduledData(res as ClientScheduledRoomResponse);
        setRoomData(null);
        setPasswordRequired(false);
      } else {
        const activeRes = res as ClientRoomJoinResponse;
        setRoomData(activeRes);
        setScheduledData(null);
        setPasswordRequired(false);

        fetchInitialMessages();
        connectRealtime(activeRes.realtime_token);
      }
    } catch (err: any) {
      if (err.message === 'PASSWORD_REQUIRED') {
        setPasswordRequired(true);
      } else if (err.message.includes('Incorrect room password')) {
        setPasswordError('Incorrect room password. Please try again.');
        setPasswordRequired(true);
      } else if (err.message.includes('Locked for')) {
        setPasswordError(err.message);
        setPasswordRequired(true);
      } else {
        setErrorStatus('UNAVAILABLE');
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchInitialMessages = async () => {
    try {
      const res = await unimousApi.getMessages(publicCode, undefined, undefined, 50);
      setMessages(res.messages);
      if (res.messages.length < 50) {
        setHasEarlierMessages(false);
      }
      setTimeout(scrollToBottom, 100);
    } catch {
      // ignore
    }
  };

  const fetchEarlierMessages = async () => {
    if (messages.length === 0 || loadingEarlier) return;
    const earliest = messages[0];
    setLoadingEarlier(true);
    try {
      const res = await unimousApi.getMessages(publicCode, earliest.ts, earliest.id, 50);
      if (res.messages.length < 50) {
        setHasEarlierMessages(false);
      }
      setMessages((prev) => [...res.messages, ...prev]);
    } catch {
      // ignore
    } finally {
      setLoadingEarlier(false);
    }
  };

  const connectRealtime = (token: string) => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const sse = new EventSource(`/api/rooms/${encodeURIComponent(publicCode)}/stream?token=${encodeURIComponent(token)}`);
    eventSourceRef.current = sse;

    sse.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.type === 'message') {
          setMessages((prev) => {
            if (prev.some((m) => m.id === data.payload.id)) return prev;
            return [...prev, data.payload];
          });
          setTimeout(scrollToBottom, 100);
        } else if (data.type === 'participant_count') {
          setRoomData((prev) =>
            prev ? { ...prev, participant_count: data.payload.approximate_count } : null
          );
        } else if (data.type === 'room_status') {
          setRoomData((prev) => (prev ? { ...prev, status: data.payload.status } : null));
        } else if (data.type === 'message_hidden') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === data.payload.message_id
                ? { ...m, body: '[Message hidden pending review]', hidden: true }
                : m
            )
          );
        }
      } catch {
        // SSE parse
      }
    };

    sse.onerror = () => {
      sse.close();
      setTimeout(backfillMessages, 3000);
    };
  };

  const backfillMessages = async () => {
    if (!roomData) return;
    const latest = messages[messages.length - 1];
    if (!latest) return;
    try {
      const res = await unimousApi.getMessagesSince(publicCode, latest.ts, latest.id);
      if (res.messages.length > 0) {
        setMessages((prev) => {
          const map = new Map(prev.map((m) => [m.id, m]));
          for (const m of res.messages) {
            map.set(m.id, m);
          }
          return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
        });
      }
    } catch {
      // ignore
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Scheduled countdown calculation: typographic mono hero
  useEffect(() => {
    if (!scheduledData) return;
    const updateCountdown = () => {
      const now = Date.now();
      const diff = scheduledData.opens_at - now;
      if (diff <= 0) {
        setCountdownText('00:00:00');
        attemptJoin();
      } else {
        const hours = Math.floor(diff / 3600000);
        const mins = Math.floor((diff % 3600000) / 60000);
        const secs = Math.floor((diff % 60000) / 1000);
        setCountdownText(
          `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
        );
      }
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [scheduledData]);

  // Slow mode countdown timer
  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageInput.trim() || sending || cooldownRemaining > 0) return;

    const body = messageInput.trim();
    setSending(true);

    try {
      const res = await unimousApi.sendMessage(publicCode, body);
      setMessageInput('');

      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });

      const intervalSec = roomData?.slow_mode ? 3 : 1;
      setCooldownRemaining(intervalSec);
      setTimeout(scrollToBottom, 50);
    } catch (err: any) {
      alert(err.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleCopyLink = () => {
    const url = window.location.origin + `/r/${publicCode}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCloseRoom = async () => {
    if (!confirm('Close this room? It will transition immediately to Read-Only.')) {
      return;
    }
    try {
      await unimousApi.closeRoom(publicCode);
      setRoomData((prev) => (prev ? { ...prev, status: 'READ_ONLY' } : null));
    } catch (err: any) {
      alert(err.message || 'Failed to close room.');
    }
  };

  const handleRegenerateLink = async () => {
    if (!confirm('Regenerate link? The current invitation link will immediately expire.')) {
      return;
    }
    try {
      const res = await unimousApi.regenerateLink(publicCode);
      window.history.replaceState(null, '', `/r/${res.new_public_code}`);
      window.location.reload();
    } catch (err: any) {
      alert(err.message || 'Failed to regenerate link.');
    }
  };

  // 1. Loading State
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-2">
          <span className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">
            Resolving room ticket...
          </span>
        </div>
      </div>
    );
  }

  // 2. Auth Required
  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 border border-[var(--line)] rounded-[2px] bg-[var(--paper)] text-center space-y-4">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
          RESTRICTED ADMISSION
        </span>
        <h2 className="font-serif text-3xl text-[var(--ink)]">Admission Required</h2>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          Unimous protects honest discourse. Attendees are 100% anonymous to each other, but sign-in is required to enforce community safety.
        </p>
        <button
          onClick={onOpenAuth}
          className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] hover:opacity-90 transition min-h-[44px]"
        >
          Sign In to Enter
        </button>
      </div>
    );
  }

  // 3. Universal Unavailable state
  if (errorStatus === 'UNAVAILABLE') {
    return (
      <div className="max-w-md mx-auto my-16 p-8 border border-[var(--line)] rounded-[2px] bg-[var(--paper)] text-center space-y-4">
        <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
          ENTRY DENIED
        </span>
        <h2 className="font-serif text-3xl text-[var(--ink)]">Room unavailable.</h2>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          This room may have reached its 24-hour expiration, been closed by its host, or never existed. For participant privacy, Unimous provides identical responses for expired and non-existent spaces.
        </p>
        <button
          onClick={onBackToHome}
          className="py-2.5 px-6 border border-[var(--line)] font-mono text-xs uppercase tracking-wider text-[var(--ink)] hover:bg-[var(--surface)] transition rounded-[2px] min-h-[44px]"
        >
          Return to Registry
        </button>
      </div>
    );
  }

  // 4. Password Required state
  if (passwordRequired) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 border border-[var(--line)] rounded-[2px] bg-[var(--paper)] space-y-5">
        <div className="space-y-1">
          <span className="font-mono text-[11px] uppercase tracking-widest text-[var(--muted)] flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-[var(--muted)]" />
            <span>PASSWORD REQUIRED</span>
          </span>
          <h2 className="font-serif text-3xl text-[var(--ink)]">Passkey Locked</h2>
          <p className="text-xs text-[var(--muted)]">
            Enter the host passkey to unlock your anonymous identity in this session.
          </p>
        </div>

        {passwordError && (
          <div className="p-3 border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] font-mono text-xs">
            {passwordError}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            attemptJoin(passwordInput);
          }}
          className="space-y-4"
        >
          <div>
            <label className="block font-mono text-[11px] uppercase text-[var(--muted)] mb-1">
              Room Password
            </label>
            <input
              type="password"
              required
              placeholder="••••••••"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
            />
          </div>

          <div className="text-[11px] font-mono text-[var(--muted)]">
            Rate limiting: Multiple incorrect attempts will lockout this account for 15 minutes.
          </div>

          <button
            type="submit"
            className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] min-h-[44px]"
          >
            Authenticate & Enter
          </button>
        </form>
      </div>
    );
  }

  // 5. Scheduled Countdown Hero
  if (scheduledData) {
    return (
      <div className="max-w-xl mx-auto my-16 p-8 sm:p-12 border border-[var(--line)] rounded-[2px] bg-[var(--paper)] text-center space-y-6">
        <div className="font-mono text-xs uppercase tracking-widest text-[var(--muted)]">
          SCHEDULED SESSION
        </div>
        
        <div className="space-y-2">
          <div className="text-xs font-mono uppercase text-[var(--muted)] tracking-wider">
            OPENS IN
          </div>
          {/* Typographic Hero Countdown in Mono, Big */}
          <div className="font-mono text-5xl sm:text-7xl font-bold tracking-tight text-[var(--ink)] py-2">
            {countdownText || '--:--:--'}
          </div>
        </div>

        <p className="text-xs text-[var(--muted)] max-w-sm mx-auto leading-relaxed">
          For attendee privacy and fair participation, title and conversation remain sealed until the session begins at {new Date(scheduledData.opens_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}.
        </p>

        <button
          onClick={() => attemptJoin()}
          className="px-4 py-2 border border-[var(--line)] hover:bg-[var(--surface)] font-mono text-xs uppercase tracking-wider text-[var(--ink)] rounded-[2px] inline-flex items-center gap-1.5 min-h-[44px]"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Synchronize</span>
        </button>
      </div>
    );
  }

  if (!roomData) return null;

  const isReadOnly = roomData.status === 'READ_ONLY';

  return (
    <div className="flex-1 flex flex-col max-w-4xl w-full mx-auto px-4 sm:px-6 py-4 h-[calc(100vh-3.5rem)]">
      {/* Editorial Room Header */}
      <header className="border-b border-[var(--line)] pb-4 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Mono status label */}
              {isReadOnly ? (
                <span className="font-mono text-[11px] uppercase tracking-wider px-1.5 py-0.5 border border-[var(--line)] text-[var(--muted)]">
                  READ-ONLY
                </span>
              ) : (
                <span className="font-mono text-[11px] uppercase tracking-wider px-1.5 py-0.5 bg-[var(--accent)] text-[var(--accent-ink)] font-semibold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-ink)] animate-pulse" />
                  LIVE
                </span>
              )}

              {roomData.slow_mode && (
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] border border-[var(--line)] px-1.5 py-0.5">
                  SLOW MODE 3S
                </span>
              )}

              <span className="font-mono text-[11px] text-[var(--muted)]">
                CODE: {roomData.public_code.slice(0, 10)}...
              </span>
            </div>

            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[var(--ink)] truncate pt-1">
              {roomData.title}
            </h1>
          </div>

          {/* Action Tools */}
          <div className="flex items-center gap-1.5 shrink-0 font-mono text-xs">
            <button
              onClick={handleCopyLink}
              className="px-3 py-1.5 border border-[var(--line)] hover:border-[var(--ink)] text-[var(--ink)] rounded-[2px] transition flex items-center gap-1.5 min-h-[36px]"
              title="Copy Room Link"
            >
              {copiedLink ? <Check className="w-3 h-3 text-[var(--accent)]" /> : <Copy className="w-3 h-3" />}
              <span className="uppercase text-[11px]">{copiedLink ? 'Copied' : 'Share'}</span>
            </button>

            {roomData.is_creator && (
              <>
                <button
                  onClick={handleRegenerateLink}
                  className="p-2 border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] rounded-[2px] transition min-h-[36px]"
                  title="Regenerate link (old link immediately invalid)"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                {!isReadOnly && (
                  <button
                    onClick={handleCloseRoom}
                    className="px-2.5 py-1.5 border border-[var(--line)] text-[var(--muted)] hover:text-[var(--accent)] rounded-[2px] transition uppercase text-[11px] min-h-[36px]"
                    title="Close room"
                  >
                    Close
                  </button>
                )}
              </>
            )}

            <button
              onClick={() => setReportingMessage({ id: null })}
              className="p-2 border border-[var(--line)] text-[var(--muted)] hover:text-[var(--accent)] rounded-[2px] transition min-h-[36px]"
              title="Report Room"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Identity & Audience Strip */}
        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--muted)] pt-3 mt-3 border-t border-[var(--line)]">
          <div className="flex items-center gap-2">
            <span>YOUR IDENTIFIER:</span>
            <span className="font-semibold text-[var(--ink)]">
              № {roomData.anon_number}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <span>~{roomData.participant_count} ATTENDEES (CAP {roomData.participant_cap})</span>
            <span className="hidden sm:inline">
              CLOSES {new Date(roomData.active_until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
            </span>
          </div>
        </div>
      </header>

      {/* Flat Message Feed: No bubbles! Flat rows with mono timestamp and left accent rule for self */}
      <div className="flex-1 overflow-y-auto py-4 space-y-4 font-sans text-sm">
        {hasEarlierMessages && (
          <div className="text-center pb-2">
            <button
              onClick={fetchEarlierMessages}
              disabled={loadingEarlier}
              className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] hover:text-[var(--ink)] inline-flex items-center gap-1"
            >
              <ChevronUp className="w-3 h-3" />
              <span>{loadingEarlier ? 'Querying earlier...' : 'Load earlier messages'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center p-8">
            <div className="space-y-1">
              <p className="font-serif text-xl italic text-[var(--muted)]">The floor is open.</p>
              <p className="font-mono text-xs text-[var(--muted)]">
                Messages posted here are anonymous to attendees and the host.
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.anon_number === roomData.anon_number;

            return (
              <div
                key={msg.id}
                className={`group py-1 pl-3 transition-colors ${
                  isSelf
                    ? 'border-l-2 border-[var(--accent)]'
                    : 'border-l-2 border-transparent'
                }`}
              >
                {/* Header row: Mono identity label + mono timestamp */}
                <div className="flex items-baseline justify-between gap-4 font-mono text-[11px] mb-1">
                  <div className="flex items-baseline gap-2">
                    <span className={`font-semibold ${isSelf ? 'text-[var(--accent)]' : 'text-[var(--ink)]'}`}>
                      {isSelf ? `№ ${msg.anon_number} (You)` : `№ ${msg.anon_number}`}
                    </span>
                    <span className="text-[var(--muted)]">
                      {new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                    </span>
                  </div>

                  {!isSelf && !msg.hidden && (
                    <button
                      onClick={() => setReportingMessage({ id: msg.id, body: msg.body })}
                      className="opacity-0 group-hover:opacity-100 text-[var(--muted)] hover:text-[var(--accent)] font-mono text-[10px] uppercase transition"
                    >
                      Report
                    </button>
                  )}
                </div>

                {/* Message Body: Editorial plain text, links as plain text */}
                <div className={`leading-relaxed ${msg.hidden ? 'text-[var(--muted)] italic font-mono text-xs' : 'text-[var(--ink)]'}`}>
                  <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Composer: Rectangular hairline bordered */}
      <footer className="shrink-0 pt-3 border-t border-[var(--line)] bg-[var(--paper)]">
        {isReadOnly ? (
          <div className="p-3 text-center font-mono text-xs uppercase tracking-wider text-[var(--muted)] border border-[var(--line)]">
            This session is closed (Read-Only). No additional messages accepted.
          </div>
        ) : (
          <form onSubmit={handleSendMessage} className="space-y-1.5">
            <div className="flex items-stretch gap-2">
              <input
                type="text"
                maxLength={1000}
                placeholder={
                  cooldownRemaining > 0
                    ? `Slow mode active (${cooldownRemaining}s)...`
                    : `Post message as № ${roomData.anon_number}...`
                }
                value={messageInput}
                disabled={cooldownRemaining > 0}
                onChange={(e) => setMessageInput(e.target.value)}
                className="flex-1 bg-[var(--paper)] border border-[var(--line)] px-3 py-2.5 text-sm text-[var(--ink)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />

              <button
                type="submit"
                disabled={!messageInput.trim() || sending || cooldownRemaining > 0}
                className="px-5 py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] disabled:opacity-40 min-h-[44px] flex items-center gap-1.5"
              >
                <span>Send</span>
                <Send className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-center justify-between font-mono text-[11px] text-[var(--muted)]">
              <span>{messageInput.length} / 1000 CHARS</span>
              {cooldownRemaining > 0 && (
                <span className="text-[var(--accent)] font-semibold">SLOW MODE: {cooldownRemaining}S</span>
              )}
            </div>
          </form>
        )}
      </footer>

      {/* Report Modal */}
      {reportingMessage && (
        <ReportModal
          isOpen={true}
          publicCode={publicCode}
          messageId={reportingMessage.id}
          messagePreview={reportingMessage.body}
          onClose={() => setReportingMessage(null)}
          onReportSubmitted={() => {
            fetchInitialMessages();
          }}
        />
      )}
    </div>
  );
};
