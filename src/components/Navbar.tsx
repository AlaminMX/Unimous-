import React, { useState, useEffect } from 'react';
import {
  Clock,
  Plus,
  Terminal,
  LogOut,
  ChevronDown,
  Check,
} from 'lucide-react';
import { Profile } from '../types/unimous';
import { unimousApi } from '../lib/api';

interface NavbarProps {
  currentUser: Profile | null;
  isAdmin: boolean;
  adminRole: string | null;
  onOpenAuth: () => void;
  onOpenCreateRoom: () => void;
  onOpenMyRooms: () => void;
  onOpenAdmin: () => void;
  onOpenAcceptanceTests: () => void;
  onOpenLegal: (tab?: 'terms' | 'privacy' | 'safety') => void;
  onNavigateHome: () => void;
  onUserChanged: (user: Profile | null, isAdmin: boolean, adminRole: string | null) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  isAdmin,
  adminRole,
  onOpenAuth,
  onOpenCreateRoom,
  onOpenMyRooms,
  onOpenAdmin,
  onOpenAcceptanceTests,
  onOpenLegal,
  onNavigateHome,
  onUserChanged,
}) => {
  const [clockInfo, setClockInfo] = useState<{ now: number; dateString: string } | null>(null);
  const [showPersonaMenu, setShowPersonaMenu] = useState(false);
  const [showClockControl, setShowClockControl] = useState(false);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    fetchClock();
    const interval = setInterval(fetchClock, 10000);
    return () => clearInterval(interval);
  }, []);

  const fetchClock = async () => {
    try {
      const res = await unimousApi.getClock();
      setClockInfo(res);
    } catch {
      // Clock fetch error
    }
  };

  const handleSwitchPersona = async (role: 'T0' | 'T1' | 'T2' | 'MODERATOR' | 'SUPER_ADMIN') => {
    setSwitching(true);
    try {
      const res = await unimousApi.devSwitchUser(role);
      onUserChanged(res.profile, res.isAdmin, res.adminRole);
      setShowPersonaMenu(false);
    } catch (err: any) {
      alert(err.message || 'Failed to switch user');
    } finally {
      setSwitching(false);
    }
  };

  const handleAdvanceClock = async (hours: number) => {
    try {
      const res = await unimousApi.advanceClock(hours * 3600000);
      setClockInfo(res);
    } catch {
      // ignore
    }
  };

  const handleResetClock = async () => {
    try {
      const res = await unimousApi.resetClock();
      setClockInfo(res);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    await unimousApi.logout();
    onUserChanged(null, false, null);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--line)] bg-[var(--paper)]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
        {/* Brand */}
        <div className="flex items-center gap-6">
          <button
            onClick={onNavigateHome}
            className="flex items-baseline gap-2.5 text-left focus:outline-none group"
          >
            <span className="font-serif text-2xl tracking-tight text-[var(--ink)] italic font-semibold leading-none">
              Unimous
            </span>
            <span className="font-mono text-[10px] tracking-wider text-[var(--muted)] uppercase border-l border-[var(--line)] pl-2">
              v1
            </span>
          </button>

          {/* Quick Nav Links */}
          <nav className="hidden md:flex items-center gap-4 font-mono text-[11px] text-[var(--muted)]">
            <button
              onClick={onNavigateHome}
              className="hover:text-[var(--ink)] transition uppercase"
            >
              Rooms
            </button>
            <button
              onClick={onOpenAcceptanceTests}
              className="hover:text-[var(--ink)] transition uppercase flex items-center gap-1"
            >
              <Terminal className="w-3 h-3" />
              <span>Suite (14)</span>
            </button>
            <button
              onClick={() => onOpenLegal('safety')}
              className="hover:text-[var(--ink)] transition uppercase"
            >
              Charter
            </button>
          </nav>
        </div>

        {/* Right Section */}
        <div className="flex items-center gap-2">
          {/* Injectable Clock Indicator & Control */}
          <div className="relative">
            <button
              onClick={() => setShowClockControl(!showClockControl)}
              className="hidden sm:flex items-center gap-1.5 font-mono text-[11px] text-[var(--muted)] border border-[var(--line)] bg-[var(--paper)] px-2.5 py-1.5 rounded-[2px] hover:border-[var(--ink)] hover:text-[var(--ink)] transition min-h-[36px]"
              title="Inspect or advance simulated server clock"
            >
              <Clock className="w-3 h-3 text-[var(--muted)]" />
              <span>
                {clockInfo
                  ? new Date(clockInfo.now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
                  : '--:--'}
              </span>
            </button>

            {showClockControl && (
              <div className="absolute right-0 mt-1 w-64 p-3 bg-[var(--paper)] border border-[var(--line)] rounded-[2px] shadow-sm z-50 text-xs">
                <div className="font-mono font-medium text-[var(--ink)] mb-1 flex items-center justify-between text-[11px] uppercase tracking-wider">
                  <span>Server Clock</span>
                  <button
                    onClick={handleResetClock}
                    className="text-[10px] text-[var(--muted)] hover:text-[var(--ink)] underline"
                  >
                    Reset
                  </button>
                </div>
                <p className="text-[var(--muted)] mb-3 font-mono text-[11px]">
                  {clockInfo ? new Date(clockInfo.now).toISOString().replace('T', ' ').slice(0, 19) : 'Loading...'}
                </p>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    onClick={() => handleAdvanceClock(1)}
                    className="py-1 px-1.5 border border-[var(--line)] hover:bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] text-center rounded-[2px]"
                  >
                    +1h
                  </button>
                  <button
                    onClick={() => handleAdvanceClock(6)}
                    className="py-1 px-1.5 border border-[var(--line)] hover:bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] text-center rounded-[2px]"
                  >
                    +6h
                  </button>
                  <button
                    onClick={() => handleAdvanceClock(24)}
                    className="py-1 px-1.5 border border-[var(--line)] hover:bg-[var(--surface)] text-[var(--ink)] font-mono text-[11px] text-center rounded-[2px]"
                  >
                    +24h
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Persona Switcher for dev testing */}
          <div className="relative">
            <button
              onClick={() => setShowPersonaMenu(!showPersonaMenu)}
              className="flex items-center gap-1 font-mono text-[11px] border border-[var(--line)] bg-[var(--paper)] text-[var(--ink)] px-2.5 py-1.5 rounded-[2px] hover:border-[var(--ink)] transition min-h-[36px]"
            >
              <span className="text-[var(--muted)] hidden sm:inline">Role:</span>
              <span className="font-semibold uppercase tracking-wider">
                {isAdmin
                  ? adminRole === 'SUPER_ADMIN'
                    ? 'Super'
                    : 'Mod'
                  : currentUser?.trust_tier || 'Guest'}
              </span>
              <ChevronDown className="w-3 h-3 text-[var(--muted)] ml-0.5" />
            </button>

            {showPersonaMenu && (
              <div className="absolute right-0 mt-1 w-52 py-1 bg-[var(--paper)] border border-[var(--line)] rounded-[2px] shadow-sm z-50 text-xs">
                <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-widest text-[var(--muted)] border-b border-[var(--line)]">
                  Switch Persona
                </div>
                <button
                  disabled={switching}
                  onClick={() => handleSwitchPersona('T0')}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface)] text-[var(--ink)] flex items-center justify-between border-b border-[var(--line)]"
                >
                  <div>
                    <div className="font-mono text-[11px] font-medium">T0 Unverified</div>
                    <div className="text-[10px] text-[var(--muted)]">Email unconfirmed</div>
                  </div>
                  {currentUser?.trust_tier === 'T0' && <Check className="w-3.5 h-3.5 text-[var(--ink)]" />}
                </button>
                <button
                  disabled={switching}
                  onClick={() => handleSwitchPersona('T1')}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface)] text-[var(--ink)] flex items-center justify-between border-b border-[var(--line)]"
                >
                  <div>
                    <div className="font-mono text-[11px] font-medium">T1 Verified</div>
                    <div className="text-[10px] text-[var(--muted)]">Cap 100 participants</div>
                  </div>
                  {currentUser?.trust_tier === 'T1' && !isAdmin && (
                    <Check className="w-3.5 h-3.5 text-[var(--ink)]" />
                  )}
                </button>
                <button
                  disabled={switching}
                  onClick={() => handleSwitchPersona('T2')}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface)] text-[var(--ink)] flex items-center justify-between border-b border-[var(--line)]"
                >
                  <div>
                    <div className="font-mono text-[11px] font-medium">T2 Trusted</div>
                    <div className="text-[10px] text-[var(--muted)]">Cap 1,100 participants</div>
                  </div>
                  {currentUser?.trust_tier === 'T2' && !isAdmin && (
                    <Check className="w-3.5 h-3.5 text-[var(--ink)]" />
                  )}
                </button>
                <button
                  disabled={switching}
                  onClick={() => handleSwitchPersona('MODERATOR')}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface)] text-[var(--ink)] flex items-center justify-between border-b border-[var(--line)]"
                >
                  <div>
                    <div className="font-mono text-[11px] font-medium">Moderator</div>
                    <div className="text-[10px] text-[var(--muted)]">Stealth view & actions</div>
                  </div>
                  {isAdmin && adminRole === 'MODERATOR' && (
                    <Check className="w-3.5 h-3.5 text-[var(--ink)]" />
                  )}
                </button>
                <button
                  disabled={switching}
                  onClick={() => handleSwitchPersona('SUPER_ADMIN')}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--surface)] text-[var(--ink)] flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono text-[11px] font-medium">Super Admin</div>
                    <div className="text-[10px] text-[var(--muted)]">Permanent purge & audits</div>
                  </div>
                  {isAdmin && adminRole === 'SUPER_ADMIN' && (
                    <Check className="w-3.5 h-3.5 text-[var(--ink)]" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Admin console button */}
          {isAdmin && (
            <button
              onClick={onOpenAdmin}
              className="px-2.5 py-1.5 font-mono text-[11px] border border-[var(--line)] text-[var(--ink)] rounded-[2px] hover:bg-[var(--surface)] transition uppercase min-h-[36px]"
            >
              Console
            </button>
          )}

          {/* Create Room Button - Single Accent Action or Solid Ink */}
          <button
            onClick={onOpenCreateRoom}
            className="flex items-center gap-1.5 bg-[var(--accent)] text-[var(--accent-ink)] font-mono uppercase tracking-wider text-[11px] font-medium px-3.5 py-1.5 rounded-[2px] hover:opacity-95 transition min-h-[36px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Room</span>
          </button>

          {/* User Status / Logout */}
          {currentUser ? (
            <div className="flex items-center gap-1">
              <button
                onClick={onOpenMyRooms}
                className="font-mono text-[11px] uppercase text-[var(--muted)] hover:text-[var(--ink)] px-2 py-1.5 rounded-[2px] transition min-h-[36px]"
              >
                My Rooms
              </button>
              <button
                onClick={handleLogout}
                className="p-1.5 text-[var(--muted)] hover:text-[var(--ink)] rounded-[2px] transition"
                title="Log out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuth}
              className="font-mono text-[11px] uppercase font-semibold text-[var(--ink)] border border-[var(--line)] hover:border-[var(--ink)] px-3 py-1.5 rounded-[2px] transition min-h-[36px]"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
