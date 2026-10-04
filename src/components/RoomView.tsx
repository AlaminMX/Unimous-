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
  Share2,
  Clock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  Users,
  Image as ImageIcon,
  Paperclip,
  X as CloseIcon,
  Shield,
  Maximize2,
  Settings,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { ClientMessage, ClientRoomJoinResponse, ClientScheduledRoomResponse, Profile } from '../types/unimous';
import { ReportModal } from './ReportModal';
import { RoomShareModal } from './RoomShareModal';
import { UpgradeModal } from './UpgradeModal';
import { processImageUpload, ProcessedImageResult } from '../lib/imageOptimization';
import heroImage from '../assets/images/unimous_hero_bg.jpg';

// Stable per-person color: the same anon number always maps to the same hue for everyone.
// Golden-angle spacing keeps neighbouring/random numbers visually far apart.
const anonHue = (anonNumber: number): number => Math.round((anonNumber * 137.508) % 360);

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
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ClientMessage[]>([]);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [hasEarlierMessages, setHasEarlierMessages] = useState(true);

  // Modals
  const [reportingMessage, setReportingMessage] = useState<{ id: string | null; body?: string } | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsCap, setSettingsCap] = useState('500');
  const [settingsAllowImages, setSettingsAllowImages] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSuccess, setSettingsSuccess] = useState(false);

  // Image Upload state (Sections 15, 16, 17)
  const [attachedImage, setAttachedImage] = useState<ProcessedImageResult | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Countdown timer for scheduled room or active room
  const [countdownText, setCountdownText] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Short-polling tracking
  const messagesRef = useRef<ClientMessage[]>(messages);
  messagesRef.current = messages;
  const consecutiveFailuresRef = useRef<number>(0);
  const pollTickCountRef = useRef<number>(0);

  // Race guard & retry handling (Task 4)
  const joinAttemptRef = useRef<number>(0);
  const retryTimeoutRef = useRef<any>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [retryCountdown, setRetryCountdown] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    // Do not re-join if already joined for this room with the same identity
    if (roomData && roomData.public_code === publicCode && roomData.participant_key === (currentUser?.id || roomData.participant_key)) {
      return;
    }
    attemptJoin();
  }, [publicCode, currentUser?.id]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);

  const scheduleAutoRetry = () => {
    const delays = [1000, 2000, 4000, 8000, 8000];
    setRetryCount((prev) => {
      if (prev >= delays.length) {
        setRetryCountdown(null);
        return prev;
      }
      const delayMs = delays[prev];
      const seconds = Math.ceil(delayMs / 1000);
      setRetryCountdown(seconds);

      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
      }

      retryTimeoutRef.current = setTimeout(() => {
        attemptJoin();
      }, delayMs);

      return prev + 1;
    });
  };

  const attemptJoin = async (pwd?: string, isManualRetry?: boolean) => {
    if (isManualRetry) {
      setRetryCount(0);
      setRetryCountdown(null);
    }
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }

    const currentAttempt = ++joinAttemptRef.current;
    setLoading(true);
    setPasswordError(null);

    try {
      const res = await unimousApi.joinRoom(publicCode, pwd);
      if (joinAttemptRef.current !== currentAttempt) return;

      setRetryCount(0);
      setRetryCountdown(null);

      if (res.status === 'SCHEDULED') {
        setScheduledData(res as unknown as ClientScheduledRoomResponse);
        setRoomData(null);
        setPasswordRequired(false);
        setErrorStatus(null);
      } else {
        const activeRes = res as ClientRoomJoinResponse;
        setRoomData(activeRes);
        setScheduledData(null);
        setPasswordRequired(false);
        setErrorStatus(null);

        fetchInitialMessages();
      }
    } catch (err: any) {
      if (joinAttemptRef.current !== currentAttempt) return;

      const code = err?.code || err?.data?.code;
      const status = err?.status;
      const message = err?.message || '';

      if (code === 'PASSWORD_REQUIRED' || message === 'PASSWORD_REQUIRED') {
        setPasswordRequired(true);
        setErrorStatus(null);
      } else if (code === 'INCORRECT_PASSWORD' || message.includes('Incorrect room password')) {
        setPasswordError('Incorrect room password. Please try again.');
        setPasswordRequired(true);
        setErrorStatus(null);
      } else if (code === 'PASSWORD_LOCKED' || message.includes('Locked for')) {
        setPasswordError(message || 'Too many failed password attempts. Locked for security.');
        setPasswordRequired(true);
        setErrorStatus(null);
      } else if (code === 'ROOM_FULL' || message.includes('capacity') || message.includes('ROOM_CAPACITY_REACHED')) {
        setErrorStatus('CAPACITY');
      } else if (code === 'ROOM_EXPIRED' || message.includes('expired') || message.includes('EXPIRED')) {
        setErrorStatus('EXPIRED');
      } else if (
        (status === 404 && (code === 'ROOM_UNAVAILABLE' || err?.data?.status === 'UNAVAILABLE')) ||
        (code === 'ROOM_UNAVAILABLE' && status === 404)
      ) {
        setErrorStatus('UNAVAILABLE');
      } else {
        // Any other error (503 TEMPORARILY_UNAVAILABLE, 500, network loss, 429) -> RETRYABLE
        setErrorStatus('RETRYABLE');
        scheduleAutoRetry();
      }
    } finally {
      if (joinAttemptRef.current === currentAttempt) {
        setTimeout(() => setLoading(false), 250);
      }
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
      setMessages((prev) => {
        const map = new Map<string, ClientMessage>();
        for (const m of res.messages) {
          map.set(m.id, m);
        }
        for (const m of prev) {
          map.set(m.id, m);
        }
        return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
      });
    } catch {
      // ignore
    } finally {
      setLoadingEarlier(false);
    }
  };

  const pollMessages = async () => {
    if (document.hidden) return;

    pollTickCountRef.current += 1;
    const isFifthTick = pollTickCountRef.current % 5 === 0;

    try {
      if (isFifthTick) {
        const fullRes = await unimousApi.getMessages(publicCode, undefined, undefined, 50);
        if (fullRes?.messages) {
          setMessages((prev) => {
            const map = new Map<string, ClientMessage>();
            for (const m of prev) {
              map.set(m.id, m);
            }
            for (const m of fullRes.messages) {
              map.set(m.id, m);
            }
            return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
          });
        }
      }

      const currentMsgs = messagesRef.current;
      const newest = currentMsgs[currentMsgs.length - 1];
      const sinceCreatedAt = newest ? newest.ts : 0;
      const sinceId = newest ? newest.id : undefined;

      const sinceRes = await unimousApi.getMessagesSince(publicCode, sinceCreatedAt, sinceId);

      if (sinceRes?.messages && sinceRes.messages.length > 0) {
        setMessages((prev) => {
          const map = new Map<string, ClientMessage>();
          for (const m of prev) {
            map.set(m.id, m);
          }
          let hasNew = false;
          for (const m of sinceRes.messages) {
            if (!map.has(m.id)) {
              hasNew = true;
            }
            map.set(m.id, m);
          }
          if (hasNew) {
            setTimeout(scrollToBottom, 50);
          }
          return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
        });
      }

      if (sinceRes?.status) {
        setRoomData((prev) => (prev ? { ...prev, status: sinceRes.status! } : null));
        if (sinceRes.status === 'UNAVAILABLE') {
          setErrorStatus('UNAVAILABLE');
        }
      }
      if (sinceRes?.participant_count !== undefined) {
        setRoomData((prev) => (prev ? { ...prev, participant_count: sinceRes.participant_count! } : null));
      }

      consecutiveFailuresRef.current = 0;
    } catch (err: any) {
      consecutiveFailuresRef.current += 1;
    }
  };

  useEffect(() => {
    if (!roomData) return;

    let timeoutId: any = null;

    const scheduleNextPoll = () => {
      const intervalMs = consecutiveFailuresRef.current >= 3 ? 5000 : 2000;
      timeoutId = setTimeout(async () => {
        await pollMessages();
        scheduleNextPoll();
      }, intervalMs);
    };

    scheduleNextPoll();

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        pollMessages();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [roomData, publicCode]);

  const scrollToBottom = () => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  };

  // Live countdown update
  useEffect(() => {
    const updateCountdown = () => {
      const targetTime = scheduledData?.opens_at || roomData?.active_until;
      if (!targetTime) return;

      const now = Date.now();
      const diff = targetTime - now;

      if (diff <= 0) {
        setCountdownText('00:00:00');
        if (scheduledData && !roomData) {
          attemptJoin();
        }
        return;
      }

      const hours = Math.floor(diff / (1000 * 60 * 60));
      const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((diff % (1000 * 60)) / 1000);

      const hStr = hours.toString().padStart(2, '0');
      const mStr = mins.toString().padStart(2, '0');
      const sStr = secs.toString().padStart(2, '0');
      setCountdownText(`${hStr}:${mStr}:${sStr}`);
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [scheduledData, roomData]);

  // Cooldown countdown
  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (fileInputRef.current) fileInputRef.current.value = '';

    const currentUploads = roomData?.image_uploads_count || 0;
    const limit = roomData?.image_limit || 1;

    if (currentUploads >= limit) {
      setUpgradeReason(
        `You have used your ${limit} image allowance for this room on the ${currentUser?.plan || 'Free'} plan. Upgrade to Premium for up to 5 image uploads per room.`
      );
      setShowUpgradeModal(true);
      return;
    }

    setProcessingImage(true);
    try {
      const processed = await processImageUpload(file);
      setAttachedImage(processed);
    } catch (err: any) {
      alert(err.message || 'Image processing failed');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!messageInput.trim() && !attachedImage) || sending || cooldownRemaining > 0) return;

    const body = messageInput.trim();
    const isImage = Boolean(attachedImage);
    const imgToSend = attachedImage;

    setSending(true);

    try {
      const res = await unimousApi.sendMessage(publicCode, body, {
        type: isImage ? 'IMAGE' : 'TEXT',
        imageUrl: imgToSend?.dataUrl,
        imageSize: imgToSend?.sizeBytes,
      });

      setMessageInput('');
      setAttachedImage(null);

      if (isImage && roomData) {
        setRoomData({
          ...roomData,
          image_uploads_count: (roomData.image_uploads_count || 0) + 1,
        });
      }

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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const capNum = Number(settingsCap);
    if (isNaN(capNum) || capNum < 2) {
      setSettingsError('Participant limit must be at least 2.');
      return;
    }
    if (capNum > 1100) {
      setSettingsError('Participant limit cannot exceed 1,100.');
      return;
    }
    setSavingSettings(true);
    setSettingsError(null);
    try {
      const res = await unimousApi.updateRoomSettings(publicCode, {
        participant_cap: capNum,
        allow_images: settingsAllowImages,
      });
      setRoomData((prev) =>
        prev
          ? {
              ...prev,
              participant_cap: res.room.participant_cap,
              allow_images: res.room.allow_images !== false,
            }
          : null
      );
      setSettingsSuccess(true);
      setTimeout(() => {
        setSettingsSuccess(false);
        setShowSettingsModal(false);
      }, 700);
    } catch (err: any) {
      setSettingsError(err.message || 'Failed to update settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  // 1. Screen 7: Join Room (successful / connecting)
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[70vh]">
        <div className="text-center space-y-4 max-w-sm mx-auto p-6">
          {/* 3 pulsing vertical pills matching Screen 7 */}
          <div className="flex items-center justify-center gap-2">
            <span className="w-2.5 h-8 bg-[#E5B54F] rounded-full animate-bounce [animation-delay:-0.3s]"></span>
            <span className="w-2.5 h-8 bg-[#E5B54F] rounded-full animate-bounce [animation-delay:-0.15s]"></span>
            <span className="w-2.5 h-8 bg-[#E5B54F] rounded-full animate-bounce"></span>
          </div>
          <div className="space-y-1">
            <h2 className="font-serif text-2xl text-[var(--ink)] font-normal">Joining the room...</h2>
            <p className="text-xs text-[var(--muted)]">You'll be connected shortly.</p>
          </div>
        </div>
      </div>
    );
  }

  // 3. Screen 10: Unavailable / Expired / Capacity reached / Retryable room
  if (errorStatus) {
    if (errorStatus === 'RETRYABLE') {
      return (
        <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden">
          <div className="absolute inset-0 z-0">
            <img
              src={heroImage}
              alt="Background"
              className="w-full h-full object-cover filter blur-md opacity-30 scale-110"
            />
            <div className="absolute inset-0 bg-black/60" />
          </div>

          <div className="relative z-10 max-w-sm w-full mx-4 p-8 bg-[var(--surface)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shadow-sm">
              <RefreshCw className={`w-7 h-7 ${loading ? 'animate-spin' : ''}`} />
            </div>

            <div className="space-y-1">
              <h2 className="font-serif text-3xl text-[var(--ink)] font-normal tracking-tight">
                Couldn't reach the room right now
              </h2>
              <p className="text-sm text-[var(--muted)]">
                Temporary problem reaching the server. Please try again.
              </p>
              {retryCountdown !== null && (
                <p className="text-xs text-[var(--accent)] pt-1 font-mono">
                  Reconnecting automatically in {retryCountdown}s...
                </p>
              )}
            </div>

            <div className="pt-2 space-y-2">
              <button
                onClick={() => attemptJoin(undefined, true)}
                disabled={loading}
                className="w-full py-3 px-6 bg-[#E5B54F] text-[#12110D] font-semibold text-sm rounded-lg hover:bg-[#D4A33E] transition min-h-[46px] active:scale-[0.98] disabled:opacity-50"
              >
                {loading ? 'Connecting...' : 'Try again'}
              </button>
              <button
                onClick={onBackToHome}
                className="w-full py-2.5 px-6 bg-[var(--paper)] border border-[var(--line)] hover:bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] rounded-lg transition min-h-[42px] active:scale-[0.98]"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    const isCapacity = errorStatus === 'CAPACITY';
    const isExpired = errorStatus === 'EXPIRED';

    return (
      <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden">
        {/* Ambient Dusk Background */}
        <div className="absolute inset-0 z-0">
          <img
            src={heroImage}
            alt="Dusk background"
            className="w-full h-full object-cover filter blur-md opacity-30 scale-110"
          />
          <div className="absolute inset-0 bg-black/60" />
        </div>

        {/* Expired / Unavailable Card */}
        <div className="relative z-10 max-w-sm w-full mx-4 p-8 bg-[var(--surface)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 shadow-sm">
            <Clock className="w-7 h-7" />
          </div>

          <div className="space-y-1">
            <h2 className="font-serif text-3xl text-[var(--ink)] font-normal tracking-tight">
              {isCapacity
                ? 'Room is full'
                : isExpired
                ? 'This room has expired'
                : 'Room unavailable'}
            </h2>
            <p className="text-sm text-[var(--muted)]">
              {isCapacity
                ? 'This room has reached its maximum participant capacity.'
                : isExpired
                ? 'The room is no longer available.'
                : 'The room may have expired, been closed, or the link is incorrect.'}
            </p>
          </div>

          <div className="pt-2">
            <button
              onClick={onBackToHome}
              className="w-full py-3 px-6 bg-[var(--paper)] border border-[var(--line)] hover:bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] rounded-lg transition min-h-[46px] active:scale-[0.98]"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Screen 6: Join Room with Password (matching Screen 6 in image)
  if (passwordRequired) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[70vh] p-4">
        <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-8 text-[var(--ink)] shadow-2xl space-y-5 text-center">
          {/* Lock Icon in rounded badge */}
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--ink)] shadow-sm">
            <Lock className="w-7 h-7 text-[var(--muted)]" />
          </div>

          <div className="space-y-1">
            <h2 className="font-serif text-3xl text-[var(--ink)] font-normal tracking-tight">
              Password Protected
            </h2>
            <p className="text-sm text-[var(--muted)]">
              Enter the room password to join the conversation.
            </p>
          </div>

          {passwordError && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-500 text-sm rounded-lg">
              {passwordError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              attemptJoin(passwordInput);
            }}
            className="space-y-4 text-left"
          >
            <div className="relative flex items-center">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-lg focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 text-[var(--muted)] hover:text-[var(--ink)] transition p-1"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="submit"
              className="w-full py-3.5 bg-[#E5B54F] text-[#12110D] font-semibold text-sm sm:text-base rounded-lg hover:bg-[#D4A33E] active:scale-[0.99] transition shadow-sm min-h-[46px]"
            >
              Join Room
            </button>
          </form>

          <button
            onClick={onBackToHome}
            className="text-sm text-[var(--muted)] hover:text-[var(--ink)] transition"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // 5. Screen 9: Scheduled Room (before opening) (matching Screen 9 in image)
  if (scheduledData) {
    const formattedOpens = new Date(scheduledData.opens_at).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    return (
      <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden">
        {/* Ambient Twilight Background */}
        <div className="absolute inset-0 z-0">
          <img
            src={heroImage}
            alt="Twilight background"
            className="w-full h-full object-cover filter blur-md opacity-35 scale-110"
          />
          <div className="absolute inset-0 bg-black/60" />
        </div>

        {/* Scheduled Room Card matching Screen 9 */}
        <div className="relative z-10 max-w-sm w-full mx-4 p-8 bg-[var(--surface)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
            <Clock className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-serif text-3xl text-[var(--ink)] font-normal tracking-tight">
              This room isn't open yet
            </h2>
            <p className="text-sm text-[var(--muted)]">It will open on:</p>
            <p className="font-mono text-base font-semibold text-[var(--ink)] pt-1">
              {formattedOpens}
            </p>
            {countdownText && (
              <p className="font-mono text-sm text-[var(--accent)] font-semibold">
                Countdown: {countdownText}
              </p>
            )}
          </div>

          <div className="pt-2">
            <button
              onClick={onBackToHome}
              className="w-full py-3 px-6 bg-[var(--paper)] border border-[var(--line)] hover:bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] rounded-lg transition min-h-[46px] active:scale-[0.98]"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!roomData) return null;

  const isReadOnly = roomData.status === 'READ_ONLY';

  // 6. Screen 8: Chat Interface (inside a room)
  // USER EXPLICIT REQUIREMENT: "but I like the current chat interface better so leave it and also stick with the current color"
  return (
    <div className="flex-1 flex flex-col max-w-4xl w-full mx-auto px-4 sm:px-6 py-4 h-[calc(100vh-3.5rem)]">
      {/* Editorial Room Header */}
      <header className="border-b border-[var(--line)] pb-4 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <button
                onClick={onBackToHome}
                className="text-[var(--muted)] hover:text-[var(--ink)] transition p-1 -ml-1 sm:hidden"
                title="Back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] tracking-tight truncate">
                {roomData.title}
              </h1>
              {roomData.is_creator && (
                <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 border border-[var(--line)] text-[var(--muted)] rounded-[2px]">
                  HOST
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${isReadOnly ? 'bg-[var(--muted)]' : 'bg-emerald-500'}`} />
                <span className="uppercase">{isReadOnly ? 'READ-ONLY' : 'LIVE'}</span>
              </span>

              <span>CODE: {roomData.public_code}</span>
              <span>{roomData.participant_count} PARTICIPANTS</span>
              <span className="text-[var(--ink)] font-medium">EXPIRES: {countdownText || '--:--:--'}</span>
            </div>
          </div>

          {/* Action buttons: Share, Report Room & Host options */}
          <div className="flex items-center gap-2">
            {/* Screenshot Protection Awareness Badge (Section 19) */}
            <span
              title="Screenshot Protection: Unimous employs technical controls to restrict unauthorized capture where supported. External optical capture cannot be prevented."
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 font-mono text-[10px] text-[var(--muted)] border border-[var(--line)] rounded-[2px] select-none"
            >
              <Shield className="w-3 h-3 text-emerald-500" />
              <span>PROTECTED</span>
            </span>

            <button
              onClick={() => setShowShareModal(true)}
              className="px-3.5 py-2 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] font-mono text-xs uppercase tracking-wider text-[var(--ink)] rounded-lg transition flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            {/* Section 20: Report Entire Room */}
            <button
              onClick={() => setReportingMessage({ id: null, body: `Room: ${roomData.title} (/r/${roomData.public_code})` })}
              className="px-3 py-2 border border-[var(--line)] hover:bg-[var(--surface)] text-[var(--muted)] hover:text-red-500 font-mono text-xs uppercase rounded-lg transition flex items-center gap-1 cursor-pointer active:scale-95"
              title="Report entire room"
            >
              <Flag className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Report</span>
            </button>

            {roomData.is_creator && !isReadOnly && (
              <>
                <button
                  onClick={() => {
                    setSettingsCap(String(roomData.participant_cap || 500));
                    setSettingsAllowImages(roomData.allow_images !== false);
                    setSettingsError(null);
                    setSettingsSuccess(false);
                    setShowSettingsModal(true);
                  }}
                  className="px-3 py-2 border border-[var(--line)] hover:bg-[var(--surface)] hover:text-[#E5B54F] font-mono text-xs uppercase tracking-wider text-[var(--muted)] rounded-lg transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                  title="Room Settings (Host only)"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Settings</span>
                </button>

                <button
                  onClick={handleCloseRoom}
                  className="px-3 py-2 border border-[var(--line)] hover:bg-[var(--surface)] font-mono text-xs uppercase tracking-wider text-[var(--muted)] hover:text-[var(--ink)] rounded-lg transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <PowerOff className="w-3.5 h-3.5" />
                  <span>Close</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Messages Stream: Flat rows, mono identity label + timestamp, hairline separated */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto py-4 space-y-4 font-sans select-text">
        {hasEarlierMessages && messages.length >= 50 && (
          <div className="text-center py-2">
            <button
              onClick={fetchEarlierMessages}
              disabled={loadingEarlier}
              className="font-mono text-xs text-[var(--muted)] hover:text-[var(--ink)] border-b border-[var(--line)] pb-0.5"
            >
              <span>{loadingEarlier ? 'Querying earlier...' : 'Load earlier messages'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center p-8">
            <div className="space-y-1">
              <p className="font-serif text-xl italic text-[var(--muted)]">The floor is open.</p>
              <p className="font-mono text-xs text-[var(--muted)]">
                Messages and images posted here are anonymous to attendees and the host.
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.anon_number === roomData.anon_number;

            return (
              <div
                key={msg.id}
                style={isSelf ? undefined : ({ '--anon-h': anonHue(msg.anon_number) } as React.CSSProperties)}
                className={`group py-1 pl-3 transition-colors ${
                  isSelf
                    ? 'border-l-2 border-[var(--accent)]'
                    : 'anon-border border-l-2'
                }`}
              >
                {/* Header row: Mono identity label + mono timestamp */}
                <div className="flex items-baseline justify-between gap-4 font-mono text-[11px] mb-1">
                  <div className="flex items-baseline gap-2 select-none">
                    <span className={`font-semibold ${isSelf ? 'text-[var(--accent)]' : 'anon-name'}`}>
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

                {/* Message Body & Image Attachment (Sections 15 & 18) */}
                <div className={`leading-relaxed text-base ${msg.hidden ? 'text-[var(--muted)] italic font-mono text-sm' : 'text-[var(--ink)]'}`}>
                  {msg.body && <p className="whitespace-pre-wrap break-words">{msg.body}</p>}
                  {msg.image_url && !msg.hidden && (
                    <div
                      onClick={() => setLightboxImage(msg.image_url!)}
                      className="mt-2 max-w-sm rounded-lg overflow-hidden border border-[var(--line)] cursor-pointer hover:border-[var(--accent)] transition group/img"
                    >
                      <img
                        src={msg.image_url}
                        alt="Shared in room"
                        className="max-h-72 w-auto object-cover group-hover/img:scale-[1.01] transition-transform duration-200"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Composer with Image Upload (Sections 15, 16, 17) */}
      <footer className="shrink-0 pt-3 border-t border-[var(--line)] bg-[var(--paper)]">
        {isReadOnly ? (
          <div className="p-3 text-center font-mono text-xs uppercase tracking-wider text-[var(--muted)] border border-[var(--line)]">
            This session is closed (Read-Only). No additional messages accepted.
          </div>
        ) : (
          <form onSubmit={handleSendMessage} className="space-y-2.5">
            {/* Attached Image Preview */}
            {attachedImage && (
              <div className="flex items-center gap-2.5 p-2 bg-[var(--surface)] border border-[var(--line)] rounded-lg max-w-sm">
                <img
                  src={attachedImage.dataUrl}
                  alt="Attachment preview"
                  className="w-12 h-12 object-cover rounded-md border border-[var(--line)] shrink-0"
                />
                <div className="min-w-0 flex-1 text-xs font-mono">
                  <p className="truncate text-[var(--ink)] font-medium">{attachedImage.originalName}</p>
                  <p className="text-[11px] text-[var(--muted)]">
                    {(attachedImage.sizeBytes / 1024 / 1024).toFixed(2)} MB • Compressed &lt;= 5MB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="p-1.5 text-[var(--muted)] hover:text-red-500 rounded-md transition"
                  title="Remove image"
                >
                  <CloseIcon className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex items-stretch gap-2.5">
              {/* Hidden File Input */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
              />

              {/* Attach Image Button */}
              <button
                type="button"
                onClick={() => {
                  if (roomData?.allow_images === false) {
                    alert('Image uploads have been disabled in this room by the host.');
                    return;
                  }
                  const currentUploads = roomData?.image_uploads_count || 0;
                  const limit = roomData?.image_limit || 1;
                  if (currentUploads >= limit) {
                    setUpgradeReason(
                      `You have reached the maximum ${limit} image upload allowance for this room on the ${currentUser?.plan || 'Free'} plan. Upgrade to Premium for 5 image uploads.`
                    );
                    setShowUpgradeModal(true);
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                disabled={processingImage || cooldownRemaining > 0 || roomData?.allow_images === false}
                className={`px-3.5 bg-[var(--surface)] border border-[var(--line)] ${
                  roomData?.allow_images === false
                    ? 'opacity-30 cursor-not-allowed'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--ink)]'
                } rounded-lg transition flex items-center justify-center shrink-0 min-h-[46px] cursor-pointer active:scale-95`}
                title={
                  roomData?.allow_images === false
                    ? 'Image uploads disabled by room host'
                    : 'Attach Image (Free: 1 image/room, Premium: 5 images/room, max 5 MB)'
                }
              >
                {processingImage ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-[var(--accent)]" />
                ) : (
                  <ImageIcon className="w-4 h-4" />
                )}
              </button>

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
                className="flex-1 bg-[var(--paper)] border border-[var(--line)] px-3.5 py-2.5 text-base text-[var(--ink)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--ink)] rounded-lg"
              />

              <button
                type="submit"
                disabled={(!messageInput.trim() && !attachedImage) || sending || cooldownRemaining > 0}
                className="px-6 py-2.5 bg-[#E5B54F] text-[#12110D] font-semibold text-sm rounded-lg hover:bg-[#D4A33E] active:scale-[0.98] disabled:opacity-40 min-h-[46px] flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <span>Send</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between font-mono text-xs text-[var(--muted)] select-none">
              <div className="flex items-center gap-3">
                <span>{messageInput.length} / 1000 CHARS</span>
                <span>•</span>
                <span>
                  IMAGES: {roomData.image_uploads_count || 0} / {roomData.image_limit || 1}
                </span>
              </div>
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

      {/* Room Link / Share Modal (Screen 4) */}
      <RoomShareModal
        isOpen={showShareModal}
        room={{
          id: roomData.public_code,
          public_code: roomData.public_code,
          title: roomData.title,
          host_id: '',
          participant_cap: roomData.participant_count,
          status: roomData.status,
          created_at: 0,
          active_until: roomData.active_until,
          available_until: roomData.available_until,
        } as any}
        onClose={() => setShowShareModal(false)}
        onEnterRoom={() => setShowShareModal(false)}
      />

      {/* Lightbox Modal for Full Image Inspection */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm cursor-zoom-out"
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img
              src={lightboxImage}
              alt="Full resolution"
              className="max-w-full max-h-[85vh] object-contain rounded-[2px] shadow-2xl"
            />
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute -top-10 right-0 text-white/80 hover:text-white font-mono text-xs uppercase flex items-center gap-1"
            >
              <CloseIcon className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>
      )}

      {/* Upgrade Modal for Premium Limits */}
      <UpgradeModal
        isOpen={showUpgradeModal}
        currentUser={currentUser}
        featureReason={upgradeReason}
        onClose={() => setShowUpgradeModal(false)}
        onUpgraded={(updated) => {
          if (roomData) {
            setRoomData({ ...roomData, image_limit: 5 });
          }
        }}
      />

      {/* Room Settings Modal: Visible only to room creator */}
      {showSettingsModal && roomData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
          <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-6 text-[var(--ink)] shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--line)]">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#E5B54F]" />
                <h3 className="font-serif text-xl font-normal text-[var(--ink)]">Room Settings</h3>
              </div>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)] transition"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--muted)]">
              Host controls for <span className="font-semibold text-[var(--ink)]">{roomData.title}</span>. Visible only to you.
            </p>

            {settingsError && (
              <div className="p-2.5 bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{settingsError}</span>
              </div>
            )}

            {settingsSuccess && (
              <div className="p-2.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs rounded flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>Settings updated successfully!</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-4">
              {/* Participant limit text field with auto-suggestions */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-[var(--muted)]" />
                    <label className="text-xs font-medium text-[var(--ink)]">
                      Participant limit
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={settingsCap}
                    onChange={(e) => setSettingsCap(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Enter limit (e.g. 500)"
                    className={`w-full px-3 py-2 bg-[var(--paper)] border ${
                      Number(settingsCap) > 1100 ? 'border-red-500 text-red-400' : 'border-[var(--line)] text-[var(--ink)]'
                    } text-xs font-mono rounded-[2px] focus:outline-none focus:border-[var(--accent)]`}
                  />

                  {Number(settingsCap) > 1100 && (
                    <p className="text-red-400 font-mono text-[11px] flex items-center gap-1 pt-0.5">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>Participant limit cannot exceed 1,100.</span>
                    </p>
                  )}

                  {Number(settingsCap) < 2 && settingsCap.trim() !== '' && (
                    <p className="text-amber-400 font-mono text-[11px] flex items-center gap-1 pt-0.5">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>Minimum limit is 2 participants.</span>
                    </p>
                  )}

                  {/* Auto suggestions */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-mono text-[var(--muted)]">Suggestions:</span>
                    {[50, 100, 250, 500, 1000, 1100].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setSettingsCap(String(val))}
                        className={`px-2 py-0.5 text-[10px] font-mono rounded border transition ${
                          settingsCap === String(val)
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

              {/* Allow image upload toggle */}
              <div className="flex items-center justify-between pt-2 border-t border-[var(--line)]">
                <div>
                  <span className="text-xs font-medium text-[var(--ink)] block">Allow image upload?</span>
                  <span className="text-[11px] text-[var(--muted)] block">Enable or disable picture sharing in this room</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsAllowImages(!settingsAllowImages)}
                  className={`w-9 h-5 rounded-full transition-colors relative p-0.5 ${
                    settingsAllowImages ? 'bg-[#E5B54F]' : 'bg-[var(--line)]'
                  }`}
                  title="Toggle attendee image uploads"
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-[var(--surface)] transition-transform ${
                      settingsAllowImages ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="px-3 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--ink)] font-mono uppercase"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings || Number(settingsCap) > 1100 || Number(settingsCap) < 2}
                  className="px-4 py-2 bg-[#E5B54F] text-[#12110D] font-medium text-xs font-mono uppercase rounded-[2px] hover:bg-[#D4A33E] disabled:opacity-50 transition"
                >
                  {savingSettings ? 'Saving...' : 'Save Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
