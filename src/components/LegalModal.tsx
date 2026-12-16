import React, { useState } from 'react';
import { X, Scale } from 'lucide-react';

interface LegalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'terms' | 'privacy' | 'safety';
}

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'terms',
}) => {
  const [tab, setTab] = useState<'terms' | 'privacy' | 'safety'>(initialTab);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-[2px] animate-fadeIn">
      <div className="relative w-full max-w-3xl h-[85vh] bg-[var(--paper)] border border-[var(--line)] rounded-2xl flex flex-col overflow-hidden text-[var(--ink)] shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--line)] bg-[var(--surface)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[var(--line)] rounded-lg text-[var(--ink)]">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <span className="font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
                GOVERNANCE & TRUST
              </span>
              <h2 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] tracking-tight">Trust & Safety Standards</h2>
              <p className="text-xs sm:text-sm text-[var(--muted)]">
                Transparent rules governing anonymous campus rooms and statutory compliance.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--paper)] rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-6 border-b border-[var(--line)] flex gap-4 sm:gap-6 font-mono text-xs sm:text-sm uppercase tracking-wider overflow-x-auto no-scrollbar shrink-0">
          <button
            onClick={() => setTab('terms')}
            className={`py-3.5 border-b-2 transition cursor-pointer whitespace-nowrap ${
              tab === 'terms' ? 'border-[#D4AF37] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Terms of Service
          </button>
          <button
            onClick={() => setTab('privacy')}
            className={`py-3.5 border-b-2 transition cursor-pointer whitespace-nowrap ${
              tab === 'privacy' ? 'border-[#D4AF37] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Privacy & Retention
          </button>
          <button
            onClick={() => setTab('safety')}
            className={`py-3.5 border-b-2 transition cursor-pointer whitespace-nowrap ${
              tab === 'safety' ? 'border-[#D4AF37] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Rules & Child Safety
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-sm sm:text-base text-[var(--ink)] leading-relaxed font-sans">
          {tab === 'terms' && (
            <>
              <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] font-mono text-xs text-[var(--ink)]">
                <strong>Core Tenet:</strong> Participants see room aliases. Unimous can review content for safety.
              </div>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">1. Scope of Anonymity</h3>
              <p>
                Other participants and the room creator see a room alias such as <code className="font-mono">Anon #48912</code>. What you share may still reveal who you are.
              </p>
              <p className="font-mono text-xs text-[var(--muted)]">
                <strong>Honest Limitation:</strong> In very small rooms (e.g. fewer than 5 people), speech style or circumstantial facts may allow others to infer your identity. By participating, you accept this inherent social reality.
              </p>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">2. Minimum Age Requirement</h3>
              <p>
                You must be at least 18 years of age to create an account or participate in Unimous rooms. You confirm that you meet this requirement before signing up or joining.
              </p>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">3. Prohibited Conduct & Zero Tolerance</h3>
              <p>
                Unimous is designed for candid, disciplined, and purposeful dialogue. We strictly prohibit:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[var(--muted)] font-mono text-[11px]">
                <li>Targeted harassment, cyber-bullying, or intentional humiliation of named individuals.</li>
                <li>Doxxing, including publishing personal telephone numbers, home addresses, or private credentials.</li>
                <li>Hate speech targeting religion, ethnicity, gender, sexual orientation, or disability.</li>
                <li>Incitement to violence, extortion, or academic fraud.</li>
              </ul>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">4. Screenshots & Captures</h3>
              <p>
                While Unimous does not render native screenshot barriers in standard web browsers, taking screenshots of private rooms with the intent to defame, doxx, or blackmail individuals violates our terms and may lead to account suspension or removal.
              </p>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <h3 className="font-serif text-lg text-[var(--ink)]">What participants see</h3>
              <p>Participants see room aliases. In Cross-check rooms, the creator can read pending messages and decide which to share with other participants. Authorized Unimous moderators can review pending and approved messages.</p>

              <h3 className="font-serif text-lg text-[var(--ink)]">What Unimous stores</h3>
              <p>Unimous stores room activity, messages, report details, and moderation records. If you sign in, Unimous also stores account details such as your email. Guest participation uses a room-specific identifier. Security metadata may be used to detect abuse.</p>
              <p>Moderators must record a reason to reveal a linked account or open reported message evidence. The system records these accesses.</p>

              <h3 className="font-serif text-lg text-[var(--ink)]">Room closure and deletion</h3>
              <p>Closing a room stops new messages. People with access may still be able to read its history until the room becomes unavailable or the history is purged. Purging removes stored chat messages. Report and audit records can remain separately.</p>
            </>
          )}

          {tab === 'safety' && (
            <>
              <h3 className="font-serif text-lg text-[var(--ink)]">How to report abuse</h3>
              <p>Use the flag in the room or Report on an individual message. Guests who have joined a room can report too. A report enters the moderation queue for review.</p>

              <h3 className="font-serif text-lg text-[var(--ink)]">Child safety and immediate danger</h3>
              <p>Child sexual abuse material, exploitation, and threats of violence are prohibited. Report the room or message using the in-app tools. Avoid copying or sharing suspected exploitative material.</p>
              <p>If someone is in immediate danger, contact local emergency services. In-app reports are reviewed as moderators are available.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
