import React, { useState } from 'react';
import { X, AlertCircle, Check } from 'lucide-react';
import { ReportCategory } from '../types/unimous';
import { unimousApi } from '../lib/api';

interface ReportModalProps {
  isOpen: boolean;
  publicCode: string;
  messageId: string | null;
  messagePreview?: string;
  onClose: () => void;
  onReportSubmitted: () => void;
}

const CATEGORIES: { id: ReportCategory; label: string; desc: string }[] = [
  { id: 'harassment', label: 'Harassment or Bullying', desc: 'Targeted hostility or personal attacks against students' },
  { id: 'hate_abuse', label: 'Hate Speech & Abuse', desc: 'Attacks based on identity, ethnic group, religion, or disability' },
  { id: 'threats', label: 'Violence or Physical Threats', desc: 'Threats of harm or incitement to physical violence' },
  { id: 'child_safety', label: 'Child Safety / CSAM', desc: 'Any harm, exploitation, or illegal content involving minors' },
  { id: 'sexual_exploitation', label: 'Non-consensual Sexual Content', desc: 'Sexual exploitation, unsolicited explicit imagery or requests' },
  { id: 'self_harm', label: 'Self-Harm or Suicide', desc: 'Content encouraging self-injury or suicide' },
  { id: 'fraud', label: 'Scam, Fraud, or Phishing', desc: 'Deceptive financial schemes, fake campus fees, or fake login links' },
  { id: 'illegal_activity', label: 'Illegal Goods or Contraband', desc: 'Sale of prohibited substances, academic cheating syndicates' },
  { id: 'malicious_content', label: 'Malware or Doxxing', desc: 'Posting phone numbers, hostel room coordinates, or malicious scripts' },
  { id: 'spam', label: 'Commercial Spam / Flooding', desc: 'Repetitive advertising or bot text' },
  { id: 'other', label: 'Other Safety Concern', desc: 'Other serious breach of Unimous safety guidelines' },
];

export const ReportModal: React.FC<ReportModalProps> = ({
  isOpen,
  publicCode,
  messageId,
  messagePreview,
  onClose,
  onReportSubmitted,
}) => {
  const [category, setCategory] = useState<ReportCategory>('harassment');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await unimousApi.report(publicCode, {
        message_id: messageId,
        category,
        note,
      });

      setSuccess(true);
      setTimeout(() => {
        onReportSubmitted();
        onClose();
      }, 1200);
    } catch (err: any) {
      setError(err.message || 'Failed to submit report.');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] animate-fadeIn">
      <div className="relative w-full max-w-md bg-[var(--paper)] border border-[var(--line)] rounded-2xl p-6 sm:p-7 text-[var(--ink)] shadow-2xl space-y-4">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-[var(--muted)] hover:text-[var(--ink)] rounded-lg hover:bg-[var(--surface)] transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-1 mb-4">
          <span className="font-mono text-xs uppercase tracking-wider text-[var(--accent)] font-semibold">
            SAFETY ESCALATION
          </span>
          <h3 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] tracking-tight">
            {messageId ? 'Report Dispatch' : 'Report Room'}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--muted)]">
            Your identity remains anonymous to the room creator and attendees.
          </p>
        </div>

        {messagePreview && (
          <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg mb-4 text-xs font-mono text-[var(--muted)] line-clamp-2">
            "{messagePreview}"
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-[var(--surface)] border border-red-500/40 text-red-500 rounded-lg text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success ? (
          <div className="py-8 text-center space-y-2">
            <Check className="w-8 h-8 text-[var(--ink)] mx-auto" />
            <h4 className="font-serif text-2xl text-[var(--ink)]">Report Filed</h4>
            <p className="text-xs sm:text-sm text-[var(--muted)] max-w-xs mx-auto">
              Recorded in the safety triage ledger. Content with repeated violations is quarantined pending review.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 font-sans text-sm">
            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-[var(--muted)] mb-1.5">
                Violation Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ReportCategory)}
                className="w-full text-sm bg-[var(--surface)] border border-[var(--line)] rounded-lg p-2.5 text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-[var(--muted)] mt-1">
                {CATEGORIES.find((c) => c.id === category)?.desc}
              </p>
            </div>

            <div>
              <label className="block text-xs font-mono uppercase tracking-wider text-[var(--muted)] mb-1.5">
                Notes for Moderator (Optional)
              </label>
              <textarea
                rows={3}
                maxLength={500}
                placeholder="Specific context or coordinates..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full bg-[var(--surface)] border border-[var(--line)] rounded-lg p-2.5 text-sm text-[var(--ink)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent)] resize-none"
              />
            </div>

            <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg text-xs text-[var(--muted)]">
              Severe or CSAM violations trigger immediate incident escalation and permanent cryptographic quarantine.
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-[#E5B54F] text-[#12110D] font-semibold text-sm rounded-lg hover:bg-[#D4A33E] active:scale-[0.99] transition shadow min-h-[46px] cursor-pointer"
            >
              {loading ? 'Submitting Report...' : 'File Confidential Report'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
