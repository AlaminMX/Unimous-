import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  Maximize2,
  Settings,
  Reply,
  Smile,
  CornerDownRight,
  Plus,
} from 'lucide-react';
import { ApiError, unimousApi } from '../lib/api';
import { MIN_AGE } from '../shared/config';
import { ClientMessage, ClientRoomJoinResponse, ClientScheduledRoomResponse, Profile } from '../types/unimous';
import { ReportModal } from './ReportModal';
import { CrossCheckSetting } from './CrossCheckSetting';
import { ExtendRoomTimeModal } from './ExtendRoomTimeModal';
import { RoomShareModal } from './RoomShareModal';
import { UpgradeModal } from './UpgradeModal';
import { processImageUpload, ProcessedImageResult } from '../lib/imageOptimization';
import heroImage from '../assets/images/unimous_hero_bg.webp';

// Stable per-person color: the same anon number always maps to the same hue for everyone.
// Golden-angle spacing keeps neighbouring/random numbers visually far apart.
const anonHue = (anonNumber: number): number => Math.round((anonNumber * 137.508) % 360);

// Preset quick WhatsApp-style reactions
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// In-app emoji drawer categories
const EMOJI_CATEGORIES = [
  {
    name: 'Unimous Campus',
    emojis: ['🎭', '🎓', '🤫', '⚡', '🏛️', '☕', '💡', '🎯', '🤝', '👀', '🔥', '📚'],
  },
  {
    name: 'Reactions',
    emojis: ['👍', '❤️', '🔥', '😂', '😮', '😢', '🙏', '👏', '🎉', '💯', '✨', '💀', '🤩', '🥳', '🤔', '😎'],
  },
  {
    name: 'Smileys',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😭', '😉', '😊',
      '😇', '🥰', '😍', '🤩', '😘', '😋', '😛', '😜', '🤪', '🤨',
      '🧐', '🤓', '😎', '🥳', '😏', '😒', '😞', '😔', '😟', '😕',
      '🥺', '😢', '😤', '😠', '😡', '🤯', '😳', '🥵', '🥶', '😱',
      '🤗', '🤔', '🤭', '🤫', '😶', '😐', '😑', '😬', '🙄', '🥱', '😴', '🤤', '😵'
    ],
  },
  {
    name: 'Gestures & Hearts',
    emojis: [
      '👍', '👎', '👊', '✊', '🤛', '🤜', '🤞', '✌️', '🤟', '🤘',
      '👌', '🤌', '🤏', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚',
      '🖐️', '🖖', '👋', '🤙', '💪', '✍️', '🙏', '🤝', '👏', '🙌',
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟'
    ],
  },
];

interface RoomViewProps {
  publicCode: string;
  currentUser: Profile | null;
  onOpenAuth: () => void;
  onBackToHome: () => void;
  onBackToMyRooms?: () => void;
  onOpenTerms: () => void;
}

