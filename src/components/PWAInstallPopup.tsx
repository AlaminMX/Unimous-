import React, { useState, useEffect } from 'react';
import { Download, X, Shield, Zap } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import logoImg from '../assets/images/unimous_logo.webp?inline';

export const PWAInstallPopup: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    // The homepage install button provides the iOS instructions on demand.
    if (isInstalled || isIOS || !isInstallable) {
      setIsOpen(false);
      return;
    }

    try {
      if (sessionStorage.getItem('unimous_pwa_popup_dismissed')) return;
    } catch {
      // Continue when session storage is unavailable.
    }

    const timer = setTimeout(() => setIsOpen(true), 1600);
    return () => clearTimeout(timer);
  }, [isInstallable, isInstalled, isIOS]);

  const handleDismiss = () => {
    setIsOpen(false);
    try {
      sessionStorage.setItem('unimous_pwa_popup_dismissed', 'true');
    } catch {
      // The popup is still dismissed for the current view.
    }
  };

  const handleInstallClick = async () => {
    const success = await install();
    if (success) {
      setIsOpen(false);
    }
  };

  if (!isOpen || isInstalled) {
    return null;
  }

  return (
    <div className="fixed bottom-4 sm:bottom-6 right-4 sm:right-6 z-50 max-w-sm w-[calc(100vw-2rem)] animate-fadeIn select-none">
      <div className="relative bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--line)] rounded-2xl p-4 sm:p-5 shadow-2xl text-[var(--ink)] space-y-3.5 ring-1 ring-[#D4AF37]/25">
        {/* Top Gold Accent Line */}
        <div className="absolute top-0 left-6 right-6 h-[2px] bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent" />

        {/* Close Button */}
        <button
          onClick={handleDismiss}
          className="absolute top-3.5 right-3.5 p-1.5 text-[var(--muted)] hover:text-[var(--ink)] rounded-lg hover:bg-[var(--paper)] transition cursor-pointer"
          title="Dismiss"
          aria-label="Dismiss install prompt"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header with App Logo */}
        <div className="flex items-center gap-3 pr-6">
          <img
            src={logoImg}
            alt="Unimous Logo"
            className="w-11 h-11 object-contain rounded-2xl shadow-sm shrink-0 border border-[var(--line)]"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-semibold text-sm sm:text-base text-[var(--ink)] truncate">
                Install Unimous App
              </h3>
              <span className="px-1.5 py-0.5 rounded bg-[#D4AF37]/15 text-[#D4AF37] text-[10px] font-mono font-bold uppercase shrink-0">
                PWA
              </span>
            </div>
            <p className="text-xs text-[var(--muted)] truncate">
              Fast, private 1-tap campus rooms
            </p>
          </div>
        </div>

        {/* Value Highlights */}
        <div className="space-y-1.5 bg-[var(--paper)]/80 border border-[var(--line)] rounded-xl p-2.5 sm:p-3 text-[11px] sm:text-xs text-[var(--muted)]">
          <div className="flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
            <span className="text-[var(--ink)]">1-tap launch directly from your home screen</span>
          </div>
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="text-[var(--ink)]">Zero persistent tracking & full privacy</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            onClick={handleDismiss}
            className="flex-1 py-2 sm:py-2.5 px-3 border border-[var(--line)] hover:bg-[var(--paper)] text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] rounded-xl transition cursor-pointer"
          >
            Maybe Later
          </button>
          <button
            onClick={handleInstallClick}
            className="btn-gold-glow flex-1 py-2 sm:py-2.5 px-3 text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install App</span>
          </button>
        </div>
      </div>

    </div>
  );
};
