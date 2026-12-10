import React, { useState, useEffect } from 'react';
import { Download, Share, PlusSquare, X, Sparkles, Shield, Zap } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import logoImg from '../assets/images/unimous_logo.webp';

export const PWAInstallPopup: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [isOpen, setIsOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    // Suppress if already running in standalone mode
    if (isInstalled) {
      setIsOpen(false);
      return;
    }

    // Check if user previously dismissed the install popup during this session
    const dismissed = sessionStorage.getItem('unimous_pwa_popup_dismissed');
    if (dismissed) {
      return;
    }

    // If installable on Chromium/Android/Desktop OR running on iOS Safari
    if (isInstallable || isIOS) {
      const timer = setTimeout(() => {
        setIsOpen(true);
      }, 1600);
      return () => clearTimeout(timer);
    }
  }, [isInstallable, isInstalled, isIOS]);

  const handleDismiss = () => {
    setIsOpen(false);
    setShowIOSGuide(false);
    sessionStorage.setItem('unimous_pwa_popup_dismissed', 'true');
  };

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }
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

      {/* iOS Safari Guided Flow Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
          <div className="relative w-full max-w-sm bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-6 shadow-2xl text-[var(--ink)] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--line)]">
              <div className="flex items-center gap-2.5">
                <img src={logoImg} alt="Unimous" className="w-8 h-8 rounded-xl shadow-sm" />
                <h3 className="font-semibold text-base text-[var(--ink)]">Install on iPhone / iPad</h3>
              </div>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)] rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Add Unimous to your iOS home screen for an uninterrupted native app experience:
            </p>

            <div className="space-y-2.5 bg-[var(--paper)] border border-[var(--line)] rounded-xl p-3.5 text-xs text-[var(--ink)]">
              <div className="flex items-center gap-2.5">
                <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                  1
                </div>
                <span>
                  Tap Safari's <strong className="text-[var(--ink)]">Share button</strong> <Share className="w-3.5 h-3.5 inline mx-1 text-blue-500" /> at the bottom.
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                  2
                </div>
                <span>
                  Scroll down and choose <strong className="text-[var(--ink)]">Add to Home Screen</strong> <PlusSquare className="w-3.5 h-3.5 inline mx-1 text-[var(--ink)]" />.
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                  3
                </div>
                <span>
                  Tap <strong className="text-[var(--ink)]">Add</strong> in the top-right corner.
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                setShowIOSGuide(false);
                handleDismiss();
              }}
              className="btn-gold-glow w-full py-2.5 text-xs rounded-xl cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
