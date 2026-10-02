import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AtSign,
  ShieldCheck,
  Check,
  AlertCircle,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile } from '../types/unimous';
import { MIN_AGE, MIN_PASSWORD_LENGTH } from '../shared/config';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (profile: Profile, token: string) => void;
  defaultMode?: 'login' | 'signup';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onAuthSuccess,
  defaultMode = 'signup',
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(defaultMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  // Async state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Synchronize mode only when the modal opens
  useEffect(() => {
    if (isOpen) {
      setMode(defaultMode);
      setError(null);
    }
  }, [isOpen, defaultMode]);

  if (!isOpen) return null;

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      return;
    }

    if (!ageConfirmed) {
      setError(`You must confirm you meet the minimum age requirement (${MIN_AGE}+).`);
      return;
    }

    setLoading(true);
    try {
      const res = await unimousApi.signup({
        email,
        password,
        fullName: fullName.trim() || undefined,
        username: username.trim() || undefined,
        displayName: fullName.trim() || username.trim() || undefined,
        ageConfirmed,
      });

      if (res.profile) {
        onAuthSuccess(res.profile, res.token);
        onClose();
      } else {
        setError('Account created, but could not load profile. Please log in.');
        setMode('login');
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await unimousApi.login({
        email,
        password,
      });

      if (res.profile) {
        onAuthSuccess(res.profile, res.token);
        onClose();
      } else {
        setError('Could not load profile. Please try again.');
      }
    } catch (err: any) {
      setError(err.message || 'Incorrect email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[4px] p-6 text-[var(--ink)] shadow-2xl space-y-6 my-8">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-5">
          {/* Header */}
          <div className="text-center space-y-1">
            <h2 className="font-serif text-3xl text-[var(--ink)] font-normal">Unimous</h2>
            <p className="text-xs text-[var(--muted)]">
              {mode === 'signup'
                ? 'Create your account to get started'
                : 'Log in to your account'}
            </p>
          </div>

          {/* Segmented Switch: Log In | Sign Up */}
          <div className="flex items-center p-1 bg-[var(--paper)] border border-[var(--line)] rounded-[4px]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-[2px] transition ${
                mode === 'login'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-[2px] transition ${
                mode === 'signup'
                  ? 'bg-[#E5B54F] text-[#12110D] font-semibold shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Sign Up
            </button>
          </div>

          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-500 text-xs rounded-[2px] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={mode === 'signup' ? handleSignup : handleLogin} className="space-y-3.5">
            {/* Full Name input (Sign Up only) */}
            {mode === 'signup' && (
              <div className="space-y-1">
                <div className="relative flex items-center">
                  <div className="absolute left-3 text-[var(--muted)]">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    placeholder="Full name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                  />
                </div>
              </div>
            )}

            {/* Email address input */}
            <div className="space-y-1">
              <div className="relative flex items-center">
                <div className="absolute left-3 text-[var(--muted)]">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                />
              </div>
            </div>

            {/* Username (optional) input (Sign Up only) */}
            {mode === 'signup' && (
              <div className="space-y-1">
                <div className="relative flex items-center">
                  <div className="absolute left-3 text-[var(--muted)]">
                    <AtSign className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    placeholder="Username (optional)"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                  />
                </div>
              </div>
            )}

            {/* Password input */}
            <div className="space-y-1">
              <div className="relative flex items-center">
                <div className="absolute left-3 text-[var(--muted)]">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-9 py-2.5 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-xs rounded-[2px] focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-[var(--muted)] hover:text-[var(--ink)] transition"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {mode === 'signup' && (
                <p className="font-mono text-[10px] text-[var(--muted)] pl-1">
                  Minimum {MIN_PASSWORD_LENGTH} characters required.
                </p>
              )}
            </div>

            {/* Age confirmation checkbox (Sign Up only) */}
            {mode === 'signup' && (
              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(e) => setAgeConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[var(--accent)] rounded-[2px]"
                />
                <span className="text-[11px] text-[var(--muted)] leading-tight">
                  I confirm that I meet the minimum age requirement of {MIN_AGE} years and accept the Unimous Terms.
                </span>
              </label>
            )}

            {/* Bot Protection placeholder */}
            <div className="p-2.5 bg-[var(--paper)] border border-[var(--line)] rounded-[2px] flex items-center justify-between text-xs font-mono text-[var(--muted)]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>Cloudflare Turnstile Protected</span>
              </div>
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            </div>

            {/* Action Button: Create Account / Log In */}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded-[3px] hover:bg-[#D4A33E] disabled:opacity-50 transition shadow-sm min-h-[44px]"
            >
              {loading
                ? 'Processing...'
                : mode === 'signup'
                ? 'Create Account'
                : 'Log In'}
            </button>

            {/* Footer Switch Link */}
            <div className="text-center pt-2">
              {mode === 'signup' ? (
                <p className="text-xs text-[var(--muted)]">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                    }}
                    className="text-[var(--ink)] font-semibold hover:underline"
                  >
                    Log in
                  </button>
                </p>
              ) : (
                <p className="text-xs text-[var(--muted)]">
                  Don't have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError(null);
                    }}
                    className="text-[var(--ink)] font-semibold hover:underline"
                  >
                    Sign up
                  </button>
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