export const RoomView: React.FC<RoomViewProps> = ({
  publicCode,
  currentUser,
  onOpenAuth,
  onBackToHome,
  onBackToMyRooms,
  onOpenTerms,
}) => {
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [roomConsent, setRoomConsent] = useState(false);
  const [joinNotice, setJoinNotice] = useState<boolean | null>(null);
  const [joinNoticeError, setJoinNoticeError] = useState(false);
  const [noticeRetry, setNoticeRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<'RETRYABLE' | 'FULL' | 'UNAVAILABLE' | 'NOT_FOUND' | null>(null);
  const [fullRoomInfo, setFullRoomInfo] = useState<{ cap: number; count: number; title?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');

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
  const [sendError, setSendError] = useState<string | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [hasEarlierMessages, setHasEarlierMessages] = useState(true);

  // Replying / Tagging state (WhatsApp Style)
  const [replyingTo, setReplyingTo] = useState<{ id: string; anon_number: number; body: string } | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);

  // Reactions & Emojis state
  const [activeReactionMenuMessageId, setActiveReactionMenuMessageId] = useState<string | null>(null);
  const [reactionMenuCoord, setReactionMenuCoord] = useState<{ top: number; right: number } | null>(null);
  const queuedReactions = useRef(new Map<string, Promise<void>>());
  const reactionRevisions = useRef(new Map<string, number>());
  const reactionRevision = useRef(0);
  const quickReactionPickerRef = useRef<HTMLDivElement>(null);
  const [reactionFullDrawerMsgId, setReactionFullDrawerMsgId] = useState<string | null>(null);
  const [showComposerEmojiPicker, setShowComposerEmojiPicker] = useState(false);
  const [emojiCategoryTab, setEmojiCategoryTab] = useState<number>(0);
  const composerEmojiPickerRef = useRef<HTMLDivElement>(null);
  const reactionEmojiPickerRef = useRef<HTMLDivElement>(null);

  // Touch swipe gesture tracking for mobile swipe-to-reply & long-press to react
  const [swipingMessageId, setSwipingMessageId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState<number>(0);
  const touchStartXRef = useRef<number>(0);
  const touchStartYRef = useRef<number>(0);
  const isSwipingRef = useRef<boolean>(false);
  const longPressTimerRef = useRef<any>(null);
  const mouseStartXRef = useRef<number>(0);
  const mouseStartYRef = useRef<number>(0);
  const roomHeaderRef = useRef<HTMLElement>(null);

  // Modals
  const [reportingMessage, setReportingMessage] = useState<{ id: string | null; body?: string } | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsCap, setSettingsCap] = useState('500');
  const [settingsAllowImages, setSettingsAllowImages] = useState(true);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [settingsCrossCheck, setSettingsCrossCheck] = useState(false);
  const [approvingMessages, setApprovingMessages] = useState<Set<string>>(() => new Set());
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSuccess, setSettingsSuccess] = useState(false);

  // Image Upload state (Sections 15, 16, 17)
  const [attachedImage, setAttachedImage] = useState<ProcessedImageResult | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Countdown timer and expiration warning state
  const [countdownText, setCountdownText] = useState('');
  const [isRoomExpired, setIsRoomExpired] = useState(false);
  const [warningThresholdAlert, setWarningThresholdAlert] = useState<{
    type: '10m' | '5m' | '2m' | '1m' | 'expired';
    message: string;
    countdown?: string;
  } | null>(null);
  const notifiedThresholdsRef = useRef<{ [key: string]: boolean }>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const receivedThrough = useRef<{ ts: number; id: string } | null>(null);
  const consecutiveFailuresRef = useRef<number>(0);
  const [connectionInterrupted, setConnectionInterrupted] = useState(false);

  // Race guard & retry handling (Task 4)
  const joinAttemptRef = useRef<number>(0);
  const retryTimeoutRef = useRef<any>(null);
  const [retryCount, setRetryCount] = useState<number>(0);
  const [retryCountdown, setRetryCountdown] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      joinAttemptRef.current += 1;
      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
      }
    };
  }, []);

  // Close reaction picker / emoji popup on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      if (composerEmojiPickerRef.current && !composerEmojiPickerRef.current.contains(target)) {
        setShowComposerEmojiPicker(false);
      }
      if (reactionEmojiPickerRef.current && !reactionEmojiPickerRef.current.contains(target)) {
        setReactionFullDrawerMsgId(null);
      }
      if (activeReactionMenuMessageId) {
        if (!target.closest('.reaction-menu-container')) {
          setActiveReactionMenuMessageId(null);
          setReactionMenuCoord(null);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [activeReactionMenuMessageId]);

  useEffect(() => {
    if (activeReactionMenuMessageId) quickReactionPickerRef.current?.querySelector('button')?.focus({ preventScroll: true });
    if (reactionFullDrawerMsgId) reactionEmojiPickerRef.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [activeReactionMenuMessageId, reactionFullDrawerMsgId]);

  // Dismiss quick reaction popover if messages container scrolls or window resizes
  useEffect(() => {
    const container = messagesContainerRef.current;
    const handleDismiss = () => {
      if (activeReactionMenuMessageId) {
        setActiveReactionMenuMessageId(null);
        setReactionMenuCoord(null);
      }
    };
    if (container) {
      container.addEventListener('scroll', handleDismiss, { passive: true });
    }
    window.addEventListener('resize', handleDismiss);
    return () => {
      if (container) {
        container.removeEventListener('scroll', handleDismiss);
      }
      window.removeEventListener('resize', handleDismiss);
    };
  }, [activeReactionMenuMessageId]);

  useEffect(() => {
    let cancelled = false;
    setJoinNoticeError(false);
    unimousApi.getRoomJoinNotice(publicCode).then(result => {
      if (!cancelled) setJoinNotice(result.cross_check);
    }).catch(error => {
      if (cancelled) return;
      if (error instanceof ApiError && error.status === 404) setJoinNotice(false);
      else setJoinNoticeError(true);
    });
    return () => { cancelled = true; };
  }, [publicCode, noticeRetry]);

  useEffect(() => {
    if (!roomConsent) return;
    // Do not re-join if already joined for this room with the same identity
    if (roomData && roomData.public_code === publicCode && roomData.participant_key === (currentUser?.id || roomData.participant_key)) {
      return;
    }
    attemptJoin();
  }, [roomConsent, publicCode, currentUser?.id]);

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
    if (!roomConsent) return;
    if (isManualRetry) {
      setRetryCount(0);
      setRetryCountdown(null);
    }
    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }

    const currentAttempt = ++joinAttemptRef.current;
    setConnectionInterrupted(false);
    consecutiveFailuresRef.current = 0;
    setLoading(true);
    setPasswordError(null);

    try {
      const res = await unimousApi.joinRoom(publicCode, roomConsent, pwd, joinNotice === true);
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

        receivedThrough.current = null;
        await fetchInitialMessages(currentAttempt);
      }
    } catch (err: any) {
      if (joinAttemptRef.current !== currentAttempt) return;

      const code = err?.code || err?.data?.code;
      const status = err?.status;
      const message = err?.message || '';

      const reason = err?.data?.reason;

      if (code === 'CROSS_CHECK_NOTICE_REQUIRED') {
        setJoinNotice(true);
        setAgeConfirmed(false);
        setRoomConsent(false);
        setRoomData(null);
        setMessages([]);
      } else if (code === 'PASSWORD_REQUIRED' || message === 'PASSWORD_REQUIRED') {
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
      } else if (
        code === 'ROOM_FULL' ||
        message.toLowerCase().includes('room is full') ||
        message.toLowerCase().includes('maximum participant capacity') ||
        message.toLowerCase().includes('capacity reached')
      ) {
        // Restriction: Room is full (only restriction left, and only when room is actually full)
        setFullRoomInfo({
          cap: err?.data?.participant_cap || 10,
          count: err?.data?.participant_count || err?.data?.participant_cap || 10,
          title: err?.data?.title,
        });
        setErrorStatus('FULL');
      } else if (
        (status === 410 && (code === 'ROOM_UNAVAILABLE' || code === 'ROOM_DELETED')) ||
        reason === 'PASSED_24H' ||
        message.includes('passed the 24-hour mark') ||
        message.includes('expired more than 24 hours ago')
      ) {
        // Restriction: Room Unavailable (only for rooms that have passed the 24hrs mark)
        setErrorStatus('UNAVAILABLE');
      } else if (
        reason === 'NOT_FOUND' ||
        code === 'ROOM_NOT_FOUND' ||
        (status === 404 && (message.includes('not found') || message.includes('does not exist') || !reason))
      ) {
        // Room not found (bad link or code does not exist)
        setErrorStatus('NOT_FOUND');
      } else {
        // Proper error handling for actual errors (network loss, 500/503 errors).
        // Never show "Room Unavailable" for a server or connection glitch!
        setErrorMessage(message || 'Unable to connect to room. Please check your connection or try again.');
        setErrorStatus('RETRYABLE');
        if (code !== 'SESSION_EXPIRED') scheduleAutoRetry();
      }
    } finally {
      if (joinAttemptRef.current === currentAttempt) {
        setTimeout(() => setLoading(false), 250);
      }
    }
  };

  const fetchInitialMessages = async (attempt = joinAttemptRef.current) => {
    try {
      const res = await unimousApi.getMessages(publicCode, undefined, undefined, 50);
      if (attempt !== joinAttemptRef.current) return;
      const last = res.messages[res.messages.length - 1];
      if (!receivedThrough.current && last) receivedThrough.current = { id: last.id, ts: last.feed_ts ?? last.ts };
      setMessages(previous => {
        const merged = new Map(previous.map(message => [message.id, message]));
        res.messages.forEach(message => merged.set(message.id, message));
        return [...merged.values()].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
      });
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
    const earliest = messages.reduce((first, message) =>
      (message.feed_ts ?? message.ts) < (first.feed_ts ?? first.ts) ? message : first,
    );
    setLoadingEarlier(true);
    try {
      const res = await unimousApi.getMessages(publicCode, earliest.feed_ts ?? earliest.ts, earliest.id, 50);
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

  const hasJoined = Boolean(roomData) && !loading;
  const readOnly = roomData?.status !== 'ACTIVE';
  useEffect(() => {
    if (!hasJoined) return;

    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout>;
    let lastReconcile = Date.now();

    const synchronize = async () => {
      if (stopped || document.hidden || inFlight) return;
      clearTimeout(timer);
      inFlight = true;
      const cursor = receivedThrough.current;
      try {
        const result = await unimousApi.getMessagesSince(publicCode, cursor?.ts ?? 0, cursor?.id);
        if (stopped) return;
        const incoming = result.messages;
        if (incoming.length) {
          const last = incoming[incoming.length - 1];
          const feedTime = last.feed_ts ?? last.ts;
          if (!cursor || feedTime > cursor.ts) receivedThrough.current = { id: last.id, ts: feedTime };
          const transcript = messagesContainerRef.current;
          const nearBottom = transcript && transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 80;
          setMessages(previous => {
            const merged = new Map(previous.map(message => [message.id, message]));
            let changed = false;
            for (const message of incoming) {
              const current = merged.get(message.id);
              if (!current || (current.pending_approval && !message.pending_approval)
                || (message.own_cross_check && current.feed_ts !== message.feed_ts)) {
                merged.set(message.id, message);
                changed = true;
              }
            }
            if (!changed) return previous;
            return [...merged.values()].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
          });
          if (nearBottom && incoming.some(message => !cursor || message.ts > cursor.ts)) {
            requestAnimationFrame(scrollToBottom);
          }
        }

        if (result.status === 'UNAVAILABLE') setErrorStatus('UNAVAILABLE');
        setRoomData(previous => {
          if (!previous) return previous;
          const activeUntil = Math.max(previous.active_until, result.active_until ?? previous.active_until);
          const staleDeadline = result.active_until !== undefined && result.active_until < previous.active_until;
          const staleActiveStatus = result.status === 'ACTIVE' && previous.status !== 'ACTIVE'
            && activeUntil === previous.active_until;
          const status = staleDeadline || staleActiveStatus ? previous.status : result.status ?? previous.status;
          const crossCheck = result.cross_check ?? previous.cross_check;
          const count = result.participant_count ?? previous.participant_count;
          if (activeUntil === previous.active_until && status === previous.status
            && crossCheck === previous.cross_check && count === previous.participant_count) return previous;
          return { ...previous, active_until: activeUntil, status, cross_check: crossCheck, participant_count: count };
        });


        consecutiveFailuresRef.current = 0;
        setConnectionInterrupted(false);
      } catch (error: any) {
        if (stopped) return;
        if (error?.code === 'PASSWORD_REQUIRED' || error?.code === 'JOIN_REQUIRED') {
          setRoomData(null);
          setMessages([]);
          void attemptJoin();
        } else if (error?.code === 'SESSION_EXPIRED' || error?.code === 'ROOM_UNAVAILABLE') {
          setRoomData(null);
          setMessages([]);
          setErrorMessage(error.message);
          setErrorStatus(error.code === 'ROOM_UNAVAILABLE' ? 'UNAVAILABLE' : 'RETRYABLE');
        } else {
          consecutiveFailuresRef.current += 1;
          if (consecutiveFailuresRef.current >= 2) setConnectionInterrupted(true);
        }
      } finally {
        inFlight = false;
        if (!stopped && !document.hidden) {
          const delay = consecutiveFailuresRef.current >= 3 ? 5000 : readOnly ? 3500 : 650;
          timer = setTimeout(synchronize, delay);
        }
      }

      // Existing reactions and moderated messages need occasional full reconciliation.
      if (stopped || document.hidden || Date.now() - lastReconcile < 10000) return;
      lastReconcile = Date.now();
      const beforeRead = reactionRevision.current;
      try {
        const result = await unimousApi.getMessages(publicCode, undefined, undefined, 50);
        if (stopped) return;
        setMessages(previous => {
          const merged = new Map(previous.map(message => [message.id, message]));
          for (const message of result.messages) {
            const current = merged.get(message.id);
            if (current && !current.pending_approval && message.pending_approval) continue;
            if (!message.hidden && current && (reactionRevisions.current.get(message.id) ?? 0) > beforeRead) {
              merged.set(message.id, { ...message, reactions: current.reactions, user_reactions: current.user_reactions });
            } else {
              merged.set(message.id, message);
            }
          }
          return [...merged.values()].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
        });
      } catch {
        // The incremental feed continues even if reconciliation fails.
      }
    };

    const resume = () => {
      if (document.hidden) clearTimeout(timer);
      else void synchronize();
    };
    void synchronize();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [hasJoined, publicCode, readOnly, roomConsent]);

  const scrollToBottom = () => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    notifiedThresholdsRef.current = {};
  }, [roomData?.active_until]);

  // Live countdown and expiration warning update
  useEffect(() => {
    const updateCountdown = () => {
      const targetTime = scheduledData?.opens_at || roomData?.active_until || (roomData as any)?.expires_at;
      if (!targetTime) return;

      const now = Date.now();
      const diffMs = targetTime - now;
      const diffSec = Math.floor(diffMs / 1000);

      // Handle Scheduled Room Countdown
      if (scheduledData && !roomData) {
        if (diffMs <= 0) {
          setCountdownText('00:00:00');
          attemptJoin();
          return;
        }
        const hours = Math.floor(diffMs / (1000 * 60 * 60));
        const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        const secs = Math.floor((diffMs % (1000 * 60)) / 1000);
        setCountdownText(
          `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
        );
        return;
      }

      // Handle Active / Expired Room
      if (roomData) {
        if (diffMs <= 0 || roomData.status === 'EXPIRED' || roomData.status === 'READ_ONLY') {
          setIsRoomExpired(true);
          setCountdownText('EXPIRED');
          setWarningThresholdAlert({
            type: 'expired',
            message: 'This room has reached its scheduled expiration time. Messaging is closed.',
          });
          if (!notifiedThresholdsRef.current['expired']) {
            notifiedThresholdsRef.current['expired'] = true;
            if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
          }
          return;
        }

        setIsRoomExpired(false);

        const hours = Math.floor(diffMs / (1000 * 60 * 60));
        const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        const secs = Math.floor((diffMs % (1000 * 60)) / 1000);
        const formatted = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        setCountdownText(formatted);

        // Warning Thresholds:
        // 1. <= 1 min (60s down to 1s) - Active 1-minute countdown ticker before locking
        if (diffSec <= 60 && diffSec > 0) {
          const secStr = diffSec.toString().padStart(2, '0');
          setWarningThresholdAlert({
            type: '1m',
            message: `Room closing in 00:${secStr} — Messaging locks permanently at 00:00!`,
            countdown: `00:${secStr}`,
          });
          if (!notifiedThresholdsRef.current['1m']) {
            notifiedThresholdsRef.current['1m'] = true;
            if (navigator.vibrate) navigator.vibrate(200);
          }
        }
        // 2. <= 2 min (120s down to 61s) - 2 min warning
        else if (diffSec <= 120 && diffSec > 60) {
          const sRem = (diffSec - 60).toString().padStart(2, '0');
          setWarningThresholdAlert({
            type: '2m',
            message: `⚠️ 2 minutes remaining: Room closes in 1m ${sRem}s! Messages will lock shortly.`,
            countdown: `01:${sRem}`,
          });
          if (!notifiedThresholdsRef.current['2m']) {
            notifiedThresholdsRef.current['2m'] = true;
            if (navigator.vibrate) navigator.vibrate(100);
          }
        }
        // 3. <= 5 min (300s down to 121s) - 5 min warning
        else if (diffSec <= 300 && diffSec > 120) {
          const mRem = Math.floor(diffSec / 60);
          const sRem = (diffSec % 60).toString().padStart(2, '0');
          setWarningThresholdAlert({
            type: '5m',
            message: `⚠️ 5 minutes remaining before this room closes. Please wrap up your discussion.`,
            countdown: `0${mRem}:${sRem}`,
          });
          if (!notifiedThresholdsRef.current['5m']) {
            notifiedThresholdsRef.current['5m'] = true;
            if (navigator.vibrate) navigator.vibrate(50);
          }
        }
        // 4. <= 10 min (600s down to 301s) - 10 min warning
        else if (diffSec <= 600 && diffSec > 300) {
          const mRem = Math.floor(diffSec / 60);
          const sRem = (diffSec % 60).toString().padStart(2, '0');
          setWarningThresholdAlert({
            type: '10m',
            message: `⚠️ 10 minutes remaining: Room scheduled to close in ${mRem}m ${sRem}s.`,
            countdown: `${mRem.toString().padStart(2, '0')}:${sRem}`,
          });
          if (!notifiedThresholdsRef.current['10m']) {
            notifiedThresholdsRef.current['10m'] = true;
          }
        } else {
          setWarningThresholdAlert(null);
        }
      }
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

  // Open quick reaction popover with smart coordinates so it hovers over anything and is never hidden
  const openReactionMenu = (msgId: string) => {
    const message = messages.find(item => item.id === msgId);
    if (message?.pending_approval || message?.own_cross_check) return;
    setActiveReactionMenuMessageId(msgId);
    if (navigator.vibrate) {
      navigator.vibrate(40);
    }
    const headerBottom = roomHeaderRef.current
      ? roomHeaderRef.current.getBoundingClientRect().bottom
      : 110;

    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      const rect = el.getBoundingClientRect();
      // If the message is near the top header (rect.top - 48 < headerBottom):
      // Positioning it above the message would place it under/behind the header!
      // In that case, position it right below the header / over the top of the message so it is fully visible and hovers over anything!
      const isNearHeader = rect.top - 48 < headerBottom;
      const top = isNearHeader
        ? Math.max(headerBottom + 8, rect.top + 8)
        : Math.max(headerBottom + 8, rect.top - 46);

      const right = Math.max(12, Math.min(window.innerWidth - 60, window.innerWidth - rect.right + 12));
      setReactionMenuCoord({ top, right });
    } else {
      setReactionMenuCoord({ top: headerBottom + 12, right: 16 });
    }
  };

  // Start replying to a message (Tagging)
  const handleStartReply = (msg: ClientMessage) => {
    if (msg.pending_approval || msg.own_cross_check) return;
    setReplyingTo({
      id: msg.id,
      anon_number: msg.anon_number,
      body: msg.body || (msg.type === 'IMAGE' ? '[Image]' : ''),
    });
    setActiveReactionMenuMessageId(null);
    setReactionMenuCoord(null);
    if (navigator.vibrate) {
      navigator.vibrate(25);
    }
    setTimeout(() => {
      messageInputRef.current?.focus({ preventScroll: true });
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    }, 50);
  };

  const handleCancelReply = () => {
    setReplyingTo(null);
  };

  const handleScrollToMessage = (targetMsgId: string) => {
    const el = document.getElementById(`msg-${targetMsgId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMessageId(targetMsgId);
      setTimeout(() => {
        setHighlightedMessageId(null);
      }, 2000);
    }
  };

  const handleToggleReaction = (messageId: string, emoji: string, selected: boolean) => {
    const pending = queuedReactions.current;
    const write = (pending.get(messageId) ?? Promise.resolve()).then(async () => {
      const res = await unimousApi.reactToMessage(publicCode, messageId, emoji, selected);
      reactionRevisions.current.set(messageId, ++reactionRevision.current);
      setMessages(previous => previous.map(message => message.id === messageId
        ? { ...message, reactions: res.reactions, user_reactions: res.user_reactions }
        : message));
    }).catch(error => {
      alert(error instanceof Error ? error.message : 'Could not update reaction.');
    }).finally(() => {
      if (pending.get(messageId) === write) pending.delete(messageId);
    });
    pending.set(messageId, write);
  };

  // Insert emoji from in-app composer keyboard into messageInput (Composer ONLY)
  const handleInsertComposerEmoji = (emoji: string) => {
    setMessageInput((prev) => prev + emoji);
    messageInputRef.current?.focus();
  };

  // React to a message using full reaction drawer (Reaction ONLY - never touches text input)
  const handleSelectReactionEmoji = (emoji: string) => {
    if (reactionFullDrawerMsgId) {
      const target = messages.find(message => message.id === reactionFullDrawerMsgId);
      handleToggleReaction(reactionFullDrawerMsgId, emoji, !target?.user_reactions?.includes(emoji));
    }
  };

  // Touch handlers for WhatsApp-style swipe-to-reply gesture & long-press to react
  const handleTouchStart = (e: React.TouchEvent, msg: ClientMessage) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isSwipingRef.current = false;

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    if (!msg.hidden && roomData?.status !== 'READ_ONLY' && !isRoomExpired) {
      longPressTimerRef.current = setTimeout(() => {
        openReactionMenu(msg.id);
      }, 420);
    }
  };

  const handleTouchMove = (e: React.TouchEvent, msg: ClientMessage) => {
    const deltaX = e.touches[0].clientX - touchStartXRef.current;
    const deltaY = e.touches[0].clientY - touchStartYRef.current;

    // Cancel long-press if finger moved significantly
    if (Math.abs(deltaX) > 10 || Math.abs(deltaY) > 10) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    // Only allow horizontal swipe right if horizontal movement exceeds vertical
    if (deltaX > 8 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2 && !msg.hidden && roomData?.status !== 'READ_ONLY' && !isRoomExpired) {
      isSwipingRef.current = true;
      setSwipingMessageId(msg.id);
      const clampedOffset = Math.min(65, Math.max(0, deltaX * 0.75));
      setSwipeOffset(clampedOffset);
    }
  };

  const handleTouchEnd = (msg: ClientMessage) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (swipingMessageId === msg.id && swipeOffset >= 36 && !isRoomExpired) {
      handleStartReply(msg);
    }
    setSwipingMessageId(null);
    setSwipeOffset(0);
    isSwipingRef.current = false;
  };

  // Mouse handlers for desktop long-press & right-click to react
  const handleMouseDown = (e: React.MouseEvent, msg: ClientMessage) => {
    if (e.button !== 0 || msg.hidden || roomData?.status === 'READ_ONLY' || isRoomExpired) return;
    mouseStartXRef.current = e.clientX;
    mouseStartYRef.current = e.clientY;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      openReactionMenu(msg.id);
    }, 450);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const deltaX = Math.abs(e.clientX - mouseStartXRef.current);
    const deltaY = Math.abs(e.clientY - mouseStartYRef.current);
    if (deltaX > 8 || deltaY > 8) {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  };

  const handleMouseUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleContextMenu = (e: React.MouseEvent, msg: ClientMessage) => {
    if (msg.hidden || roomData?.status === 'READ_ONLY' || isRoomExpired) return;
    e.preventDefault();
    openReactionMenu(msg.id);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRoomExpired || roomData?.status === 'EXPIRED' || roomData?.status === 'READ_ONLY') {
      setSendError('This room has closed. New messages cannot be sent.');
      return;
    }
    if ((!messageInput.trim() && !attachedImage) || sending || cooldownRemaining > 0) return;

    const draft = messageInput;
    const body = draft.trim();
    const isImage = Boolean(attachedImage);
    const imgToSend = attachedImage;
    const currentReplyTo = replyingTo;

    setSendError(null);
    setSending(true);

    try {
      const res = await unimousApi.sendMessage(publicCode, body, {
        type: isImage ? 'IMAGE' : 'TEXT',
        imageUrl: imgToSend?.dataUrl,
        imageSize: imgToSend?.sizeBytes,
        replyTo: currentReplyTo,
      });

      setMessageInput(value => value === draft ? '' : value);
      setAttachedImage(image => image === imgToSend ? null : image);
      setReplyingTo(reply => reply === currentReplyTo ? null : reply);
      setShowComposerEmojiPicker(false);
      setReactionFullDrawerMsgId(null);

      if (isImage) {
        setRoomData(previous => previous && ({
          ...previous,
          image_uploads_count: (previous.image_uploads_count || 0) + 1,
        }));
      }

      const message = res.message;
      if (message) {
        setMessages(previous => previous.some(item => item.id === message.id) ? previous
          : [...previous, message].sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)));
      }

      const intervalSec = roomData?.slow_mode ? 3 : 1;
      setCooldownRemaining(intervalSec);
      setTimeout(scrollToBottom, 50);
    } catch (err: any) {
      setSendError(err.message || 'Could not send message. Try again.');
    } finally {
      setSending(false);
    }
  };

  const handleApprove = async (message: ClientMessage) => {
    if (approvingMessages.has(message.id)) return;
    setApprovalError(null);
    setApprovingMessages(previous => new Set(previous).add(message.id));
    try {
      const approval = await unimousApi.approveMessage(publicCode, message.id);
      setMessages(previous => previous.map(item => item.id === approval.id ? { ...item, ...approval } : item)
        .sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id)));
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : 'Could not approve the message.');
    } finally {
      setApprovingMessages(previous => {
        const next = new Set(previous);
        next.delete(message.id);
        return next;
      });
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/r/${publicCode}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setShowShareModal(true);
    }
  };

  const handleCloseRoom = async () => {
    if (!confirm('Close this room? It will transition immediately to Read-Only.')) {
      return;
    }
    try {
      await unimousApi.closeRoom(publicCode);
      setRoomData((prev) => (prev ? { ...prev, status: 'READ_ONLY' } : null));
      setIsRoomExpired(true);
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
        cross_check: settingsCrossCheck,
      });
      setRoomData((prev) =>
        prev
          ? {
              ...prev,
              participant_cap: res.room.participant_cap,
              allow_images: res.room.allow_images !== false,
              cross_check: res.room.cross_check,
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

  if (!roomConsent) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <form
          className="mx-auto mt-12 w-full max-w-md space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"
          onSubmit={event => {
            event.preventDefault();
            if (ageConfirmed && joinNotice !== null) setRoomConsent(true);
          }}
        >
          <h1 className="font-serif text-2xl">Before you join</h1>
          {joinNotice === true && (
            <p className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-3 text-sm leading-relaxed">
              <strong>Cross-check is on.</strong> If you send a message as a participant, only the room creator can see it until they approve it. You’ll see your own message right away. Other participants see it only after approval, and your chat won’t show an approval status.
            </p>
          )}
          {joinNotice === null && (joinNoticeError
            ? <div role="alert" className="text-sm">Could not load the room details. <button type="button" className="underline" onClick={() => setNoticeRetry(value => value + 1)}>Retry</button></div>
            : <p role="status" className="text-sm text-[var(--muted)]">Checking room details…</p>)}
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--accent)]" checked={ageConfirmed}
              onChange={event => setAgeConfirmed(event.target.checked)} required />
            <span>I confirm that I am at least {MIN_AGE} years old and accept the Unimous Terms.</span>
          </label>
          <button type="button" onClick={onOpenTerms} className="text-sm underline">Read the Unimous Terms</button>
          <button type="submit" disabled={!ageConfirmed || joinNotice === null} className="btn-gold-glow w-full rounded-xl px-4 py-3 text-sm disabled:opacity-50">
            Join room
          </button>
          <button type="button" onClick={onBackToHome} className="w-full py-2 text-sm text-[var(--muted)]">Back to home</button>
        </form>
      </div>
    );
  }

  // 1. Screen 7: Join Room (successful / connecting)
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[70vh]">
        <div className="text-center space-y-4 max-w-sm mx-auto p-6">
          {/* 3 pulsing vertical pills matching Screen 7 */}
          <div className="flex items-center justify-center gap-2">
            <span className="w-2.5 h-8 bg-gradient-to-b from-[#FCE192] to-[#D4AF37] rounded-full animate-bounce [animation-delay:-0.3s] shadow-[0_0_12px_rgba(212,175,55,0.6)]"></span>
            <span className="w-2.5 h-8 bg-gradient-to-b from-[#FCE192] to-[#D4AF37] rounded-full animate-bounce [animation-delay:-0.15s] shadow-[0_0_12px_rgba(212,175,55,0.6)]"></span>
            <span className="w-2.5 h-8 bg-gradient-to-b from-[#FCE192] to-[#D4AF37] rounded-full animate-bounce shadow-[0_0_12px_rgba(212,175,55,0.6)]"></span>
          </div>
          <div className="space-y-1">
            <h2 className="font-serif text-2xl text-[var(--ink)] font-normal">Joining the room...</h2>
            <p className="text-xs text-[var(--muted)]">You'll be connected shortly.</p>
          </div>
        </div>
      </div>
    );
  }

  // 3. Error states: Room is Full / Room Unavailable (24h) / Room Not Found / Connection Retry
  if (errorStatus) {
    if (errorStatus === 'FULL') {
      const cap = fullRoomInfo?.cap || 10;
      return (
        <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden p-4">
          <div className="relative z-10 max-w-sm w-full p-6 sm:p-8 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center text-[#D4AF37] shadow-sm">
              <Users className="w-7 h-7 text-[#D4AF37]" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] font-normal tracking-tight">
                Room is Full
              </h2>
              <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                This room has reached its set limit of {cap} participants.
              </p>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[var(--paper)] border border-[var(--line)] rounded-full text-xs font-medium text-[var(--ink)]">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span>{cap} of {cap} spots occupied</span>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <button
                onClick={() => attemptJoin(undefined, true)}
                disabled={loading}
                className="btn-gold-glow w-full py-3 px-6 text-sm rounded-xl min-h-[46px] cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Checking...' : 'Check Again'}
              </button>
              <button
                onClick={onBackToHome}
                className="w-full py-2.5 px-6 bg-[var(--paper)] border border-[var(--line)] hover:bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] rounded-xl transition min-h-[42px] active:scale-[0.98] cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (errorStatus === 'UNAVAILABLE') {
      return (
        <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden p-4">
          <div className="relative z-10 max-w-sm w-full p-6 sm:p-8 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--muted)] shadow-sm">
              <Clock className="w-7 h-7 text-[#D4AF37]" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] font-normal tracking-tight">
                Room Unavailable
              </h2>
              <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                This room is no longer available. Room links last up to 24 hours from creation.
              </p>
            </div>

            <div className="pt-2">
              <button
                onClick={onBackToMyRooms || onBackToHome}
                className="btn-gold-glow w-full py-3 px-6 text-sm rounded-xl min-h-[46px] cursor-pointer flex items-center justify-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (errorStatus === 'NOT_FOUND') {
      return (
        <div className="relative flex-1 flex items-center justify-center min-h-[75vh] overflow-hidden p-4">
          <div className="relative z-10 max-w-sm w-full p-6 sm:p-8 bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-2xl text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--muted)] shadow-sm">
              <AlertCircle className="w-7 h-7 text-[#D4AF37]" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] font-normal tracking-tight">
                Room Not Found
              </h2>
              <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                This room does not exist or the link was mistyped.
              </p>
            </div>

            <div className="pt-2">
              <button
                onClick={onBackToHome}
                className="btn-gold-glow w-full py-3 px-6 text-sm rounded-xl min-h-[46px] cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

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
                {errorMessage || 'Temporary problem reaching the server. Please try again.'}
              </p>
              {retryCountdown !== null && (
                <p className="text-xs text-[#D4AF37] pt-1 font-mono">
                  Reconnecting automatically in {retryCountdown}s...
                </p>
              )}
            </div>

            <div className="pt-2 space-y-2">
              <button
                onClick={() => attemptJoin(undefined, true)}
                disabled={loading}
                className="btn-gold-glow w-full py-3 px-6 text-sm rounded-xl min-h-[46px] cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Connecting...' : 'Try again'}
              </button>
              <button
                onClick={onBackToHome}
                className="w-full py-2.5 px-6 bg-[var(--paper)] border border-[var(--line)] hover:bg-[var(--surface)] text-sm font-semibold text-[var(--ink)] rounded-xl transition min-h-[42px] active:scale-[0.98] cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }
  }

  // 4. Screen 6: Join Room with Password (matching Screen 6 in image)
  if (passwordRequired) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[70vh] p-4">
        <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-8 text-[var(--ink)] shadow-2xl space-y-5 text-center">
          {/* Lock Icon in rounded badge */}
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[var(--paper)] border border-[var(--line)] flex items-center justify-center text-[var(--ink)] shadow-sm">
            <Lock className="w-7 h-7 text-[#D4AF37]" />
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
                className="w-full px-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-sm rounded-xl focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 text-[var(--muted)] hover:text-[var(--ink)] transition p-1 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="submit"
              className="btn-gold-glow w-full py-3.5 text-sm sm:text-base rounded-xl transition shadow-sm min-h-[46px] cursor-pointer"
            >
              Join Room
            </button>
          </form>

          <button
            onClick={onBackToHome}
            className="text-sm text-[var(--muted)] hover:text-[var(--ink)] transition cursor-pointer"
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
  const canChat = roomData.status === 'ACTIVE' && !isRoomExpired;
  const handleChatKeys = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      const id = activeReactionMenuMessageId || reactionFullDrawerMsgId;
      if (id) document.getElementById(`msg-${id}`)?.focus({ preventScroll: true });
      setActiveReactionMenuMessageId(null);
      setReactionMenuCoord(null);
      setReactionFullDrawerMsgId(null);
      setShowComposerEmojiPicker(false);
      if (!id && replyingTo) handleCancelReply();
    } else if (canChat && event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !(event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) {
      event.preventDefault();
      messageInputRef.current?.focus();
    }
  };


  const pendingCount = roomData.is_creator ? messages.filter(message => message.pending_approval && !message.hidden).length : 0;
  const roomEnded = isReadOnly || isRoomExpired || roomData.status === 'EXPIRED';
  const roomActionClass = 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] transition hover:bg-[var(--surface)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] cursor-pointer';

  return (
    <div onKeyDown={handleChatKeys} className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden sm:border-x sm:border-[var(--line)]">
      <header ref={roomHeaderRef} className="shrink-0 border-b border-[var(--line)] px-3 pb-2 pt-3 sm:px-5">
        <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
          <button type="button" onClick={onBackToHome} className={roomActionClass} aria-label="Back to home">
            <ArrowLeft className="size-5" />
          </button>
          <div className="min-w-0 text-center">
            <h1 className="truncate font-serif text-xl tracking-tight sm:text-2xl" title={roomData.title}>{roomData.title}</h1>
            <p className={`mt-0.5 text-xs tabular-nums ${roomEnded || warningThresholdAlert?.type === '1m' ? 'text-red-400' : 'text-[var(--muted)]'}`}>
              {roomEnded ? 'Room closed · Read only' : countdownText ? `${countdownText} left` : 'Live room'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            className={roomActionClass}
            aria-label={copiedLink ? 'Invite link copied' : 'Copy invite link'}
            title={copiedLink ? 'Link copied' : 'Copy invite link'}
          >
            {copiedLink ? <Check className="size-5 text-[var(--accent)]" /> : <Copy className="size-5" />}
          </button>
          <span role="status" className="sr-only">{copiedLink ? 'Invite link copied' : ''}</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="min-w-0 text-xs text-[var(--muted)]">
            {roomData.participant_count} {roomData.participant_count === 1 ? 'participant' : 'participants'} online
            {roomData.is_creator && ' · Host'}
          </span>
          <div className="flex shrink-0 items-center">
            <button type="button" onClick={() => setShowShareModal(true)} className={roomActionClass} aria-label="Share room" title="Share room">
              <Share2 className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setReportingMessage({ id: null, body: `Room: ${roomData.title} (/r/${roomData.public_code})` })}
              className={roomActionClass}
              aria-label="Report room"
              title="Report room"
            >
              <Flag className="size-4" />
            </button>
            {roomData.is_creator && !roomEnded && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsCap(String(roomData.participant_cap || 500));
                    setSettingsAllowImages(roomData.allow_images !== false);
                    setSettingsCrossCheck(roomData.cross_check === true);
                    setSettingsError(null);
                    setSettingsSuccess(false);
                    setShowSettingsModal(true);
                  }}
                  className={roomActionClass}
                  aria-label="Room settings"
                  title="Room settings"
                >
                  <Settings className="size-4" />
                </button>
                <button type="button" onClick={() => setShowExtendModal(true)} className={roomActionClass}
                  aria-label="Extend room time" title="Extend room time">
                  <Clock className="size-4" />
                </button>
                <button type="button" onClick={handleCloseRoom} className={roomActionClass} aria-label="Close room" title="Close room">
                  <PowerOff className="size-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {canChat && pendingCount > 0 && (
        <p className="border-b border-[var(--line)] px-3 py-2 text-xs text-[var(--muted)] sm:px-5">
          {pendingCount} awaiting approval
        </p>
      )}
      {approvalError && <p role="alert" className="px-3 py-2 text-sm text-red-500">{approvalError}</p>}

      {connectionInterrupted && (
        <p role="status" className="px-3 py-2 text-sm text-[var(--muted)]">Reconnecting to the room…</p>
      )}

      {/* Expiration Warning and Live Closing Countdown Alerts */}
      {warningThresholdAlert && (
        <div
          className={`my-2 p-2.5 sm:p-3 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm font-mono shrink-0 transition-all ${
            warningThresholdAlert.type === 'expired'
              ? 'bg-red-500/10 border-red-500/30 text-red-400'
              : warningThresholdAlert.type === '1m'
              ? 'bg-red-500/15 border-red-500/40 text-red-300 font-bold shadow-md animate-pulse'
              : warningThresholdAlert.type === '2m'
              ? 'bg-orange-500/15 border-orange-500/30 text-orange-300'
              : warningThresholdAlert.type === '5m'
              ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
              : 'bg-amber-500/10 border-amber-500/20 text-amber-400'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Clock
              className={`w-4 h-4 shrink-0 ${
                warningThresholdAlert.type === '1m' ? 'text-red-400 animate-spin' : 'text-amber-400'
              }`}
            />
            <span className="leading-snug">{warningThresholdAlert.message}</span>
          </div>
          {warningThresholdAlert.countdown && (
            <span className="shrink-0 font-bold px-2 py-0.5 rounded bg-black/40 border border-current/20 text-xs sm:text-sm">
              {warningThresholdAlert.countdown}
            </span>
          )}
        </div>
      )}

      {/* Messages Stream: Flat rows, mono identity label + timestamp, hairline separated */}
      <div ref={messagesContainerRef} className="min-h-0 w-full min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4 font-sans select-text sm:px-5">
        {hasEarlierMessages && messages.length >= 50 && (
          <div className="text-center py-2">
            <button
              onClick={fetchEarlierMessages}
              disabled={loadingEarlier}
              className="font-mono text-xs text-[var(--muted)] hover:text-[var(--ink)] border-b border-[var(--line)] pb-0.5 cursor-pointer"
            >
              <span>{loadingEarlier ? 'Querying earlier...' : 'Load earlier messages'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--muted)]">No messages yet.</p>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.anon_number === roomData.anon_number;
            const isHighlighted = highlightedMessageId === msg.id;
            const isSwipingThis = swipingMessageId === msg.id;

            return (
              <div
                key={msg.id}
                id={`msg-${msg.id}`}
                tabIndex={0}
                onKeyDown={event => {
                  if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
                  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    const sibling = event.key === 'ArrowUp' ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
                    if (sibling instanceof HTMLElement && sibling.id.startsWith('msg-')) {
                      event.preventDefault();
                      sibling.focus();
                    }
                  }
                  if (canChat && !msg.hidden && !msg.pending_approval && !msg.own_cross_check && event.key.toLowerCase() === 'r') {
                    event.preventDefault();
                    handleStartReply(msg);
                  }
                  if (canChat && !msg.hidden && !msg.pending_approval && !msg.own_cross_check && (event.key.toLowerCase() === 'e' || event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
                    event.preventDefault();
                    openReactionMenu(msg.id);
                  }
                }}
                onTouchStart={(e) => handleTouchStart(e, msg)}
                onTouchMove={(e) => handleTouchMove(e, msg)}
                onTouchEnd={() => handleTouchEnd(msg)}
                onMouseDown={(e) => handleMouseDown(e, msg)}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onContextMenu={(e) => handleContextMenu(e, msg)}
                style={{
                  ...({ '--anon-h': anonHue(msg.anon_number) } as React.CSSProperties),
                  transform: isSwipingThis ? `translateX(${swipeOffset}px)` : 'translateX(0)',
                  transition: isSwipingThis ? 'none' : 'transform 0.2s cubic-bezier(0.2, 0, 0, 1), background-color 0.3s ease',
                }}
                className={`group relative ml-9 w-fit min-w-0 max-w-[calc(100%_-_2.25rem)] rounded-2xl border px-3 py-2.5 select-text focus-visible:outline-2 focus-visible:outline-[var(--accent)] sm:max-w-[80%] ${
                  isHighlighted ? 'ring-2 ring-[var(--accent)]' : ''
                } ${isSelf ? 'border-[var(--accent)]/25 bg-[var(--accent)]/10' : 'border-[var(--line)] bg-[var(--surface)]'}`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute -left-9 top-2.5 size-6 rounded-full ${isSelf ? 'bg-[var(--accent)]' : 'bg-[hsl(var(--anon-h)_45%_60%)]'}`}
                />
                {/* Swipe Action Indicator for touch gestures (Swipe right to reply/tag) */}
                {isSwipingThis && swipeOffset > 10 && (
                  <div className="absolute -left-7 top-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded-full bg-[#E5B54F] text-[#12110D] shadow-md transition-opacity pointer-events-none">
                    <Reply className="w-3.5 h-3.5" />
                  </div>
                )}

                {/* Message identity and actions */}
                <div className="flex items-baseline justify-between gap-2 text-xs mb-0.5 min-w-0">
                  <div className="flex items-baseline gap-2 select-none min-w-0 truncate">
                    <span className={`font-semibold shrink-0 ${isSelf ? 'text-[var(--accent)]' : 'anon-name'}`}>
                      {isSelf ? `№ ${msg.anon_number} (You)` : `№ ${msg.anon_number}`}
                    </span>
                    <span className="text-[var(--muted)] shrink-0">
                      {new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  {!msg.hidden && !isSelf && !msg.id.startsWith('temp_') && (
                    <button type="button" aria-label={`Report message from № ${msg.anon_number}`}
                      className="shrink-0 p-2 -my-2 rounded-md text-[var(--muted)] hover:bg-[var(--paper)] focus-visible:outline-2"
                      onClick={() => setReportingMessage({ id: msg.id, body: msg.body })}>
                      <Flag className="size-3.5" />
                    </button>
                  )}
                </div>

                {msg.pending_approval && !msg.hidden && (
                  <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                    {roomData.is_creator && canChat && (
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--accent)] px-2.5 font-semibold text-[var(--ink)] hover:bg-[var(--accent)]/15 disabled:opacity-50"
                        aria-label={`Approve message from № ${msg.anon_number}`}
                        disabled={approvingMessages.has(msg.id)}
                        onClick={() => void handleApprove(msg)}
                      >
                        <Check className="size-4" aria-hidden="true" />
                        {approvingMessages.has(msg.id) ? 'Approving…' : 'Approve'}
                      </button>
                    )}
                  </div>
                )}

                {/* Tagged / Quoted Message Reference (WhatsApp Style) */}
                {msg.reply_to && (
                  <div
                    onClick={() => handleScrollToMessage(msg.reply_to!.id)}
                    style={{
                      borderLeftColor: `hsl(${anonHue(msg.reply_to.anon_number)}, 70%, 55%)`,
                    }}
                    className="mb-1.5 p-2 bg-[var(--surface)]/80 border-l-[3px] rounded-r-md cursor-pointer hover:bg-[var(--surface)] transition text-xs select-none max-w-full min-w-0 overflow-hidden"
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
                      <CornerDownRight className="w-3 h-3 text-[var(--muted)] shrink-0" />
                      <span>№ {msg.reply_to.anon_number}</span>
                    </div>
                    <p className="text-[var(--muted)] truncate text-xs mt-0.5 max-w-full">
                      {msg.reply_to.body || '[Attachment]'}
                    </p>
                  </div>
                )}

                {/* Message Body & Image Attachment */}
                <div className={`leading-relaxed text-base min-w-0 max-w-full overflow-hidden ${msg.hidden ? 'text-[var(--muted)] italic font-mono text-sm' : 'text-[var(--ink)]'}`}>
                  {msg.body && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] word-break-break-word max-w-full">{msg.body}</p>}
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

                {canChat && !msg.hidden && !msg.pending_approval && !msg.own_cross_check && (
                  <div className="hidden sm:flex items-center gap-2 mt-1 text-xs text-[var(--muted)]">
                    <button type="button" className="px-1 py-1 hover:text-[var(--ink)]" aria-keyshortcuts="R" onClick={() => handleStartReply(msg)}>Reply</button>
                    <button type="button" className="px-1 py-1 hover:text-[var(--ink)]" aria-keyshortcuts="E" onClick={() => openReactionMenu(msg.id)}>React</button>
                  </div>
                )}
                {/* WhatsApp-Style Reaction Badges Row */}
                {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5 pt-0.5 max-w-full">
                    {Object.entries(msg.reactions).map(([emoji, count]) => {
                      const hasReacted = msg.user_reactions?.includes(emoji);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!hasReacted) handleToggleReaction(msg.id, emoji, true);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono transition active:scale-90 select-none cursor-pointer ${
                            hasReacted
                              ? 'bg-[#E5B54F]/20 text-[var(--ink)] border border-[#E5B54F] font-semibold shadow-xs'
                              : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:border-[var(--muted)]'
                          }`}
                          disabled={!canChat || hasReacted}
                          aria-pressed={Boolean(hasReacted)}
                          title={hasReacted ? `You reacted with ${emoji}. Use the picker to remove it.` : `Add ${emoji} reaction`}
                        >
                          <span className="text-sm leading-none">{emoji}</span>
                          <span className="text-[11px] text-[var(--muted)]">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Floating Quick Reaction Picker Popover (Opened ONLY upon Long-Press, Hovers Over Anything via Portal) */}
      {activeReactionMenuMessageId && reactionMenuCoord && typeof document !== 'undefined' && createPortal(
        <div
          ref={quickReactionPickerRef}
          role="group" aria-label="Quick reactions"
          style={{
            top: `${reactionMenuCoord.top}px`,
            right: `${reactionMenuCoord.right}px`,
          }}
          className="reaction-menu-container fixed z-[9999] flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--line)] shadow-2xl animate-in fade-in zoom-in-95 duration-150 backdrop-blur-md max-w-[calc(100vw-2rem)] select-none"
        >
          {QUICK_REACTIONS.map((emoji) => {
            const targetMsg = messages.find((m) => m.id === activeReactionMenuMessageId);
            const hasReacted = targetMsg?.user_reactions?.includes(emoji);
            return (
              <button
                key={emoji}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleReaction(activeReactionMenuMessageId, emoji, !hasReacted);
                }}
                className={`text-lg sm:text-xl p-1 hover:scale-125 transition-transform rounded-full active:scale-95 cursor-pointer ${
                  hasReacted ? 'bg-[#E5B54F]/25 ring-1 ring-[#E5B54F]' : 'hover:bg-[var(--paper)]'
                }`}
                aria-pressed={Boolean(hasReacted)}
                title={`React ${emoji}`}
              >
                {emoji}
              </button>
            );
          })}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setReactionFullDrawerMsgId(activeReactionMenuMessageId);
              setActiveReactionMenuMessageId(null);
              setReactionMenuCoord(null);
            }}
            className="p-1 text-[var(--ink)] hover:text-[var(--accent)] hover:bg-[var(--paper)] rounded-full transition text-xs flex items-center justify-center w-6 h-6 border border-[var(--line)] cursor-pointer"
            title="More reaction emojis"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>,
        document.body
      )}

      {/* Message Reaction Full Emoji Drawer (Independent from text input composer) */}
      {reactionFullDrawerMsgId && (
        <div
          ref={reactionEmojiPickerRef}
          className="fixed bottom-20 sm:bottom-24 left-2 right-2 sm:left-auto sm:right-8 z-50 max-w-sm sm:w-80 w-auto bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-2xl p-3 backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Reaction Categories Header Tabs */}
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-2 mb-2 gap-1">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0">
              {EMOJI_CATEGORIES.map((cat, idx) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setEmojiCategoryTab(idx)}
                  className={`px-2 py-1 text-[11px] font-mono rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                    emojiCategoryTab === idx
                      ? 'bg-[#E5B54F] text-[#12110D] font-semibold'
                      : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setReactionFullDrawerMsgId(null)}
              className="p-1 text-[var(--muted)] hover:text-[var(--ink)] transition shrink-0 cursor-pointer"
              title="Close"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Emoji Grid for Reaction */}
          <div className="grid grid-cols-6 gap-2 max-h-48 overflow-y-auto p-1">
            {EMOJI_CATEGORIES[emojiCategoryTab].emojis.map(emoji => {
              const target = messages.find(message => message.id === reactionFullDrawerMsgId);
              const selected = Boolean(target?.user_reactions?.includes(emoji));
              return (
                <button key={emoji} type="button" aria-pressed={selected} title={`React ${emoji}`}
                  onClick={() => handleSelectReactionEmoji(emoji)}
                  className={`text-2xl p-1.5 rounded-lg cursor-pointer ${selected ? 'ring-1 ring-[#E5B54F] bg-[#E5B54F]/25' : 'hover:bg-[var(--paper)]'}`}>
                  {emoji}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {canChat && <p className="hidden sm:block px-5 py-1 text-xs text-[var(--muted)]">
        Keyboard: ↑ / ↓ navigate messages · R reply · E react · / compose · Enter send · Esc close or cancel
      </p>}

      {/* Message Composer with Tagging Preview & Text Composer Emoji Drawer */}
      <footer className="relative w-full min-w-0 shrink-0 border-t border-[var(--line)] bg-[var(--paper)] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5">
        {/* Active Reply Banner (WhatsApp Style) */}
        {replyingTo && (
          <div
            style={{
              borderLeftColor: `hsl(${anonHue(replyingTo.anon_number)}, 70%, 55%)`,
            }}
            className="mb-2 p-2 sm:p-2.5 bg-[var(--surface)] border border-[var(--line)] border-l-4 rounded-lg flex items-start justify-between gap-2 sm:gap-3 animate-in fade-in slide-in-from-bottom-2 duration-150 shadow-sm max-w-full min-w-0"
          >
            <div className="min-w-0 flex-1 space-y-0.5 text-xs font-mono overflow-hidden">
              <div className="flex items-center gap-1 text-[var(--accent)] font-semibold">
                <Reply className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Replying to № {replyingTo.anon_number}</span>
              </div>
              <p className="text-[var(--muted)] truncate text-xs max-w-full">
                {replyingTo.body || '[Image/Attachment]'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCancelReply}
              className="p-1 text-[var(--muted)] hover:text-red-500 rounded-md transition shrink-0 cursor-pointer"
              title="Cancel reply"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Text Composer In-App Emoji Keyboard Drawer Popover */}
        {showComposerEmojiPicker && (
          <div
            ref={composerEmojiPickerRef}
            className="fixed sm:absolute bottom-16 sm:bottom-full mb-2 left-2 right-2 sm:right-auto sm:left-4 z-40 max-w-sm sm:w-80 w-auto bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-2xl p-3 backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Categories Header Tabs */}
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2 mb-2 gap-1">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0">
                {EMOJI_CATEGORIES.map((cat, idx) => (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => setEmojiCategoryTab(idx)}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md transition whitespace-nowrap shrink-0 cursor-pointer ${
                      emojiCategoryTab === idx
                        ? 'bg-[#E5B54F] text-[#12110D] font-semibold'
                        : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowComposerEmojiPicker(false)}
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)] transition shrink-0 cursor-pointer"
                title="Close"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Emoji Grid for Composer Text */}
            <div className="grid grid-cols-6 sm:grid-cols-6 gap-2 max-h-48 overflow-y-auto p-1">
              {EMOJI_CATEGORIES[emojiCategoryTab].emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleInsertComposerEmoji(emoji)}
                  className="text-2xl p-1.5 hover:bg-[var(--paper)] rounded-lg hover:scale-120 transition-transform active:scale-95 flex items-center justify-center cursor-pointer"
                  title={emoji}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        {isReadOnly || isRoomExpired || roomData.status === 'EXPIRED' ? (
          <div className="border border-red-500/20 bg-red-500/10 rounded-xl p-3.5 sm:p-4 text-center space-y-1.5 animate-fadeIn">
            <div className="flex items-center justify-center gap-2 text-red-400 font-semibold text-xs sm:text-sm">
              <Lock className="w-4 h-4" />
              <span>This room has expired</span>
            </div>
            <p className="text-[11px] sm:text-xs text-[var(--muted)] max-w-md mx-auto">
              This conversation has reached its scheduled expiration time. Messaging and image uploads are closed. Chat history remains accessible in read-only mode.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSendMessage} className="space-y-2 sm:space-y-2.5 w-full min-w-0">
            {sendError && <p role="alert" className="text-sm text-red-500">{sendError}</p>}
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
                    {(attachedImage.sizeBytes / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="p-1.5 text-[var(--muted)] hover:text-red-500 rounded-md transition cursor-pointer"
                  title="Remove image"
                >
                  <CloseIcon className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex min-h-12 w-full min-w-0 items-center gap-0.5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-1.5 focus-within:border-[var(--accent)]">
              {/* Hidden File Input */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
              />

              {/* Text Composer In-App Emoji Picker Trigger */}
              <button
                type="button"
                onClick={() => setShowComposerEmojiPicker(!showComposerEmojiPicker)}
                className={`w-9 ${
                  showComposerEmojiPicker
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--ink)]'
                } rounded-xl transition flex items-center justify-center shrink-0 min-h-10 cursor-pointer active:scale-95`}
                title="Open Emoji keyboard for typing"
              >
                <Smile className="w-4 h-4" />
              </button>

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
                      `You have reached the maximum ${limit} image allowance for this room on the ${currentUser?.plan || 'Free'} plan. Upgrade to Premium for 5 image uploads.`
                    );
                    setShowUpgradeModal(true);
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                disabled={processingImage || cooldownRemaining > 0 || roomData?.allow_images === false}
                className={`w-9 ${
                  roomData?.allow_images === false
                    ? 'opacity-30 cursor-not-allowed'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--ink)]'
                } rounded-xl transition flex items-center justify-center shrink-0 min-h-10 cursor-pointer active:scale-95`}
                title={
                  roomData?.allow_images === false
                    ? 'Image uploads disabled by room host'
                    : 'Attach Image (Free: 1 image/room, Premium: 5 images/room, max 3 MB)'
                }
              >
                {processingImage ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-[var(--accent)]" />
                ) : (
                  <ImageIcon className="w-4 h-4" />
                )}
              </button>

              <input
                ref={messageInputRef}
                type="text"
                maxLength={1000}
                aria-label="Message"
                placeholder={
                  cooldownRemaining > 0
                    ? `Slow mode active (${cooldownRemaining}s)...`
                    : replyingTo
                    ? `Replying to № ${replyingTo.anon_number}...`
                    : 'Write a message'
                }
                value={messageInput}
                disabled={cooldownRemaining > 0}
                onChange={(e) => setMessageInput(e.target.value)}
                onFocus={() => {
                  const transcript = messagesContainerRef.current;
                  if (transcript) transcript.scrollTop = transcript.scrollHeight;
                }}
                className="min-w-0 flex-1 bg-transparent px-1.5 py-2 text-base text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
              />

              <button
                type="submit"
                disabled={(!messageInput.trim() && !attachedImage) || sending || cooldownRemaining > 0}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[#e2b54e] text-[#18130a] transition hover:bg-[#efc968] disabled:cursor-default disabled:opacity-45"
                aria-label={sending ? 'Sending message' : 'Send message'}
                title="Send message"
              >
                {sending ? <RefreshCw className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            </div>

            <div className="flex items-center justify-between font-mono text-[10px] sm:text-xs text-[var(--muted)] select-none">
              <div className="flex items-center gap-2 sm:gap-3">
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

      {showExtendModal && roomData.is_creator && (
        <ExtendRoomTimeModal
          publicCode={publicCode}
          activeUntil={roomData.active_until}
          availableUntil={roomData.available_until}
          onUpdated={activeUntil => setRoomData(previous => previous && ({
            ...previous, active_until: Math.max(previous.active_until, activeUntil),
          }))}
          onClose={() => setShowExtendModal(false)}
        />
      )}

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

              <CrossCheckSetting enabled={settingsCrossCheck} onChange={setSettingsCrossCheck} />
              {!settingsCrossCheck && roomData.cross_check && pendingCount > 0 && (
                <p className="text-xs text-[var(--muted)]">Existing pending messages still need approval.</p>
              )}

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
                  className="btn-gold-glow px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50 transition cursor-pointer"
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
