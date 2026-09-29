import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  Lock,
  Copy,
  Terminal,
  Check,
  Plus,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Profile, Room } from '../types/unimous';

interface HomeViewProps {
  currentUser: Profile | null;
  onJoinRoomByCode: (code: string) => void;
  onOpenCreateRoom: () => void;
  onOpenAuth: () => void;
  onOpenAcceptanceTests: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  currentUser,
  onJoinRoomByCode,
  onOpenCreateRoom,
  onOpenAuth,
  onOpenAcceptanceTests,
  onOpenLegal,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [myRooms, setMyRooms] = useState<any[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser) {
      loadMyRooms();
    }
  }, [currentUser]);

  const loadMyRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await unimousApi.getMyRooms();
      setMyRooms(res.rooms);
    } catch {
      // ignore
    } finally {
      setLoadingRooms(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) return;

    let cleanCode = codeInput.trim();
    if (cleanCode.includes('/r/')) {
      const parts = cleanCode.split('/r/');
      cleanCode = parts[1]?.split('?')[0]?.split('/')[0] || cleanCode;
    }
    onJoinRoomByCode(cleanCode);
  };

  const copyRoomLink = (publicCode: string) => {
    const url = `${window.location.origin}/r/${publicCode}`;
    navigator.clipboard.writeText(url);
    setCopiedCode(publicCode);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      {/* Notice Board Header */}
      <section className="border-b border-[var(--line)] pb-10">
        <div className="flex flex-col gap-4">
          <div className="font-mono text-[11px] uppercase tracking-widest text-[var(--muted)] flex items-center gap-3">
            <span>UNIMOUS DISPATCH</span>
            <span className="text-[var(--line)]">/</span>
            <span>EDITION 2026-v1</span>
            <span className="text-[var(--line)]">/</span>
            <span className="text-[var(--accent)] font-semibold">EPHEMERAL COMMONS</span>
          </div>

          <h1 className="font-serif text-4xl sm:text-6xl text-[var(--ink)] tracking-tight leading-[1.05] max-w-3xl">
            Anonymous to the crowd. <br />
            <span className="italic font-normal">Accountable to Unimous.</span>
          </h1>

          <p className="text-sm sm:text-base text-[var(--muted)] max-w-2xl leading-relaxed pt-1">
            Private, temporary spaces for departments, faculties, and schools. One persistent anonymous
            identifier per room. Rooms expire and purge in 24 hours.
          </p>
        </div>

        {/* Room Access Form: Ticket Stub Style */}
        <div className="mt-8 pt-6 border-t border-[var(--line)]">
          <div className="max-w-xl">
            <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] mb-2">
              Enter room with invitation code or URL
            </span>
            <form onSubmit={handleJoinSubmit} className="flex flex-col sm:flex-row items-stretch gap-2">
              <input
                type="text"
                placeholder="Paste code (e.g. 7qKm4... or /r/...)"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                className="flex-1 bg-[var(--paper)] border border-[var(--line)] px-3 py-2.5 text-sm font-mono text-[var(--ink)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--ink)] rounded-[2px]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] hover:opacity-90 transition flex items-center justify-center gap-2 min-h-[44px]"
              >
                <span>Enter Room</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
            <div className="flex items-center gap-4 text-[11px] font-mono text-[var(--muted)] mt-2">
              <span>• NO ROBOT INDEXING</span>
              <span>• ZERO TRACKING COOKIES</span>
              <span>• ROW-LOCKED CAPACITY</span>
            </div>
          </div>
        </div>
      </section>

      {/* Rules of Engagement / Charter */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
        <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
          <span className="font-mono text-[11px] uppercase text-[var(--muted)]">§ 01 / Identity</span>
          <h3 className="font-serif text-xl text-[var(--ink)] font-semibold">One Identity Per Account</h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Unique database constraints enforce exactly one anonymous identity (<code className="font-mono text-[11px]">№ 4821</code>) per user per room. Rejoining returns the same identity.
          </p>
        </div>

        <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
          <span className="font-mono text-[11px] uppercase text-[var(--muted)]">§ 02 / Lifecycle</span>
          <h3 className="font-serif text-xl text-[var(--ink)] font-semibold">Strict 24h Expiry</h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Deterministic state machines transition rooms from scheduled to active, to read-only, and permanent purge. No zombie rooms.
          </p>
        </div>

        <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
          <span className="font-mono text-[11px] uppercase text-[var(--muted)]">§ 03 / Scale</span>
          <h3 className="font-serif text-xl text-[var(--ink)] font-semibold">1,100 Capacity Limit</h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Tier 2 campus members host up to 1,100 participants. Large sessions enforce 3-second slow-mode and 5-report community hiding.
          </p>
        </div>
      </section>

      {/* User's Created Spaces */}
      {currentUser && (
        <section className="border-t border-[var(--line)] pt-8 space-y-4">
          <div className="flex items-baseline justify-between">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
                Author Archive
              </span>
              <h2 className="font-serif text-2xl text-[var(--ink)] font-medium">Your Active Spaces</h2>
            </div>
            <button
              onClick={onOpenCreateRoom}
              className="font-mono text-[11px] uppercase text-[var(--accent)] hover:underline flex items-center gap-1 font-semibold"
            >
              <Plus className="w-3 h-3" />
              <span>Create New Room</span>
            </button>
          </div>

          {loadingRooms ? (
            <div className="p-6 text-center font-mono text-xs text-[var(--muted)] border border-[var(--line)] rounded-[2px]">
              Querying ledger...
            </div>
          ) : myRooms.length === 0 ? (
            <div className="p-8 text-center border border-[var(--line)] rounded-[2px] space-y-3 bg-[var(--paper)]">
              <p className="font-serif text-lg text-[var(--ink)] italic">No rooms currently recorded.</p>
              <p className="text-xs text-[var(--muted)] max-w-sm mx-auto">
                Host an anonymous session for your department or campus cohort.
              </p>
              <button
                onClick={onOpenCreateRoom}
                className="px-4 py-2 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider font-medium rounded-[2px]"
              >
                Open First Room
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {myRooms.map((r) => (
                <div
                  key={r.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] uppercase px-1.5 py-0.5 border border-[var(--line)] text-[var(--ink)]">
                        {r.computed_status}
                      </span>
                      {r.has_password && (
                        <span className="font-mono text-[11px] text-[var(--muted)] flex items-center gap-1">
                          <Lock className="w-3 h-3" /> PWD
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-[var(--muted)]">
                        CODE: {r.public_code.slice(0, 10)}...
                      </span>
                    </div>
                    <h3 className="font-serif text-xl text-[var(--ink)]">{r.title}</h3>
                    <div className="font-mono text-[11px] text-[var(--muted)]">
                      {r.participant_count} / {r.participant_cap} PARTICIPANTS
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onJoinRoomByCode(r.public_code)}
                      className="px-3 py-1.5 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider rounded-[2px] hover:opacity-90"
                    >
                      Enter Room →
                    </button>
                    <button
                      onClick={() => copyRoomLink(r.public_code)}
                      className="p-2 border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] rounded-[2px] transition"
                      title="Copy Link"
                    >
                      {copiedCode === r.public_code ? (
                        <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Acceptance Test Banner - Styled as Ledger Index */}
      <section className="border border-[var(--line)] p-6 bg-[var(--surface)] rounded-[2px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono text-[11px] uppercase text-[var(--muted)] flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5" />
            <span>VERIFICATION DISPATCH / SECTION 17</span>
          </div>
          <h3 className="font-serif text-2xl text-[var(--ink)]">14 Acceptance Tests</h3>
          <p className="text-xs text-[var(--muted)] max-w-xl">
            Simultaneous join row-locks, clock injection state transitions, password lockout, and privacy boundaries.
          </p>
        </div>

        <button
          onClick={onOpenAcceptanceTests}
          className="px-4 py-2 border border-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--ink)] hover:text-[var(--paper)] text-[var(--ink)] font-mono text-xs uppercase tracking-wider transition rounded-[2px] shrink-0 min-h-[44px]"
        >
          Run Test Suite
        </button>
      </section>
    </div>
  );
};
