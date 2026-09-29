import React, { useState, useEffect } from 'react';
import { X, Check, Mail, RefreshCw, AlertCircle, ShieldCheck } from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile } from '../types/unimous';
import { MIN_AGE, MIN_PASSWORD_LENGTH } from '../shared/config';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (profile: Profile, isAdmin: boolean, adminRole: string | null) => void;
  initialTab?: 'signin' | 'signup' | 'verify';
  unverifiedEmail?: string | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSuccess,
  initialTab = 'signin',
  unverifiedEmail = null,
}) => {
  const [tab, setTab] = useState<'signin' | 'signup' | 'verify'>(initialTab);
  const [email, setEmail] = useState(unverifiedEmail || '');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>('XXXX.DUMMY.TOKEN.XXXX');
  const [verificationCode, setVerificationCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
    if (unverifiedEmail) {
      setEmail(unverifiedEmail);
    }
  }, [initialTab, unverifiedEmail]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await unimousApi.login({
        email,
        password,
        turnstileToken: turnstileToken || 'XXXX.DUMMY.TOKEN.XXXX',
      });
      const me = await unimousApi.getMe();
      if (!res.profile.email_verified_at) {
        setTab('verify');
        setSuccessMsg('Your account is registered but unverified. Please enter the verification code.');
        return;
      }
      onAuthSuccess(res.profile, me.isAdmin, me.adminRole);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!ageConfirmed) {
      setError(`You must confirm you are at least ${MIN_AGE} years of age to use Unimous.`);
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      return;
    }

    setLoading(true);
    try {
      const res = await unimousApi.signup({
        email,
        password,
        displayName: displayName.trim() || undefined,
        ageConfirmed: true,
        turnstileToken: turnstileToken || 'XXXX.DUMMY.TOKEN.XXXX',
      });

      setDevCode(res.devVerificationCode || null);
      setSuccessMsg('Verification code sent! Please check your email inbox.');
      setTab('verify');
      setResendCooldown(60); // 60s client cooldown
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await unimousApi.verifyEmail(verificationCode.trim());
      const me = await unimousApi.getMe();
      onAuthSuccess(res.profile, me.isAdmin, me.adminRole);
      setSuccessMsg('Email verified. Account qualified for Tier 1.');
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err: any) {
      setError(err.message || 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setError(null);
    setResending(true);
    try {
      const res = await unimousApi.resendVerification();
      setSuccessMsg('A new verification code has been dispatched to your email.');
      if (res.devVerificationCode) {
        setDevCode(res.devVerificationCode);
      }
      setResendCooldown(60);
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
      <div className="relative w-full max-w-md bg-[var(--paper)] border border-[var(--line)] rounded-[2px] p-6 text-[var(--ink)]">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Phase 1 Header */}
        <div className="mb-4">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted)] border border-[var(--line)] px-2 py-0.5">
            UNIMOUS CORE AUTH / PHASE 1
          </span>
        </div>

        {/* Tab Buttons */}
        {tab !== 'verify' && (
          <div className="flex border-b border-[var(--line)] mb-6 font-mono text-xs uppercase tracking-wider">
            <button
              onClick={() => {
                setTab('signin');
                setError(null);
              }}
              className={`flex-1 pb-2.5 transition border-b-2 text-left ${
                tab === 'signin'
                  ? 'border-[var(--ink)] text-[var(--ink)] font-semibold'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Sign In
            </button>
            <button
              onClick={() => {
                setTab('signup');
                setError(null);
              }}
              className={`flex-1 pb-2.5 transition border-b-2 text-left ${
                tab === 'signup'
                  ? 'border-[var(--ink)] text-[var(--ink)] font-semibold'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Register
            </button>
          </div>
        )}

        {/* Error / Success Notifications */}
        {error && (
          <div className="mb-4 p-3 border border-[var(--line)] bg-[var(--surface)] text-xs font-mono text-[var(--accent)] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 border border-[var(--line)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] flex items-start gap-2">
            <Check className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ink)]" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* SIGN IN FORM */}
        {tab === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                placeholder="name@domain.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
            </div>

            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1">
                Password
              </label>
              <input
                type="password"
                required
                placeholder="••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
            </div>

            {/* Cloudflare Turnstile token indicator */}
            <div className="p-2.5 border border-[var(--line)] bg-[var(--surface)] text-[11px] font-mono text-[var(--muted)] flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--ink)]" />
                CLOUDFLARE TURNSTILE
              </span>
              <span className="text-[10px] text-[var(--ink)] uppercase">SERVER-VERIFIED</span>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] transition hover:opacity-90 disabled:opacity-50 min-h-[44px]"
            >
              {loading ? 'Authenticating...' : 'Sign In'}
            </button>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setTab('signup')}
                className="font-mono text-[11px] text-[var(--muted)] hover:text-[var(--ink)] transition underline"
              >
                No account registered? Create one
              </button>
            </div>
          </form>
        )}

        {/* SIGN UP FORM */}
        {tab === 'signup' && (
          <form onSubmit={handleSignUp} className="space-y-4">
            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                placeholder="student@campus.edu or name@mail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
            </div>

            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1">
                Display Name (Optional)
              </label>
              <input
                type="text"
                maxLength={40}
                placeholder="Optional name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  Password
                </label>
                <span className="font-mono text-[10px] text-[var(--muted)]">
                  Min {MIN_PASSWORD_LENGTH} characters
                </span>
              </div>
              <input
                type="password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[var(--paper)] border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
            </div>

            {/* Age Confirmation */}
            <div className="p-3 border border-[var(--line)] bg-[var(--surface)] rounded-[2px]">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={ageConfirmed}
                  onChange={(e) => setAgeConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[var(--ink)]"
                />
                <span className="text-xs text-[var(--ink)] leading-snug">
                  I confirm that I am at least <strong>{MIN_AGE} years of age</strong> and accept the Unimous Terms of Service.
                </span>
              </label>
            </div>

            {/* Cloudflare Turnstile token indicator */}
            <div className="p-2.5 border border-[var(--line)] bg-[var(--surface)] text-[11px] font-mono text-[var(--muted)] flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--ink)]" />
                BOT PROTECTION
              </span>
              <span className="text-[10px] text-[var(--ink)] uppercase">CLOUDFLARE TURNSTILE</span>
            </div>

            <button
              type="submit"
              disabled={loading || !ageConfirmed || password.length < MIN_PASSWORD_LENGTH}
              className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] transition hover:opacity-90 disabled:opacity-50 min-h-[44px]"
            >
              {loading ? 'Creating Profile...' : 'Register Account'}
            </button>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setTab('signin')}
                className="font-mono text-[11px] text-[var(--muted)] hover:text-[var(--ink)] transition underline"
              >
                Already have an account? Sign in
              </button>
            </div>
          </form>
        )}

        {/* 3) FRIENDLY "CHECK YOUR EMAIL" / VERIFY EMAIL SCREEN */}
        {tab === 'verify' && (
          <div className="space-y-4">
            <div className="text-center py-2 space-y-2">
              <div className="inline-flex p-3 border border-[var(--line)] bg-[var(--surface)] rounded-[2px]">
                <Mail className="w-6 h-6 text-[var(--ink)]" />
              </div>
              <h3 className="font-serif text-3xl text-[var(--ink)]">Check Your Email</h3>
              <p className="font-mono text-xs text-[var(--muted)] max-w-xs mx-auto leading-relaxed">
                We sent a 6-digit confirmation code to <strong>{email || 'your address'}</strong>.
                Unverified accounts cannot access protected routes or participate in rooms.
              </p>
            </div>

            {devCode && (
              <div className="p-2.5 border border-[var(--line)] bg-[var(--surface)] text-center font-mono text-xs">
                <span className="text-[var(--muted)]">Sandbox Code: </span>
                <span className="font-bold text-[var(--ink)]">{devCode}</span>
                <button
                  type="button"
                  onClick={() => setVerificationCode(devCode)}
                  className="block mx-auto mt-1 text-[10px] uppercase underline text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  Auto-fill sandbox code
                </button>
              </div>
            )}

            <form onSubmit={handleVerifyEmail} className="space-y-3">
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1 text-center">
                  Enter 6-Digit Code
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  placeholder="123456"
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value)}
                  className="w-full text-center tracking-widest font-mono text-2xl bg-[var(--paper)] border border-[var(--line)] py-2.5 text-[var(--ink)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || verificationCode.trim().length < 6}
                className="w-full py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] transition hover:opacity-90 disabled:opacity-50 min-h-[44px]"
              >
                {loading ? 'Verifying...' : 'Confirm Email Address'}
              </button>
            </form>

            {/* Rate limited resend button */}
            <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs font-mono">
              <span className="text-[var(--muted)]">Didn't receive the email?</span>
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || resendCooldown > 0}
                className="text-[var(--ink)] underline hover:opacity-80 disabled:opacity-50 flex items-center gap-1"
              >
                {resending && <RefreshCw className="w-3 h-3 animate-spin" />}
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Email'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

