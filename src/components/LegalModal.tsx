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
                <strong>Core Tenet:</strong> Anonymous to the crowd. Accountable to Unimous. Temporary to users.
              </div>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">1. Scope of Anonymity</h3>
              <p>
                When participating in any Unimous room, your account identity is concealed from other participants and from the room creator. You are assigned a randomly generated anonymous integer (e.g. <code className="font-mono">Anon #48912</code>) that remains constant for the lifetime of that room.
              </p>
              <p className="font-mono text-xs text-[var(--muted)]">
                <strong>Honest Limitation:</strong> In very small rooms (e.g. fewer than 5 people), speech style or circumstantial facts may allow others to infer your identity. By participating, you accept this inherent social reality.
              </p>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">2. Minimum Age Requirement</h3>
              <p>
                You must be at least 18 years of age to create an account or participate in Unimous rooms. By confirming your age at signup, you legally declare your compliance with this threshold.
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
                While Unimous does not render native screenshot barriers in standard web browsers, taking screenshots of private rooms with the intent to defame, doxx, or blackmail individuals violates our terms and will lead to permanent account termination.
              </p>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <h3 className="font-serif text-lg text-[var(--ink)]">1. Data Minimization & Storage Architecture</h3>
              <p>
                Unimous is architected so that public message records never contain your account identifier (<code className="font-mono">user_id</code>). Non-administrative API queries cannot read your email, account handle, or personal metadata.
              </p>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">2. What Data We Collect</h3>
              <ul className="list-disc pl-5 space-y-1 text-[var(--muted)] font-mono text-[11px]">
                <li><strong>Account details:</strong> Email address, verification status, confirmed age timestamp, trust tier.</li>
                <li><strong>Security metadata:</strong> Hashed IP addresses and cryptographic device fingerprints (stored exclusively for anti-abuse and ban-evasion detection).</li>
                <li><strong>Room lifecycle data:</strong> Scheduled times, participant counts, and ephemeral message content.</li>
                <li><strong>Audited moderation records:</strong> Immutable audit logs documenting all moderator observations and actions.</li>
              </ul>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">3. Room Lifecycles & Discussion History</h3>
              <p>
                How rooms and history are managed:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[var(--muted)] font-mono text-[11px]">
                <li><strong>Room Accessibility:</strong> Rooms remain accessible long-term via their link. Once the active window closes, messaging is locked to read-only, allowing attendees to view past history.</li>
                <li><strong>Ephemeral Protection:</strong> Participants remain completely anonymous with randomized numbers. No personal accounts are associated with guest attendees.</li>
                <li><strong>Audit Records:</strong> Security and moderation audit records are retained for 30 days for legal accountability before irreversible disposal.</li>
              </ul>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">4. Law Enforcement & Incident Escalation</h3>
              <p>
                Unimous cooperates with lawful judicial orders. Deliberate unmasking of an anonymous message is possible only via audited moderation tools subject to supervisory review.
              </p>
            </>
          )}

          {tab === 'safety' && (
            <>
              <div className="p-3 bg-[var(--surface)] border border-[var(--accent)] rounded-[2px] text-[var(--accent)] font-mono text-xs">
                <strong>Emergency Safety Protocol:</strong> Child sexual abuse material (CSAM), violent threats, or severe exploitation are prioritized for immediate escalation.
              </div>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">1. Child Safety & CSAM Zero Tolerance</h3>
              <p>
                Unimous has an absolute zero-tolerance policy regarding Child Sexual Abuse Material (CSAM) or any form of child exploitation. Any instance discovered or reported results in immediate account banning, cryptographic asset locking, and mandatory escalation to law enforcement authorities and international child protection bodies.
              </p>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">2. Reporting Channel & Escalation Contact</h3>
              <p>
                To report severe violations directly to our safety council:
              </p>
              <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] font-mono text-xs text-[var(--ink)]">
                Incident Response: <strong>safety@unimous.app</strong><br />
                Emergency Escalation Desk: 24/7 Security Operations
              </div>

              <h3 className="font-serif text-lg text-[var(--ink)] pt-2">3. Community Auto-Hide Safeguards</h3>
              <p>
                In large rooms (over 200 participants), when any message receives 5 reports from distinct verified accounts (Trust Tier 1 or higher), it is instantly hidden from view pending moderator review.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
