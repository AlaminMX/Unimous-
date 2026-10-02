import React, { useState } from 'react';
import { Shield, Lock, Eye, EyeOff, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile } from '../types/unimous';

interface AdminAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (profile: Profile, role: string) => void;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter the administrative password.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await unimousApi.verifyAdminPassword(password.trim());
      if (res.success) {
        onSuccess(res.profile, res.adminRole);
        setPassword('');
        onClose();
      } else {
        setError('Authentication failed. Please verify credentials.');
      }
    } catch (err: any) {
      setError(err.message || 'Incorrect administrative password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[4px] animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--line)] rounded-[6px] shadow-2xl p-6 text-[var(--ink)] overflow-hidden">
        {/* Top gold accent line */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#E5B54F] to-transparent" />

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)] rounded transition"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3.5 mb-5">
          <div className="w-10 h-10 rounded-full bg-[#E5B54F]/10 border border-[#E5B54F]/30 flex items-center justify-center text-[#E5B54F] shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-bold text-[var(--ink)] tracking-tight">
              Admin Console Access
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Protected area. Backend password authentication required.
            </p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-950/40 border border-red-500/30 text-red-300 text-xs rounded flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-mono text-[var(--muted)] uppercase tracking-wider mb-1.5">
              Administrative Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password..."
                autoFocus
                required
                className="w-full pl-3.5 pr-10 py-2.5 bg-[var(--paper)] border border-[var(--line)] rounded text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[#E5B54F] transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--ink)] transition p-1"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] font-mono text-[var(--muted)] mt-1.5 flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-[#E5B54F]" />
              <span>Default master password: <code className="bg-[var(--paper)] px-1 py-0.5 rounded text-[var(--ink)] font-semibold">AdminPass1234!</code></span>
            </p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-mono uppercase tracking-wider text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)] rounded transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !password.trim()}
              className="px-5 py-2 bg-[#E5B54F] text-[#12110D] font-medium text-xs rounded hover:bg-[#D4A33E] disabled:opacity-50 transition shadow flex items-center gap-1.5 font-mono uppercase tracking-wider"
            >
              {loading ? (
                <>Verifying...</>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Authenticate</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
