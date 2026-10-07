import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  className?: string;
  variant?: 'nav' | 'button' | 'banner';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  variant = 'nav',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed standalone PWA, do not show install prompt
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow with beforeinstallprompt event
  if (isInstallable) {
    if (variant === 'banner') {
      return (
        <div className={`p-3.5 sm:p-4 rounded-2xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 flex items-center justify-between gap-3 ${className}`}>
          <div className="flex items-center gap-3 min-w-0">
            <img src="/pwa-192x192.png" alt="Unimous" className="w-10 h-10 rounded-xl shrink-0 shadow-sm border border-[var(--line)]" />
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-semibold text-[var(--ink)]">Install Unimous App</h4>
              <p className="text-[11px] sm:text-xs text-[var(--muted)] truncate">Get fast access from your home screen</p>
            </div>
          </div>
          <button
            onClick={install}
            className="btn-gold-glow px-3.5 sm:px-4 py-2 text-xs rounded-xl shrink-0 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install</span>
          </button>
        </div>
      );
    }

    return (
      <button
        onClick={install}
        className={`flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 btn-gold-outline text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer active:scale-95 ${className}`}
        title="Install Unimous as a Progressive Web App"
      >
        <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow (WebKit manual share sheet instruction)
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 btn-gold-outline text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer active:scale-95 ${className}`}
          title="Install Unimous on iPhone or iPad"
        >
          <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
          <span>Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
            <div className="relative w-full max-w-sm bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-6 shadow-2xl text-[var(--ink)] space-y-4 overflow-hidden min-w-0">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--line)]">
                <div className="flex items-center gap-2.5">
                  <img src="/pwa-192x192.png" alt="Unimous" className="w-8 h-8 rounded-xl shadow-sm border border-[var(--line)]" />
                  <h3 className="font-semibold text-base text-[var(--ink)]">Install on iOS</h3>
                </div>
                <button
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-[var(--muted)] hover:text-[var(--ink)] rounded-xl transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Install Unimous directly to your iPhone or iPad home screen for a full native app experience:
              </p>

              <div className="space-y-2.5 bg-[var(--paper)] border border-[var(--line)] rounded-xl p-3.5 text-xs text-[var(--ink)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                    1
                  </div>
                  <span>
                    Tap the <strong className="text-[var(--ink)]">Share button</strong> <Share className="w-3.5 h-3.5 inline mx-1 text-blue-500" /> in Safari's bottom toolbar.
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                    2
                  </div>
                  <span>
                    Scroll down and tap <strong className="text-[var(--ink)]">Add to Home Screen</strong> <PlusSquare className="w-3.5 h-3.5 inline mx-1 text-[var(--ink)]" />.
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-6 h-6 rounded-md bg-[#D4AF37]/20 text-[#D4AF37] flex items-center justify-center font-bold text-xs shrink-0">
                    3
                  </div>
                  <span>
                    Tap <strong className="text-[var(--ink)]">Add</strong> in the top right corner.
                  </span>
                </div>
              </div>

              <button
                onClick={() => setShowIOSGuide(false)}
                className="btn-gold-glow w-full py-2.5 text-xs rounded-xl cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
