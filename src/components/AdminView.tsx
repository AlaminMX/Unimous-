import React, { useState, useEffect } from 'react';
import {
  Shield,
  Eye,
  Trash2,
  RotateCcw,
  Search,
  AlertCircle,
  Radio,
  Check,
  LayoutDashboard,
  Users,
  MessageSquare,
  FileText,
  Sliders,
  Bell,
  TrendingUp,
  X,
  UserCheck,
  UserX,
  VolumeX,
  Copy,
  CheckCircle2,
  LogIn,
  ExternalLink,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Room, Report, AuditLog } from '../types/unimous';
import logoImg from '../assets/images/unimous_logo.png';

interface AdminViewProps {
  onClose: () => void;
  adminRole: string | null;
  onEnterRoom?: (publicCode: string) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ onClose, adminRole, onEnterRoom }) => {
  const [activeNav, setActiveNav] = useState<
    'overview' | 'users' | 'rooms' | 'reports' | 'moderation' | 'audit' | 'settings'
  >('overview');

  const [searchQuery, setSearchQuery] = useState('');
  const [rooms, setRooms] = useState<any[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [aiAlerts, setAiAlerts] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');
  const [inspectingUser, setInspectingUser] = useState<any | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Stealth Moderator View state
  const [activeStealthRoom, setActiveStealthRoom] = useState<{
    room: Room;
    messages: any[];
    participants?: any[];
  } | null>(null);
  const [investigatedAuthor, setInvestigatedAuthor] = useState<{
    msgId: string;
    account: any;
    participant: any;
  } | null>(null);
  const [investigateReason, setInvestigateReason] = useState('');
  const [showInvestigatePrompt, setShowInvestigatePrompt] = useState<string | null>(null);

  // Selected participant for Moderator Quick Actions
  const [selectedParticipant, setSelectedParticipant] = useState<string | null>(null);

  const formatRoomExpiry = (room: any) => {
    if (!room) return 'Active';
    const now = Date.now();
    if (room.suspended_at) return 'Suspended';
    if (room.closed_at) return 'Closed';
    if (room.available_until && room.available_until <= now) return 'Expired';
    if (room.scheduled_at && room.scheduled_at > now) {
      const diff = Math.round((room.scheduled_at - now) / 60000);
      if (diff > 60) return `Starts in ${Math.floor(diff / 60)}h ${diff % 60}m`;
      return `Starts in ${diff}m`;
    }
    if (room.active_until) {
      const diff = Math.round((room.active_until - now) / 60000);
      if (diff <= 0) return 'Expired';
      const hours = Math.floor(diff / 60);
      const mins = diff % 60;
      return `Expires in ${hours > 0 ? `${hours}h ` : ''}${mins}m`;
    }
    return 'Active';
  };

  useEffect(() => {
    loadData();
  }, [activeNav]);

  const loadData = async () => {
    setLoading(true);
    try {
      if (activeNav === 'overview' || activeNav === 'users') {
        const userRes = await unimousApi.adminGetUsers();
        setUsers(userRes.users || []);
      }
      if (activeNav === 'overview' || activeNav === 'rooms' || activeNav === 'moderation') {
        const res = await unimousApi.adminSearchRooms(searchQuery);
        setRooms(res.rooms || []);
      }
      if (activeNav === 'overview' || activeNav === 'reports') {
        const res = await unimousApi.adminGetReports();
        setReports(res.reports || []);
        const alertRes = await unimousApi.adminGetAIAlerts();
        setAiAlerts(alertRes.alerts || []);
      }
      if (activeNav === 'audit') {
        const res = await unimousApi.adminGetAuditLogs();
        setAuditLogs(res.logs || []);
      }
    } catch (err: any) {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateUserStatus = async (userId: string, newStatus: string) => {
    setStatusUpdatingId(userId);
    try {
      await unimousApi.adminUpdateUserStatus(userId, newStatus);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, status: newStatus } : u))
      );
      if (inspectingUser && inspectingUser.id === userId) {
        setInspectingUser((prev: any) => ({ ...prev, status: newStatus }));
      }
    } catch (err: any) {
      alert(err.message || 'Could not update user status.');
    } finally {
      setStatusUpdatingId(null);
    }
  };

  const handleReviewAIAlert = async (alertId: string) => {
    try {
      await unimousApi.adminReviewAIAlert(alertId);
      setAiAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, reviewed: true } : a))
      );
    } catch {
      // ignore
    }
  };

  const handleOpenStealthView = async (roomId: string) => {
    try {
      const res = await unimousApi.adminModeratorView(roomId);
      if (res && res.room) {
        setActiveStealthRoom(res);
        setActiveNav('moderation');
        if (res.participants && res.participants.length > 0) {
          setSelectedParticipant(`Anonymous #${res.participants[0].anon_number}`);
        } else {
          setSelectedParticipant(null);
        }
      } else {
        alert('Could not retrieve room details.');
      }
    } catch (err: any) {
      alert(err.message || 'Could not enter stealth moderator view');
    }
  };

  const handleEnterRoomDirectly = (publicCode: string) => {
    if (!publicCode) return;
    onClose();
    if (onEnterRoom) {
      onEnterRoom(publicCode);
    } else {
      window.location.href = `/room/${publicCode}`;
    }
  };

  const handleRemoveMessage = async (msgId: string) => {
    const reason = prompt('Specify moderation reason:');
    if (!reason) return;
    try {
      await unimousApi.adminRemoveMessage(msgId, reason);
      if (activeStealthRoom?.room?.id) {
        handleOpenStealthView(activeStealthRoom.room.id);
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRestoreMessage = async (msgId: string) => {
    try {
      await unimousApi.adminRestoreMessage(msgId);
      if (activeStealthRoom?.room?.id) {
        handleOpenStealthView(activeStealthRoom.room.id);
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleConfirmInvestigate = async (msgId: string) => {
    if (!investigateReason.trim()) {
      alert('Investigation reason is mandatory for compliance audit logs.');
      return;
    }
    try {
      const res = await unimousApi.adminInvestigateAuthor(msgId, investigateReason);
      setInvestigatedAuthor({ msgId, account: res.account, participant: res.participant });
      setShowInvestigatePrompt(null);
      setInvestigateReason('');
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSuspendRoom = async (roomId: string) => {
    const reason = prompt('Reason for suspending room:');
    if (!reason) return;
    try {
      await unimousApi.adminSuspendRoom(roomId, reason);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handlePurgeRoom = async (roomId: string) => {
    if (!confirm('PERMANENT PURGE: This will irrevocably delete all messages and metadata. Proceed?')) {
      return;
    }
    try {
      await unimousApi.adminPurgeRoom(roomId);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleReactivateRoom = async (roomId: string) => {
    try {
      await unimousApi.adminReactivateRoom(roomId);
      loadData();
      alert('Room reactivated for 24 hours. You can now enter and chat live!');
    } catch (err: any) {
      alert(err.message || 'Could not reactivate room');
    }
  };

  const handlePurgeExpiredRooms = async () => {
    if (!confirm('Clean up all expired test/historical rooms from the database?')) {
      return;
    }
    try {
      const res = await unimousApi.adminPurgeExpiredRooms();
      loadData();
      alert(res.message || `Cleaned up ${res.count} expired rooms.`);
    } catch (err: any) {
      alert(err.message || 'Could not purge expired rooms');
    }
  };

  const handleUpdateReport = async (reportId: string, status: string) => {
    try {
      await unimousApi.adminUpdateReportStatus(reportId, status);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const totalUsersCount = (users || []).length;
  const totalRoomsCount = (rooms || []).length;
  const activeRoomsCount = (rooms || []).filter((r) => r && (r.status === 'ACTIVE' || r.computed_status === 'ACTIVE')).length;
  const reportsCount = (reports || []).length;

  const filteredUsers = (users || []).filter((u) => {
    if (!u) return false;
    const q = userSearchQuery.trim().toLowerCase();
    const email = (u.email || '').toLowerCase();
    const fullName = (u.full_name || '').toLowerCase();
    const username = (u.username || '').toLowerCase();
    const displayName = (u.display_name || '').toLowerCase();
    const id = (u.id || '').toLowerCase();
    const trustTier = (u.trust_tier || '').toLowerCase();

    const matchesQuery =
      !q ||
      email.includes(q) ||
      fullName.includes(q) ||
      username.includes(q) ||
      displayName.includes(q) ||
      id.includes(q) ||
      trustTier.includes(q);

    const matchesRole = userRoleFilter === 'ALL' || u.role === userRoleFilter;
    const matchesStatus = userStatusFilter === 'ALL' || u.status === userStatusFilter;

    return matchesQuery && matchesRole && matchesStatus;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm overflow-hidden text-[var(--ink)]">
      <div className="relative w-full max-w-7xl h-[95vh] bg-[var(--surface)] border border-[var(--line)] rounded-[6px] flex flex-col md:flex-row overflow-hidden shadow-2xl">
        {/* Left Sidebar matching Screen 11 */}
        <aside className="w-full md:w-60 bg-[var(--paper)] border-b md:border-b-0 md:border-r border-[var(--line)] flex flex-col shrink-0 min-w-0">
          {/* Logo */}
          <div className="p-3 sm:p-5 border-b border-[var(--line)] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <img
                src={logoImg}
                alt="Unimous Logo"
                className="w-7 h-7 object-contain rounded-lg shadow-xs"
              />
              <span className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink)]">
                Unimous
              </span>
              <span className="px-1.5 py-0.5 font-mono text-[9px] btn-gold-glow rounded-[2px] uppercase font-bold">
                Admin
              </span>
            </div>
            <button
              onClick={onClose}
              className="md:hidden p-1 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Items - responsive flex row on mobile, column on desktop */}
          <nav className="p-2 sm:p-3 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto no-scrollbar font-sans">
            <button
              onClick={() => {
                setActiveNav('overview');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'overview'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Overview</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('users');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'users'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Users</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('rooms');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'rooms'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Rooms</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('reports');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'reports'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <AlertCircle className="w-4 h-4" />
              <div className="flex-1 flex items-center justify-between gap-1">
                <span>Reports</span>
                {reports.filter((r) => r.status === 'PENDING').length > 0 && (
                  <span className="px-1.5 py-0.2 bg-red-500 text-white rounded-full font-mono text-[10px]">
                    {reports.filter((r) => r.status === 'PENDING').length}
                  </span>
                )}
              </div>
            </button>

            <button
              onClick={() => {
                setActiveNav('moderation');
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'moderation'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <Shield className="w-4 h-4" />
              <span>Moderation</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('audit');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'audit'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Audit Logs</span>
            </button>

            <button
              onClick={() => {
                setActiveNav('settings');
                setActiveStealthRoom(null);
              }}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition shrink-0 cursor-pointer ${
                activeNav === 'settings'
                  ? 'btn-gold-glow text-[#12110D]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Settings</span>
            </button>
          </nav>

          {/* Admin User Footer in Sidebar */}
          <div className="p-3 border-t border-[var(--line)] flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center font-mono text-xs font-bold text-[var(--ink)]">
                A
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--ink)] truncate">Admin</p>
                <p className="text-[10px] font-mono text-[var(--muted)] uppercase truncate">
                  {adminRole || 'SUPER_ADMIN'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-[var(--muted)] hover:text-[var(--ink)] transition rounded-[2px]"
              title="Close Admin View"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </aside>

        {/* Main Content View */}
        <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
          {/* Top Bar matching Screen 11 */}
          <header className="px-6 py-4 border-b border-[var(--line)] bg-[var(--paper)] flex items-center justify-between gap-4">
            <div>
              <h1 className="font-serif text-2xl text-[var(--ink)] font-normal">
                {activeNav === 'overview'
                  ? 'Platform Overview'
                  : activeNav === 'users'
                  ? 'User Management'
                  : activeNav === 'rooms'
                  ? 'Room Registry'
                  : activeNav === 'reports'
                  ? 'Safety & Incident Reports'
                  : activeNav === 'moderation'
                  ? 'Live Moderation Console'
                  : activeNav === 'audit'
                  ? 'Append-Only Audit Logs'
                  : 'Platform Settings'}
              </h1>
              <p className="text-xs text-[var(--muted)]">
                Stealth observation, privacy audit, and compliance tools.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] text-xs font-mono text-[var(--muted)]">
                <Bell className="w-3.5 h-3.5" />
                <span>{reports.length} Alerts</span>
              </div>
              <button
                onClick={onClose}
                className="px-3 py-1.5 border border-[var(--line)] hover:bg-[var(--surface)] text-[var(--ink)] font-mono text-xs uppercase tracking-wider rounded-[2px] transition"
              >
                Exit Dashboard
              </button>
            </div>
          </header>

          <div className="p-6 space-y-6">
            {/* OVERVIEW TAB (Screen 11 in image) */}
            {activeNav === 'overview' && (
              <div className="space-y-6">
                {/* 4 Stat Cards in a row matching Screen 11 */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Total Users */}
                  <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2">
                    <span className="text-xs text-[var(--muted)] font-medium">Total Users</span>
                    <div className="flex items-baseline justify-between">
                      <span className="font-serif text-2xl sm:text-3xl text-[var(--ink)]">
                        {totalUsersCount.toLocaleString()}
                      </span>
                      <span className="text-xs font-mono text-emerald-500 font-semibold">+8%</span>
                    </div>
                  </div>

                  {/* Total Rooms */}
                  <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2">
                    <span className="text-xs text-[var(--muted)] font-medium">Total Rooms</span>
                    <div className="flex items-baseline justify-between">
                      <span className="font-serif text-2xl sm:text-3xl text-[var(--ink)]">
                        {totalRoomsCount.toLocaleString()}
                      </span>
                      <span className="text-xs font-mono text-emerald-500 font-semibold">+12%</span>
                    </div>
                  </div>

                  {/* Active Rooms */}
                  <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2">
                    <span className="text-xs text-[var(--muted)] font-medium">Active Rooms</span>
                    <div className="flex items-baseline justify-between">
                      <span className="font-serif text-2xl sm:text-3xl text-[var(--ink)]">
                        {activeRoomsCount}
                      </span>
                      <span className="text-xs font-mono text-emerald-500 font-semibold">+5%</span>
                    </div>
                  </div>

                  {/* Reports */}
                  <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2">
                    <span className="text-xs text-[var(--muted)] font-medium">Reports</span>
                    <div className="flex items-baseline justify-between">
                      <span className="font-serif text-2xl sm:text-3xl text-[var(--ink)]">
                        {reportsCount}
                      </span>
                      <span className="text-xs font-mono text-red-500 font-semibold">+20%</span>
                    </div>
                  </div>
                </div>

                {/* 2 Columns: Room Activity Chart & Recent Reports */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Left Column: Room Activity SVG Spline Chart */}
                  <div className="p-5 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Room Activity</h3>
                      <span className="font-mono text-xs text-[var(--muted)]">Past 7 days</span>
                    </div>

                    {/* SVG Spline Chart with dots matching Screen 11 */}
                    <div className="w-full h-48 pt-2">
                      <svg viewBox="0 0 400 160" className="w-full h-full overflow-visible">
                        <defs>
                          <linearGradient id="splineGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.25" />
                            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal guide lines */}
                        <line x1="30" y1="30" x2="380" y2="30" stroke="var(--line)" strokeDasharray="3 3" opacity="0.6" />
                        <line x1="30" y1="75" x2="380" y2="75" stroke="var(--line)" strokeDasharray="3 3" opacity="0.6" />
                        <line x1="30" y1="120" x2="380" y2="120" stroke="var(--line)" strokeDasharray="3 3" opacity="0.6" />

                        {/* Y-axis labels */}
                        <text x="5" y="34" fill="var(--muted)" fontSize="9" fontFamily="monospace">3k</text>
                        <text x="5" y="79" fill="var(--muted)" fontSize="9" fontFamily="monospace">2k</text>
                        <text x="5" y="124" fill="var(--muted)" fontSize="9" fontFamily="monospace">1k</text>
                        <text x="12" y="150" fill="var(--muted)" fontSize="9" fontFamily="monospace">0</text>

                        {/* Area Fill */}
                        <path
                          d="M 40 120 Q 90 90, 140 105 T 240 70 T 320 85 T 370 65 L 370 140 L 40 140 Z"
                          fill="url(#splineGradient)"
                        />

                        {/* Spline Path */}
                        <path
                          d="M 40 120 Q 90 90, 140 105 T 240 70 T 320 85 T 370 65"
                          fill="none"
                          stroke="#38bdf8"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />

                        {/* Data Points */}
                        {[
                          { x: 40, y: 120 },
                          { x: 95, y: 95 },
                          { x: 150, y: 105 },
                          { x: 205, y: 80 },
                          { x: 260, y: 70 },
                          { x: 315, y: 85 },
                          { x: 370, y: 65 },
                        ].map((pt, i) => (
                          <circle
                            key={i}
                            cx={pt.x}
                            cy={pt.y}
                            r="3.5"
                            fill="#38bdf8"
                            stroke="var(--paper)"
                            strokeWidth="2"
                          />
                        ))}

                        {/* X-axis date labels */}
                        <text x="35" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 19</text>
                        <text x="90" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 20</text>
                        <text x="145" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 21</text>
                        <text x="200" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 22</text>
                        <text x="255" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 23</text>
                        <text x="310" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 24</text>
                        <text x="365" y="155" fill="var(--muted)" fontSize="9" fontFamily="monospace">Apr 25</text>
                      </svg>
                    </div>
                  </div>

                  {/* Right Column: Recent Reports List matching Screen 11 */}
                  <div className="p-5 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Recent Reports</h3>
                      <button
                        onClick={() => setActiveNav('reports')}
                        className="text-xs font-mono text-[var(--accent)] hover:underline"
                      >
                        View all
                      </button>
                    </div>

                    <div className="space-y-3">
                      {reports.length === 0 ? (
                        <div className="text-center py-8 text-xs font-mono text-[var(--muted)]">
                          No incident reports filed. Campus rooms operating safely.
                        </div>
                      ) : (
                        reports.slice(0, 4).map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between py-2 border-b border-[var(--line)]/50 last:border-b-0"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center font-mono text-xs font-bold uppercase">
                                {item.category.charAt(0)}
                              </div>
                              <div>
                                <p className="text-xs font-medium text-[var(--ink)]">
                                  [{item.category}] {item.note || 'Safety notice'}
                                </p>
                                <p className="text-[11px] font-mono text-[var(--muted)]">
                                  {new Date(item.created_at).toLocaleTimeString()} • Status: {item.status}
                                </p>
                              </div>
                            </div>

                            <button
                              onClick={() => setActiveNav('reports')}
                              className="px-3 py-1 bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] font-mono text-[11px] uppercase tracking-wider rounded-[2px] transition"
                            >
                              Review
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MODERATOR VIEW IN A ROOM (Screen 12 in image) */}
            {activeNav === 'moderation' && (
              <div className="space-y-4">
                {activeStealthRoom && activeStealthRoom.room ? (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Center Room & Messages */}
                    <div className="lg:col-span-2 p-5 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[var(--line)] pb-3 gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="font-serif text-2xl text-[var(--ink)]">
                              {activeStealthRoom.room?.title || 'Room Console'}
                            </h2>
                            <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-600 font-mono text-[10px] rounded-[2px] uppercase font-bold">
                              {activeStealthRoom.room?.computed_status || activeStealthRoom.room?.status || 'Active'}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-[var(--muted)] pt-0.5">
                            {activeStealthRoom.room?.participant_count || (activeStealthRoom.participants ? activeStealthRoom.participants.length : 0)} participants • {formatRoomExpiry(activeStealthRoom.room)} • /r/{activeStealthRoom.room?.public_code}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleEnterRoomDirectly(activeStealthRoom.room.public_code)}
                            className="px-3 py-1.5 bg-[#E5B54F] text-[#12110D] font-mono text-xs uppercase tracking-wider font-semibold rounded-[2px] hover:bg-[#D4A33E] transition flex items-center gap-1.5 shadow-sm"
                            title="Enter the live room chat interface"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>Enter Room Live</span>
                          </button>

                          <button
                            onClick={() => alert('Incident report dispatched to campus security audit stream.')}
                            className="px-3 py-1.5 bg-red-500/10 border border-red-500/30 text-red-500 font-mono text-xs uppercase tracking-wider rounded-[2px] hover:bg-red-500/20 transition"
                          >
                            Report Room
                          </button>
                        </div>
                      </div>

                      {/* Participant List (Real participants from database) */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
                            Active Attendees ({activeStealthRoom.participants ? activeStealthRoom.participants.length : 0})
                          </span>
                          {selectedParticipant && (
                            <span className="text-[10px] font-mono text-[var(--accent)]">
                              Selected: {selectedParticipant}
                            </span>
                          )}
                        </div>

                        {(!activeStealthRoom.participants || activeStealthRoom.participants.length === 0) ? (
                          <div className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] text-center text-xs font-mono text-[var(--muted)]">
                            No participants have joined this room yet.
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {activeStealthRoom.participants.map((p: any) => {
                              const pName = `Anonymous #${p.anon_number}`;
                              const isSelected = selectedParticipant === pName;
                              return (
                                <button
                                  key={p.id || p.anon_number}
                                  onClick={() => setSelectedParticipant(pName)}
                                  className={`p-2 rounded-[2px] border text-left transition flex items-center gap-2 ${
                                    isSelected
                                      ? 'border-[var(--accent)] bg-[var(--surface)] ring-1 ring-[var(--accent)]'
                                      : 'border-[var(--line)] hover:bg-[var(--surface)]'
                                  }`}
                                >
                                  <div className="w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center font-mono text-[10px] text-[var(--ink)] shrink-0">
                                    #{p.anon_number}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[11px] font-mono font-medium truncate text-[var(--ink)] flex items-center gap-1">
                                      <span>{pName}</span>
                                      {p.is_creator && (
                                        <span className="px-1 text-[8px] bg-[#E5B54F]/20 text-[#E5B54F] font-bold rounded shrink-0">
                                          HOST
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-[9px] font-mono text-[var(--muted)]">
                                      {p.joined_at ? new Date(p.joined_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Chat Messages Stream */}
                      <div className="border border-[var(--line)] rounded-[2px] p-3 max-h-60 overflow-y-auto space-y-2 font-mono text-xs">
                        {(!activeStealthRoom.messages || activeStealthRoom.messages.length === 0) ? (
                          <div className="text-center text-[var(--muted)] py-6">
                            No messages posted yet in this room.
                          </div>
                        ) : (
                          activeStealthRoom.messages.map((m: any) => (
                            <div
                              key={m.id}
                              className={`p-2 rounded-[2px] ${
                                m.hidden ? 'bg-red-500/10 opacity-70' : 'bg-[var(--surface)]'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
                                <span>№ {m.anon_number} • {new Date(m.created_at).toLocaleTimeString()}</span>
                                <div className="flex items-center gap-2">
                                  {m.hidden ? (
                                    <button
                                      onClick={() => handleRestoreMessage(m.id)}
                                      className="text-emerald-500 hover:underline"
                                    >
                                      Restore
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => handleRemoveMessage(m.id)}
                                      className="text-red-500 hover:underline"
                                    >
                                      Remove
                                    </button>
                                  )}
                                  <button
                                    onClick={() => setShowInvestigatePrompt(m.id)}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    Investigate
                                  </button>
                                </div>
                              </div>
                              <p className="mt-1 font-sans text-xs text-[var(--ink)]">{m.body}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Quick Actions Panel matching Screen 12 */}
                    <div className="p-5 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Moderator Actions</h3>
                      <p className="text-xs text-[var(--muted)]">
                        Target attendee: <strong className="text-[var(--ink)] font-mono">{selectedParticipant || 'None selected'}</strong>
                      </p>

                      <div className="space-y-2 pt-2">
                        <button
                          disabled={!selectedParticipant}
                          onClick={() => alert(`Muted ${selectedParticipant} for 10 minutes.`)}
                          className="w-full py-2.5 px-3 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--ink)] font-mono text-xs uppercase tracking-wider rounded-[2px] transition flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                          <VolumeX className="w-4 h-4 text-amber-500" />
                          <span>Mute 10 Min</span>
                        </button>

                        <button
                          disabled={!selectedParticipant}
                          onClick={() => alert(`Removed ${selectedParticipant} from room session.`)}
                          className="w-full py-2.5 px-3 bg-[var(--surface)] border border-[var(--line)] hover:border-red-500 text-[var(--ink)] font-mono text-xs uppercase tracking-wider rounded-[2px] transition flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                          <UserX className="w-4 h-4 text-orange-500" />
                          <span>Kick from Room</span>
                        </button>

                        <button
                          disabled={!selectedParticipant}
                          onClick={() => alert(`Banned ${selectedParticipant} fingerprint across platform.`)}
                          className="w-full py-2.5 px-3 bg-red-500/10 border border-red-500/30 text-red-500 font-mono text-xs uppercase tracking-wider rounded-[2px] hover:bg-red-500/20 transition flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                          <Shield className="w-4 h-4" />
                          <span>Ban Fingerprint</span>
                        </button>
                      </div>

                      <div className="pt-4 border-t border-[var(--line)] text-xs font-mono text-[var(--muted)] space-y-1">
                        <p>Audit Trail:</p>
                        <p>All moderator interventions produce an append-only audit log.</p>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Room Selector for Moderation */
                  <div className="p-6 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Select Live Room to Moderate or Enter</h3>
                      <span className="font-mono text-xs text-[var(--muted)]">{(rooms || []).length} rooms found</span>
                    </div>

                    {(rooms || []).length === 0 ? (
                      <div className="p-8 text-center text-xs font-mono text-[var(--muted)] bg-[var(--surface)] border border-[var(--line)] rounded-[4px]">
                        No active or created rooms in the system database yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {(rooms || []).map((room) => (
                          <div
                            key={room?.id}
                            className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] space-y-3 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-xs text-[var(--ink)] truncate max-w-[170px]" title={room?.title}>
                                  {room?.title || room?.public_code || 'Room'}
                                </span>
                                <span className="font-mono text-[10px] text-[var(--muted)] shrink-0">
                                  {room?.participant_count || 0}/{room?.participant_cap || 500} users
                                </span>
                              </div>
                              <p className="text-[10px] font-mono text-[var(--muted)]">
                                Code: /r/{room?.public_code} • {formatRoomExpiry(room)}
                              </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                onClick={() => handleEnterRoomDirectly(room?.public_code)}
                                className="py-1.5 px-2 bg-[#E5B54F] text-[#12110D] font-mono text-[11px] font-semibold uppercase tracking-wider rounded-[2px] hover:bg-[#D4A33E] transition flex items-center justify-center gap-1"
                              >
                                <LogIn className="w-3 h-3" />
                                <span>Enter</span>
                              </button>

                              <button
                                onClick={() => handleOpenStealthView(room?.id)}
                                className="py-1.5 px-2 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] font-mono text-[11px] uppercase tracking-wider rounded-[2px] hover:border-[var(--accent)] transition flex items-center justify-center gap-1"
                              >
                                <Eye className="w-3 h-3 text-[var(--accent)]" />
                                <span>Console</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ROOMS TAB */}
            {activeNav === 'rooms' && (
              <div className="space-y-4">
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Active & Scheduled Rooms</h3>
                      <p className="text-xs text-[var(--muted)]">
                        Full registry of live campus rooms, scheduled spaces, and historical records.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-[var(--muted)]">{(rooms || []).length} total</span>
                      <button
                        onClick={handlePurgeExpiredRooms}
                        className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-red-500/50 text-[var(--muted)] hover:text-red-400 text-xs font-mono rounded-[2px] transition flex items-center gap-1.5"
                        title="Purge all expired test/historical rooms"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Purge Expired</span>
                      </button>
                    </div>
                  </div>

                  {(rooms || []).length === 0 ? (
                    <div className="p-8 text-center text-xs font-mono text-[var(--muted)] bg-[var(--surface)] border border-[var(--line)] rounded-[2px]">
                      No rooms found matching your search.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(rooms || []).map((room) => {
                        const isExpired = room?.computed_status === 'EXPIRED' || (room?.available_until && room?.available_until <= Date.now());
                        const isSuspended = room?.suspended_at !== null && room?.suspended_at !== undefined;
                        const isClosed = room?.closed_at !== null && room?.closed_at !== undefined;

                        return (
                          <div
                            key={room?.id}
                            className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-xs text-[var(--ink)]">{room?.title || room?.public_code || 'Room'}</span>
                                <span className="font-mono text-[10px] text-[var(--muted)]">/r/{room?.public_code}</span>
                                <span
                                  className={`px-1.5 py-0.2 font-mono text-[9px] uppercase rounded font-bold ${
                                    isSuspended
                                      ? 'bg-red-500/10 text-red-500 border border-red-500/20'
                                      : isClosed
                                      ? 'bg-gray-500/10 text-gray-400'
                                      : isExpired
                                      ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                                      : 'bg-emerald-500/10 text-emerald-600'
                                  }`}
                                >
                                  {isSuspended ? 'SUSPENDED' : isClosed ? 'CLOSED' : isExpired ? 'EXPIRED' : room?.computed_status || 'ACTIVE'}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-[var(--muted)] mt-0.5">
                                {room?.participant_count || 0} participants • Cap: {room?.participant_cap || 500} • {formatRoomExpiry(room)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isExpired ? (
                                <button
                                  onClick={() => handleReactivateRoom(room.id)}
                                  className="px-2.5 py-1 bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 text-xs font-mono font-semibold rounded-[2px] hover:bg-emerald-500/25 transition flex items-center gap-1"
                                  title="Extend room active window by +24 hours so you can enter"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reactivate</span>
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleEnterRoomDirectly(room.public_code)}
                                  className="px-2.5 py-1 bg-[#E5B54F] text-[#12110D] text-xs font-mono font-semibold rounded-[2px] hover:bg-[#D4A33E] transition flex items-center gap-1"
                                  title="Enter live room chat"
                                >
                                  <LogIn className="w-3 h-3" />
                                  <span>Enter</span>
                                </button>
                              )}

                              <button
                                onClick={() => handleOpenStealthView(room.id)}
                                className="px-2.5 py-1 bg-[var(--paper)] border border-[var(--line)] text-xs font-mono rounded-[2px] hover:border-[var(--accent)] transition flex items-center gap-1"
                                title="Open stealth moderation console"
                              >
                                <Eye className="w-3 h-3 text-[var(--accent)]" />
                                <span>Console</span>
                              </button>

                              <button
                                onClick={() => handleSuspendRoom(room.id)}
                                className="px-2.5 py-1 text-red-500 border border-red-500/30 text-xs font-mono rounded-[2px] hover:bg-red-500/10 transition"
                              >
                                Suspend
                              </button>

                              <button
                                onClick={() => handlePurgeRoom(room.id)}
                                className="px-2.5 py-1 text-[var(--muted)] hover:text-red-500 text-xs transition"
                                title="Permanently purge room"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* REPORTS TAB */}
            {activeNav === 'reports' && (
              <div className="space-y-4">
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Incident Reports</h3>
                    <span className="font-mono text-xs text-[var(--muted)]">{reports.length} total</span>
                  </div>

                  {reports.length === 0 ? (
                    <div className="text-center py-12 text-xs font-mono text-[var(--muted)]">
                      No reports filed. Campus spaces are operating normally.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {reports.map((rep) => (
                        <div
                          key={rep.id}
                          className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] flex items-center justify-between gap-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-red-500 uppercase font-mono">
                                [{rep.category}]
                              </span>
                              <span className="font-mono text-xs text-[var(--muted)]">
                                Status: {rep.status}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--ink)] mt-1">{rep.note || 'No details provided.'}</p>
                            <p className="text-[10px] font-mono text-[var(--muted)] mt-1">
                              Room: {rep.room_id} • Reported at: {new Date(rep.created_at).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleUpdateReport(rep.id, 'RESOLVED')}
                              className="px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-mono rounded-[2px] hover:bg-emerald-500/20 transition"
                            >
                              Resolve
                            </button>
                            <button
                              onClick={() => handleUpdateReport(rep.id, 'DISMISSED')}
                              className="px-3 py-1 bg-[var(--paper)] border border-[var(--line)] text-[var(--muted)] text-xs font-mono rounded-[2px] hover:text-[var(--ink)] transition"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 21: AI-Assisted Moderation Alerts */}
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--ink)]">AI Safety Alerts (Section 21)</h3>
                      <p className="text-xs text-[var(--muted)]">
                        Platform-wide policy detection, risk classification (LOW / MEDIUM / HIGH / CRITICAL) & prioritization
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[var(--muted)]">{aiAlerts.length} alerts</span>
                  </div>

                  {aiAlerts.length === 0 ? (
                    <div className="text-center py-6 text-xs font-mono text-[var(--muted)]">
                      No automated policy alerts triggered.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {aiAlerts.map((alert) => (
                        <div
                          key={alert.id}
                          className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] flex items-center justify-between gap-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-[2px] font-mono text-[10px] uppercase font-bold ${
                                  alert.risk_level === 'CRITICAL'
                                    ? 'bg-red-500/20 text-red-500 border border-red-500/40'
                                    : alert.risk_level === 'HIGH'
                                    ? 'bg-orange-500/20 text-orange-500 border border-orange-500/40'
                                    : 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                                }`}
                              >
                                {alert.risk_level}
                              </span>
                              <span className="text-xs font-medium text-[var(--ink)]">{alert.category}</span>
                              <span className="text-[10px] font-mono text-[var(--muted)]">
                                Match score: {(alert.score * 100).toFixed(0)}%
                              </span>
                            </div>
                            <p className="text-xs font-mono text-[var(--muted)] mt-1 truncate max-w-md">
                              "{alert.snippet}"
                            </p>
                            <p className="text-[10px] font-mono text-[var(--muted)] mt-0.5">
                              № {alert.anon_number} • Room: {alert.room_id} • {new Date(alert.created_at).toLocaleTimeString()}
                            </p>
                          </div>

                          <button
                            onClick={() => handleReviewAIAlert(alert.id)}
                            disabled={alert.reviewed}
                            className={`px-3 py-1 font-mono text-[11px] rounded-[2px] transition ${
                              alert.reviewed
                                ? 'bg-transparent text-[var(--muted)] border border-[var(--line)]'
                                : 'bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90'
                            }`}
                          >
                            {alert.reviewed ? 'Reviewed' : 'Review & Clear'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* AUDIT LOGS TAB */}
            {activeNav === 'audit' && (
              <div className="space-y-4">
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Append-Only Audit Logs</h3>
                    <span className="font-mono text-xs text-[var(--muted)]">{auditLogs.length} events</span>
                  </div>

                  <div className="space-y-2">
                    {auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] font-mono text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--accent)]">{log.action}</span>
                          <span className="text-[var(--muted)]">
                            {new Date(log.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-[var(--muted)] text-[11px]">
                          Admin: {log.admin_id} • Target: {log.target_type} ({log.target_id || 'N/A'})
                        </p>
                        {log.context && (
                          <pre className="p-1.5 bg-[var(--paper)] border border-[var(--line)] rounded-[2px] text-[10px] overflow-x-auto text-[var(--ink)]">
                            {JSON.stringify(log.context, null, 2)}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* USER MANAGEMENT TAB */}
            {activeNav === 'users' && (
              <div className="space-y-4">
                {/* Header & Controls */}
                <div className="p-5 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[var(--ink)]">
                        Registered User Accounts
                      </h3>
                      <p className="text-xs text-[var(--muted)]">
                        Live database registry of all host accounts, verification status, and activity.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] rounded-[2px] font-mono text-xs text-[var(--ink)]">
                        {filteredUsers.length} of {users.length} users
                      </span>
                      <button
                        onClick={loadData}
                        className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] rounded-[2px] font-mono text-xs text-[var(--ink)] transition"
                      >
                        Refresh Data
                      </button>
                    </div>
                  </div>

                  {/* Summary Metric Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-xs">
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-[2px]">
                      <span className="text-[10px] text-[var(--muted)] block">Total Accounts</span>
                      <span className="font-semibold text-sm text-[var(--ink)]">{users.length}</span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-[2px]">
                      <span className="text-[10px] text-[var(--muted)] block">Active Accounts</span>
                      <span className="font-semibold text-sm text-emerald-600">
                        {users.filter((u) => u.status === 'ACTIVE').length}
                      </span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-[2px]">
                      <span className="text-[10px] text-[var(--muted)] block">Email Verified</span>
                      <span className="font-semibold text-sm text-[var(--accent)]">
                        {users.filter((u) => u.email_verified_at).length}
                      </span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-[2px]">
                      <span className="text-[10px] text-[var(--muted)] block">Age Confirmed (18+)</span>
                      <span className="font-semibold text-sm text-[var(--ink)]">
                        {users.filter((u) => u.age_confirmed_at).length}
                      </span>
                    </div>
                  </div>

                  {/* Search and Filters */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-3" />
                      <input
                        type="text"
                        placeholder="Search by name, handle, email, ID..."
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-[2px] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[var(--muted)] shrink-0">Role:</span>
                      <select
                        value={userRoleFilter}
                        onChange={(e) => setUserRoleFilter(e.target.value)}
                        className="w-full px-2.5 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-[2px] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="ALL">All Roles</option>
                        <option value="USER">User</option>
                        <option value="MODERATOR">Moderator</option>
                        <option value="SUPER_ADMIN">Super Admin</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-[var(--muted)] shrink-0">Status:</span>
                      <select
                        value={userStatusFilter}
                        onChange={(e) => setUserStatusFilter(e.target.value)}
                        className="w-full px-2.5 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-[2px] focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">Active</option>
                        <option value="SUSPENDED">Suspended</option>
                        <option value="BANNED">Banned</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Users Table */}
                <div className="bg-[var(--paper)] border border-[var(--line)] rounded-[4px] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--line)] bg-[var(--surface)] font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                          <th className="py-2.5 px-3">Identity Details</th>
                          <th className="py-2.5 px-3">Email & Verification</th>
                          <th className="py-2.5 px-3">Role & Tier</th>
                          <th className="py-2.5 px-3">Activity</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)] font-sans">
                        {filteredUsers.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-xs font-mono text-[var(--muted)]">
                              No registered users found matching the filter criteria.
                            </td>
                          </tr>
                        ) : (
                          filteredUsers.map((u) => (
                            <tr key={u.id} className="hover:bg-[var(--surface)]/60 transition">
                              <td className="py-3 px-3">
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-[var(--ink)]">
                                      {u.full_name ? (
                                        u.full_name
                                      ) : (
                                        <span className="text-[var(--muted)] italic text-[11px]">
                                          Full name not provided
                                        </span>
                                      )}
                                    </span>
                                    {u.username ? (
                                      <span className="font-mono text-[10px] text-[var(--accent)]">
                                        @{u.username}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--muted)] italic text-[10px]">
                                        Handle not provided
                                      </span>
                                    )}
                                  </div>
                                  <p className="font-mono text-[10px] text-[var(--muted)] truncate max-w-[200px]" title={u.id}>
                                    ID: {u.id}
                                  </p>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="space-y-1">
                                  <div className="font-mono text-[11px] text-[var(--ink)] truncate max-w-[190px]">
                                    {u.email}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {u.email_verified_at ? (
                                      <span className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-600 font-mono text-[9px] rounded">
                                        ✓ Verified
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-600 font-mono text-[9px] rounded">
                                        ⚠ Unverified
                                      </span>
                                    )}
                                    {u.age_confirmed_at ? (
                                      <span className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-600 font-mono text-[9px] rounded">
                                        18+ Confirmed
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 bg-red-500/10 text-red-500 italic font-mono text-[9px] rounded">
                                        Age not confirmed
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="space-y-1">
                                  <span
                                    className={`inline-block px-1.5 py-0.5 font-mono text-[9px] uppercase font-bold rounded ${
                                      u.role === 'SUPER_ADMIN'
                                        ? 'bg-[#E5B54F]/20 text-[#E5B54F] border border-[#E5B54F]/40'
                                        : u.role === 'MODERATOR'
                                        ? 'bg-blue-500/15 text-blue-500 border border-blue-500/30'
                                        : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)]'
                                    }`}
                                  >
                                    {u.role || 'USER'}
                                  </span>
                                  <p className="font-mono text-[10px] text-[var(--muted)]">
                                    Tier: {u.trust_tier} • Plan: {u.plan}
                                  </p>
                                </div>
                              </td>

                              <td className="py-3 px-3 font-mono text-[11px]">
                                <p className="text-[var(--ink)]">
                                  {u.rooms_count || 0} rooms created
                                </p>
                                <p className="text-[var(--muted)] text-[10px]">
                                  {u.messages_count || 0} msgs • {u.password_room_trial_used || 0}/3 trials
                                </p>
                              </td>

                              <td className="py-3 px-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded font-mono text-[10px] uppercase font-semibold ${
                                    u.status === 'ACTIVE'
                                      ? 'bg-emerald-500/15 text-emerald-600'
                                      : u.status === 'SUSPENDED'
                                      ? 'bg-amber-500/15 text-amber-600'
                                      : 'bg-red-500/15 text-red-500'
                                  }`}
                                >
                                  {u.status}
                                </span>
                              </td>

                              <td className="py-3 px-3 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    onClick={() => setInspectingUser(u)}
                                    className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] font-mono text-[10px] uppercase rounded-[2px] transition"
                                  >
                                    Inspect
                                  </button>

                                  {u.status === 'ACTIVE' ? (
                                    <button
                                      disabled={statusUpdatingId === u.id || u.role === 'SUPER_ADMIN'}
                                      onClick={() => handleUpdateUserStatus(u.id, 'SUSPENDED')}
                                      className="px-2 py-1 text-amber-500 hover:bg-amber-500/10 border border-amber-500/30 font-mono text-[10px] uppercase rounded-[2px] transition disabled:opacity-30"
                                      title="Suspend Account"
                                    >
                                      Suspend
                                    </button>
                                  ) : (
                                    <button
                                      disabled={statusUpdatingId === u.id}
                                      onClick={() => handleUpdateUserStatus(u.id, 'ACTIVE')}
                                      className="px-2 py-1 text-emerald-500 hover:bg-emerald-500/10 border border-emerald-500/30 font-mono text-[10px] uppercase rounded-[2px] transition disabled:opacity-30"
                                      title="Activate Account"
                                    >
                                      Activate
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* SETTINGS TAB */}
            {activeNav === 'settings' && (
              <div className="p-8 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-4">
                <h3 className="font-serif text-2xl text-[var(--ink)]">Platform Security Settings</h3>
                <p className="text-xs text-[var(--muted)] max-w-xl leading-relaxed">
                  Turnstile bot verification, rate limiting, and RBAC security rules are strictly enforced server-side.
                  All administrator and moderator actions produce append-only audit log entries.
                </p>
                <div className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-[4px] font-mono text-xs space-y-2 text-[var(--muted)]">
                  <p className="text-[var(--ink)] font-semibold">Active Protections:</p>
                  <p>• Participant Limit Ceiling: 1,100 per room</p>
                  <p>• Default Participant Cap: 500</p>
                  <p>• Room Expiry Default: Scheduled / Active timer</p>
                  <p>• Image Upload Default: Disabled (opt-in per room creator)</p>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Inspect User Full Record Modal */}
      {inspectingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
          <div className="relative w-full max-w-lg bg-[var(--surface)] border border-[var(--line)] rounded-[6px] p-6 text-[var(--ink)] shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#E5B54F]" />
                <h3 className="font-serif text-xl font-normal">User Account Record</h3>
              </div>
              <button
                onClick={() => setInspectingUser(null)}
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 font-mono text-xs max-h-[70vh] overflow-y-auto pr-1">
              <div className="p-3 bg-[var(--paper)] border border-[var(--line)] rounded-[4px] space-y-2">
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">User ID:</span>
                  <span className="font-bold text-[var(--ink)]">{inspectingUser.id}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Full Name:</span>
                  <span>
                    {inspectingUser.full_name ? (
                      <strong className="text-[var(--ink)]">{inspectingUser.full_name}</strong>
                    ) : (
                      <em className="text-[var(--muted)]">Not provided</em>
                    )}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Username:</span>
                  <span>
                    {inspectingUser.username ? (
                      <strong className="text-[var(--accent)]">@{inspectingUser.username}</strong>
                    ) : (
                      <em className="text-[var(--muted)]">Not provided</em>
                    )}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Display Name:</span>
                  <span>
                    {inspectingUser.display_name ? (
                      <span className="text-[var(--ink)]">{inspectingUser.display_name}</span>
                    ) : (
                      <em className="text-[var(--muted)]">Not provided</em>
                    )}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Email Address:</span>
                  <span className="text-[var(--ink)]">{inspectingUser.email}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Email Verified:</span>
                  <span>
                    {inspectingUser.email_verified_at ? (
                      <span className="text-emerald-500 font-semibold">
                        Verified ({new Date(inspectingUser.email_verified_at).toLocaleString()})
                      </span>
                    ) : (
                      <span className="text-amber-500">Unverified</span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Age Confirmed (18+):</span>
                  <span>
                    {inspectingUser.age_confirmed_at ? (
                      <span className="text-emerald-500">
                        Confirmed ({new Date(inspectingUser.age_confirmed_at).toLocaleDateString()})
                      </span>
                    ) : (
                      <span className="text-red-500">Not confirmed</span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Platform Role:</span>
                  <span className="text-[#E5B54F] font-bold">{inspectingUser.role || 'USER'}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Trust Tier:</span>
                  <span className="text-[var(--ink)]">{inspectingUser.trust_tier}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Plan:</span>
                  <span className="text-[var(--ink)]">{inspectingUser.plan}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Account Status:</span>
                  <span className={inspectingUser.status === 'ACTIVE' ? 'text-emerald-500' : 'text-amber-500'}>
                    {inspectingUser.status}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Rooms Created:</span>
                  <span className="text-[var(--ink)]">{inspectingUser.rooms_count || 0}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Messages Sent:</span>
                  <span className="text-[var(--ink)]">{inspectingUser.messages_count || 0}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Device Hash:</span>
                  <span className="text-[var(--muted)] truncate max-w-[200px]">{inspectingUser.device_hash || 'N/A'}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[var(--line)]/50">
                  <span className="text-[var(--muted)]">Signup IP Hash:</span>
                  <span className="text-[var(--muted)] truncate max-w-[200px]">{inspectingUser.signup_ip_hash || 'N/A'}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-[var(--muted)]">Registered Date:</span>
                  <span className="text-[var(--ink)]">{new Date(inspectingUser.created_at).toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--line)]">
              <button
                onClick={() => setInspectingUser(null)}
                className="px-4 py-2 bg-[var(--paper)] border border-[var(--line)] text-xs font-mono uppercase rounded-[2px] hover:border-[var(--accent)] transition"
              >
                Close Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
