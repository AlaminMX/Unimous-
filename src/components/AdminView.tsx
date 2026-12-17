import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  Eye,
  Trash2,
  Search,
  AlertCircle,
  Radio,
  Check,
  LayoutDashboard,
  Users,
  MessageSquare,
  FileText,
  Sliders,
  ArrowRight,
  ArrowUpRight,
  RefreshCw,
  Activity,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  UserCheck,
  UserX,
  Copy,
  CheckCircle2,
  LogIn,
  ExternalLink,
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Room, Report, AuditLog, Profile } from '../types/unimous';
import './AdminView.css';
import logoImg from '../assets/images/unimous_logo.webp?inline';

interface AdminViewProps {
  onClose: () => void;
  adminRole: string | null;
  onEnterRoom?: (publicCode: string) => void;
}

const sections = {
  overview: { label: 'Overview', title: 'Moderation overview', description: 'Review reported content and see which rooms are active.', icon: LayoutDashboard },
  reports: { label: 'Reports', title: 'Report queue', description: 'Triage student reports and review automated safety alerts.', icon: AlertCircle },
  moderation: { label: 'Moderation', title: 'Room moderation', description: 'Inspect room messages and take action on individual posts.', icon: Shield },
  rooms: { label: 'Rooms', title: 'Room registry', description: 'Find rooms and manage their availability.', icon: MessageSquare },
  users: { label: 'Users', title: 'User accounts', description: 'Search accounts and manage access.', icon: Users },
  audit: { label: 'Audit log', title: 'Audit log', description: 'Review recorded moderation actions.', icon: FileText },
  settings: { label: 'Settings', title: 'Platform settings', description: 'Reference the room defaults used by Unimous.', icon: Sliders },
} as const;

type Section = keyof typeof sections;
type Action = { title: string; description: string; label: string; reason?: boolean; run: (reason: string) => Promise<void> };

export const AdminView: React.FC<AdminViewProps> = ({ onClose, adminRole, onEnterRoom }) => {
  const [activeNav, setActiveNav] = useState<Section>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [reportFilter, setReportFilter] = useState('OPEN');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [pendingAction, setPendingAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionReason, setActionReason] = useState('');
  const requestId = useRef(0);
  const roomRequestId = useRef(0);
  const content = useRef<HTMLElement>(null);
  const workspace = useRef<HTMLDialogElement>(null);
  const mobileSidebar = useRef<HTMLDialogElement>(null);
  const userDialog = useRef<HTMLDialogElement>(null);
  const actionDialog = useRef<HTMLDialogElement>(null);

  const notify = (message: string, error = true) => setNotice({ message, error });

  const [rooms, setRooms] = useState<any[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [moderators, setModerators] = useState<{ id: string; name: string }[]>([]);
  const [assigningReport, setAssigningReport] = useState<string | null>(null);
  const [reportEvidence, setReportEvidence] = useState<{
    reportId: string;
    message: Awaited<ReturnType<typeof unimousApi.adminGetReportEvidence>>['message'];
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [aiAlerts, setAiAlerts] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');
  const [inspectingUser, setInspectingUser] = useState<any | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Stealth Moderator View state
  const [activeStealthRoom, setActiveStealthRoom] = useState<{
    room: Room;
    messages: any[];
    participants?: any[];
  } | null>(null);
  const [investigatedAuthor, setInvestigatedAuthor] = useState<{ messageId: string; account: Profile } | null>(null);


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
    content.current?.scrollTo(0, 0);
    void loadData();
    return () => { requestId.current += 1; };
  }, [activeNav]);

  useEffect(() => {
    const dialog = workspace.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (inspectingUser && !userDialog.current?.open) userDialog.current?.showModal();
  }, [inspectingUser]);

  useEffect(() => {
    if (pendingAction) actionDialog.current?.showModal();
  }, [pendingAction]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {
      if (desktop.matches) mobileSidebar.current?.close();
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const openMobileMenu = () => {
    mobileSidebar.current?.showModal();
    setMobileMenuOpen(true);
  };

  const openAction = (action: Action) => {
    setActionReason('');
    setActionError('');
    setPendingAction(action);
  };

  const submitAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingAction || busy || (pendingAction.reason && !actionReason.trim())) return;
    setBusy(true);
    setActionError('');
    try {
      await pendingAction.run(actionReason.trim());
      actionDialog.current?.close();
      setPendingAction(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The action could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const loadData = async () => {
    if (activeNav === 'settings') return;
    const id = ++requestId.current;
    setLoading(true);
    setLoadError('');
    const tasks: Promise<void>[] = [];
    const load = <T,>(request: Promise<T>, apply: (result: T) => void) => {
      tasks.push(request.then((result) => { if (id === requestId.current) apply(result); }));
    };
    if (activeNav === 'overview' || activeNav === 'users') {
      load(unimousApi.adminGetUsers(), result => setUsers(result.users || []));
    }
    if (activeNav === 'overview' || activeNav === 'rooms' || activeNav === 'moderation') {
      load(unimousApi.adminSearchRooms(''), result => setRooms(result.rooms || []));
    }
    if (activeNav === 'overview' || activeNav === 'reports') {
      load(unimousApi.adminGetReports(), result => setReports(result.reports || []));
      load(unimousApi.adminGetAIAlerts(), result => setAiAlerts(result.alerts || []));
    }
    if (activeNav === 'reports') {
      load(unimousApi.adminGetModerators(), result => setModerators(result.moderators));
    }
    if (activeNav === 'audit') {
      load(unimousApi.adminGetAuditLogs(), result => setAuditLogs(result.logs || []));
    }
    const results = await Promise.allSettled(tasks);
    if (id !== requestId.current) return;
    if (results.some(result => result.status === 'rejected')) {
      setLoadError('Some dashboard data could not be loaded. Refresh to try again.');
    }
    setLoading(false);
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
      notify('Account status updated.', false);
    } catch (err: any) {
      notify(err.message || 'Could not update user status.');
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
      notify('Could not mark the alert as reviewed.');
    }
  };

  const handleOpenStealthView = async (roomId: string) => {
    const id = ++roomRequestId.current;
    setInvestigatedAuthor(null);
    try {
      const res = await unimousApi.adminModeratorView(roomId);
      if (id !== roomRequestId.current) return;
      if (res && res.room) {
        setActiveStealthRoom(res);
        setActiveNav('moderation');
      } else {
        notify('Could not retrieve room details.');
      }
    } catch (err: any) {
      if (id === roomRequestId.current) notify(err.message || 'Could not open the room.');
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

  const handleRemoveMessage = (msgId: string) => openAction({
    title: 'Remove message?',
    description: 'This message will be hidden from the room. You can restore it later.',
    label: 'Remove message',
    reason: true,
    run: async reason => {
      await unimousApi.adminRemoveMessage(msgId, reason);
      if (activeStealthRoom) await handleOpenStealthView(activeStealthRoom.room.id);
      notify('Message removed.', false);
    },
  });

  const handleRestoreMessage = async (msgId: string) => {
    try {
      await unimousApi.adminRestoreMessage(msgId);
      if (activeStealthRoom) await handleOpenStealthView(activeStealthRoom.room.id);
      notify('Message restored.', false);
    } catch (err: any) {
      notify(err.message || 'The action could not be completed.');
    }
  };

  const assignReport = async (reportId: string, moderatorId: string | null) => {
    setAssigningReport(reportId);
    try {
      const { report } = await unimousApi.adminAssignReport(reportId, moderatorId);
      setReports(previous => previous.map(item => item.id === reportId ? report : item));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The report could not be assigned.');
    } finally {
      setAssigningReport(null);
    }
  };

  const viewReportEvidence = (reportId: string) => openAction({
    title: 'View reported message?',
    description: 'Enter a reason. Evidence access is recorded in the audit log.',
    label: 'View evidence',
    reason: true,
    run: async reason => {
      const { message } = await unimousApi.adminGetReportEvidence(reportId, reason);
      setReportEvidence({ reportId, message });
    },
  });

  const handleInvestigate = (messageId: string) => openAction({
    title: 'Reveal message author?',
    description: 'Enter a reason for viewing the account behind this message. The investigation is recorded in the audit log.',
    label: 'Reveal author',
    reason: true,
    run: async reason => {
      const result = await unimousApi.adminInvestigateAuthor(messageId, reason);
      setInvestigatedAuthor({ messageId, account: result.account });
    },
  });

  const handleSuspendRoom = (roomId: string) => openAction({
    title: 'Suspend room?',
    description: 'Participants will lose access to this room.',
    label: 'Suspend room',
    reason: true,
    run: async reason => {
      await unimousApi.adminSuspendRoom(roomId, reason);
      void loadData();
      notify('Room suspended.', false);
    },
  });

  const handlePurgeRoom = (roomId: string) => openAction({
    title: 'Permanently purge room?',
    description: 'The room will become unavailable and its messages will be permanently deleted.',
    label: 'Purge room',
    run: async () => {
      await unimousApi.adminPurgeRoom(roomId);
      void loadData();
      notify('Room purged.', false);
    },
  });

  const handlePurgeExpiredRooms = () => openAction({
    title: 'Purge past-deadline rooms?',
    description: 'Messages in rooms past their 24-hour access deadline will be permanently deleted.',
    label: 'Purge past-deadline rooms',
    run: async () => {
      const result = await unimousApi.adminPurgeExpiredRooms();
      void loadData();
      notify(result.message || `Purged ${result.count} rooms.`, false);
    },
  });

  const handleUpdateReport = async (reportId: string, status: string) => {
    try {
      const result = await unimousApi.adminUpdateReportStatus(reportId, status);
      setReports(previous => previous.map(report => report.id === reportId ? result.report : report));
      notify('Report status updated.', false);
    } catch (err: any) {
      notify(err.message || 'The action could not be completed.');
    }
  };

  const pendingReports = reports.filter(report => report.status === 'PENDING');
  const activeRooms = rooms.filter(room => (room.computed_status || room.status) === 'ACTIVE');
  const openReports = reports.filter(report => report.status !== 'RESOLVED');
  const visibleReports = reportFilter === 'ALL' ? reports : reportFilter === 'OPEN'
    ? openReports : reports.filter(report => report.status === reportFilter);
  const roomQuery = searchQuery.trim().toLowerCase();
  const visibleRooms = rooms.filter(room => !roomQuery ||
    [room.title, room.public_code, room.computed_status].some(value => value?.toLowerCase().includes(roomQuery)));
  const section = sections[activeNav];
  const isSuperAdmin = adminRole === 'SUPER_ADMIN';

  const navigate = (section: Section) => {
    roomRequestId.current += 1;
    if (section !== 'moderation') {
      setActiveStealthRoom(null);
      setInvestigatedAuthor(null);
    }
    setLoading(section !== 'settings');
    setLoadError('');
    setNotice(null);
    setReportEvidence(null);
    setActiveNav(section);
  };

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

  const navigation = (
        <nav className="admin-nav" aria-label="Admin sections">
          {(Object.keys(sections) as Section[]).map(key => {
            const item = sections[key];
            const Icon = item.icon;
            return (
              <button key={key} type="button" aria-label={item.label} title={item.label} aria-current={activeNav === key ? 'page' : undefined}
                onClick={() => { mobileSidebar.current?.close(); if (key !== activeNav) navigate(key); }}>
                <Icon size={18} aria-hidden="true" />
                <span className="admin-nav-label">{item.label}</span>
                {key === 'reports' && pendingReports.length > 0 &&
                  <span className="admin-nav-count" aria-label={`${pendingReports.length} pending`}>{pendingReports.length}</span>}
              </button>
            );
          })}
        </nav>
  );

  const sidebarFooter = (
        <div className="admin-sidebar-footer">
          <div className="admin-role-icon"><Shield size={17} /></div>
          <div><strong>{isSuperAdmin ? 'Super admin' : adminRole === 'MODERATOR' ? 'Moderator' : 'Admin'}</strong></div>
          <button className="admin-icon-button" type="button" onClick={onClose} aria-label="Exit dashboard" title="Exit dashboard"><LogIn size={17} /></button>
        </div>
  );

  return (
    <dialog className="admin-workspace" data-sidebar-collapsed={sidebarCollapsed} ref={workspace} aria-labelledby="admin-title" onCancel={event => {
      if (event.target === event.currentTarget) {
        event.preventDefault();
        onClose();
      }
    }}>
      <aside className="admin-sidebar admin-sidebar-desktop">
        <div className="admin-brand">
          <img src={logoImg} alt="" />
          <div><strong>Unimous</strong><span>Administration</span></div>
          <button type="button" className="admin-icon-button admin-collapse" aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed(value => !value)}>
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>
        {navigation}
        {sidebarFooter}
      </aside>

      <dialog className="admin-mobile-drawer" id="admin-mobile-drawer" ref={mobileSidebar} aria-labelledby="admin-mobile-title"
        onClose={() => setMobileMenuOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) mobileSidebar.current?.close(); }}>
        <aside className="admin-sidebar">
          <div className="admin-brand">
            <img src={logoImg} alt="" />
            <div><strong>Unimous</strong><span id="admin-mobile-title">Administration</span></div>
            <button type="button" className="admin-icon-button admin-collapse" onClick={() => mobileSidebar.current?.close()} aria-label="Close sidebar"><X size={19} /></button>
          </div>
          {navigation}
          {sidebarFooter}
        </aside>
      </dialog>

      <main className="admin-main" ref={content} aria-busy={loading}>
        <div className="admin-topbar">
          <div className="admin-topbar-location">
            <button type="button" className="admin-icon-button admin-menu-trigger" aria-label="Open sidebar"
              aria-haspopup="dialog" aria-controls="admin-mobile-drawer" aria-expanded={mobileMenuOpen}
              onClick={openMobileMenu}><Menu size={22} /></button>
            <span><span className="admin-breadcrumb-parent">Administration <span aria-hidden="true">/</span></span> <strong>{section.label}</strong></span>
          </div>
          {activeNav !== 'settings' && (
            <button type="button" className="admin-button" onClick={loadData} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'admin-spin' : undefined} />
              {loading ? 'Refreshing' : 'Refresh'}
            </button>
          )}
        </div>
        <div className="admin-content">
          <header className="admin-heading">
            <div>
              <h1 id="admin-title">{section.title}</h1>
              <p>{section.description}</p>
            </div>
            {activeNav === 'overview' && <button type="button" className="admin-button admin-primary" onClick={() => navigate('reports')}>Open report queue <ArrowUpRight size={17} /></button>}
          </header>

          {loadError && <div className="admin-notice" role="alert"><AlertCircle size={17} /> {loadError}</div>}
          {notice && (
            <div className="admin-notice" data-success={!notice.error} role={notice.error ? 'alert' : 'status'}>
              {notice.error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />} <span>{notice.message}</span>
              <button type="button" className="admin-icon-button" onClick={() => setNotice(null)} aria-label="Dismiss message"><X size={16} /></button>
            </div>
          )}

          {(activeNav === 'rooms' || (activeNav === 'moderation' && !activeStealthRoom)) && (
            <label className="admin-search">
              <Search size={17} aria-hidden="true" />
              <input type="search" aria-label="Search rooms" placeholder="Search by room name, code or status" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
            </label>
          )}

          {activeNav === 'overview' && (
            <>
              <div className="admin-metrics">
                {([
                  ['Accounts loaded', users.length, Users, 'users', 'violet'],
                  ['Rooms in registry', rooms.length, MessageSquare, 'rooms', 'blue'],
                  ['Active rooms', activeRooms.length, Activity, 'moderation', 'green'],
                  ['Open reports', openReports.length, AlertCircle, 'reports', 'amber'],
                ] as const).map(([label, count, Icon, target, tone]) => (
                  <button type="button" className="admin-metric" key={label} onClick={() => navigate(target)}>
                    <div><span className="admin-metric-icon" data-tone={tone}><Icon size={19} /></span><ArrowUpRight size={16} className="admin-muted" /></div>
                    <strong>{loading || loadError ? '—' : count.toLocaleString()}</strong>
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <div className="admin-overview-grid">
                <section className="admin-panel">
                  <header><div><h2>Report queue</h2><p>Open reports, with pending items first.</p></div><button type="button" className="admin-text-button" onClick={() => navigate('reports')}>View all <ArrowRight size={15} /></button></header>
                  {loading ? <p className="admin-empty">Loading reports…</p> : openReports.length === 0 ? <p className="admin-empty">{loadError ? 'No reports loaded.' : 'No open reports.'}</p> : (
                    <ul>{[...pendingReports, ...openReports.filter(report => report.status !== 'PENDING')].slice(0, 5).map(report => (
                      <li key={report.id}><span className="admin-metric-icon" data-tone="amber"><AlertCircle size={17} /></span>
                        <div><strong>{report.category.replaceAll('_', ' ')}</strong><p>{report.note || new Date(report.created_at).toLocaleDateString()}</p></div>
                        <span className="admin-status" data-status={report.status}>{report.status.toLowerCase()}</span>
                      </li>
                    ))}</ul>
                  )}
                </section>
                <section className="admin-panel">
                  <header><div><h2>Active rooms</h2><p>Rooms currently open for conversation.</p></div><button type="button" className="admin-text-button" onClick={() => navigate('rooms')}>Registry <ArrowRight size={15} /></button></header>
                  {loading ? <p className="admin-empty">Loading rooms…</p> : activeRooms.length === 0 ? <p className="admin-empty">{loadError ? 'No rooms loaded.' : 'No rooms are active.'}</p> : (
                    <ul>{activeRooms.slice(0, 5).map(room => (
                      <li key={room.id}><span className="admin-metric-icon" data-tone="green"><MessageSquare size={17} /></span>
                        <div><strong>{room.title || 'Untitled room'}</strong><p>{room.participant_count || 0} participants · {formatRoomExpiry(room)}</p></div>
                        <button type="button" className="admin-text-button" onClick={() => handleOpenStealthView(room.id)}>Inspect <ArrowRight size={15} /></button>
                      </li>
                    ))}</ul>
                  )}
                </section>
              </div>
            </>
          )}

            {/* MODERATOR VIEW IN A ROOM (Screen 12 in image) */}
            {activeNav === 'moderation' && (
              <div className="space-y-4">
                {activeStealthRoom && activeStealthRoom.room ? (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Center Room & Messages */}
                    <div className="lg:col-span-2 p-5 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[var(--line)] pb-3 gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="font-serif text-2xl text-[var(--ink)]">
                              {activeStealthRoom.room?.title || 'Room Console'}
                            </h2>
                            <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-600 text-[10px] rounded-md uppercase font-bold">
                              {activeStealthRoom.room?.computed_status || activeStealthRoom.room?.status || 'Active'}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--muted)] pt-0.5">
                            {activeStealthRoom.room?.participant_count || (activeStealthRoom.participants ? activeStealthRoom.participants.length : 0)} participants • {formatRoomExpiry(activeStealthRoom.room)} • /r/{activeStealthRoom.room?.public_code}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleEnterRoomDirectly(activeStealthRoom.room.public_code)}
                            className="px-3 py-1.5 bg-[#E5B54F] text-[#12110D] text-xs uppercase tracking-wider font-semibold rounded-md hover:bg-[#D4A33E] transition flex items-center gap-1.5 shadow-sm"
                            title="Enter the live room chat interface"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>Enter live room</span>
                          </button>


                        </div>
                      </div>

                      {/* Participant List (Real participants from database) */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="block text-[11px] uppercase tracking-wider text-[var(--muted)]">
                            Participants ({activeStealthRoom.participants ? activeStealthRoom.participants.length : 0})
                          </span>
                        </div>

                        {(!activeStealthRoom.participants || activeStealthRoom.participants.length === 0) ? (
                          <div className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-md text-center text-xs text-[var(--muted)]">
                            No participants have joined this room yet.
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {activeStealthRoom.participants.map((p: any) => {
                              const pName = `Anonymous #${p.anon_number}`;
                              return (
                                <div key={p.id || p.anon_number} className="p-2 rounded-md border border-[var(--line)] flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-full bg-[var(--surface)] border border-[var(--line)] flex items-center justify-center text-[10px] text-[var(--ink)] shrink-0">
                                    #{p.anon_number}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[11px] font-medium truncate text-[var(--ink)] flex items-center gap-1">
                                      <span>{pName}</span>
                                      {p.is_creator && (
                                        <span className="px-1 text-[8px] bg-[#E5B54F]/20 text-[#E5B54F] font-bold rounded shrink-0">
                                          HOST
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-[9px] text-[var(--muted)]">
                                      {p.first_joined_at ? new Date(p.first_joined_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Joined'}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Chat Messages Stream */}
                      <div className="border border-[var(--line)] rounded-md p-3 max-h-60 overflow-y-auto space-y-2 text-xs">
                        {(!activeStealthRoom.messages || activeStealthRoom.messages.length === 0) ? (
                          <div className="text-center text-[var(--muted)] py-6">
                            No messages posted yet in this room.
                          </div>
                        ) : (
                          activeStealthRoom.messages.map((m: any) => (
                            <div
                              key={m.id}
                              className={`p-2 rounded-md ${
                                (m.removed_at || m.hidden_at) ? 'bg-red-500/10 opacity-70' : 'bg-[var(--surface)]'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
                                <span>
                                  № {m.anon_number} • {new Date(m.created_at).toLocaleTimeString()}
                                  {m.pending_approval && ' • Awaiting creator approval'}
                                </span>
                                <div className="flex items-center gap-2">
                                  {(m.removed_at || m.hidden_at) ? (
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
                                    onClick={() => handleInvestigate(m.id)}
                                    className="text-[var(--accent)] hover:underline"
                                  >
                                    Investigate
                                  </button>
                                </div>
                              </div>
                              <p className="mt-1 break-words text-sm text-[var(--ink)]">{m.body}</p>
                              {m.type === 'IMAGE' && m.image_url?.startsWith('data:image/') && (
                                <img src={m.image_url} alt="Image submitted in this room" loading="lazy" className="mt-2 max-h-40 max-w-full rounded-md object-contain" />
                              )}
                              {investigatedAuthor && investigatedAuthor.messageId === m.id && (
                                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--line)] bg-[var(--paper)] p-3" role="status">
                                  <div className="min-w-0 break-all"><strong>Author account</strong><p>{investigatedAuthor.account.email}</p></div>
                                  <button type="button" className="admin-button" onClick={() => setInvestigatedAuthor(null)}>Hide details</button>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <section className="admin-panel p-5 space-y-3 self-start">
                      <h2>Room controls</h2>
                      <p>Inspect a message to investigate its author, or suspend the entire room.</p>
                      <button type="button" className="admin-button" onClick={() => handleSuspendRoom(activeStealthRoom.room.id)}>Suspend room</button>
                      <button type="button" className="admin-button" onClick={() => {
                        roomRequestId.current += 1;
                        setActiveStealthRoom(null);
                        setInvestigatedAuthor(null);
                      }}>Back to room list</button>
                    </section>
                  </div>
                ) : (
                  /* Room Selector for Moderation */
                  <div className="p-6 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Choose a room</h3>
                      <span className="text-xs text-[var(--muted)]">{visibleRooms.length} rooms found</span>
                    </div>

                    {loading && rooms.length === 0 ? <p className="admin-empty">Loading rooms…</p> : visibleRooms.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[var(--muted)] bg-[var(--surface)] border border-[var(--line)] rounded-xl">
                        No active or created rooms in the system database yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {visibleRooms.map((room) => (
                          <div
                            key={room?.id}
                            className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl space-y-3 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-xs text-[var(--ink)] truncate max-w-[170px]" title={room?.title}>
                                  {room?.title || room?.public_code || 'Room'}
                                </span>
                                <span className="text-[10px] text-[var(--muted)] shrink-0">
                                  {room?.participant_count || 0}/{room?.participant_cap || 500} users
                                </span>
                              </div>
                              <p className="text-[10px] text-[var(--muted)]">
                                Code: /r/{room?.public_code} • {formatRoomExpiry(room)}
                              </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                onClick={() => handleEnterRoomDirectly(room?.public_code)}
                                className="py-1.5 px-2 bg-[#E5B54F] text-[#12110D] text-[11px] font-semibold uppercase tracking-wider rounded-md hover:bg-[#D4A33E] transition flex items-center justify-center gap-1"
                              >
                                <LogIn className="w-3 h-3" />
                                <span>Open</span>
                              </button>

                              <button
                                onClick={() => handleOpenStealthView(room?.id)}
                                className="py-1.5 px-2 bg-[var(--paper)] border border-[var(--line)] text-[var(--ink)] text-[11px] uppercase tracking-wider rounded-md hover:border-[var(--accent)] transition flex items-center justify-center gap-1"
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
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Room records</h3>
                      <p className="text-xs text-[var(--muted)]">
                        Full registry of live campus rooms, scheduled spaces, and historical records.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--muted)]">{visibleRooms.length} total</span>
                      <button
                        onClick={handlePurgeExpiredRooms}
                        disabled={!isSuperAdmin}
                        className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-red-500/50 text-[var(--muted)] hover:text-red-400 text-xs rounded-md transition flex items-center gap-1.5"
                        title="Purge all expired test/historical rooms"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Purge past-deadline rooms</span>
                      </button>
                    </div>
                  </div>

                  {visibleRooms.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[var(--muted)] bg-[var(--surface)] border border-[var(--line)] rounded-md">
                      No rooms found matching your search.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleRooms.map((room) => {
                        const isExpired = room?.computed_status === 'EXPIRED' || (room?.available_until && room?.available_until <= Date.now());
                        const isSuspended = room?.suspended_at !== null && room?.suspended_at !== undefined;
                        const isClosed = room?.closed_at !== null && room?.closed_at !== undefined;

                        return (
                          <div
                            key={room?.id}
                            className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-xs text-[var(--ink)]">{room?.title || room?.public_code || 'Room'}</span>
                                <span className="text-[10px] text-[var(--muted)]">/r/{room?.public_code}</span>
                                <span
                                  className={`px-1.5 py-0.2 text-[9px] uppercase rounded font-bold ${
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
                              <p className="text-[11px] text-[var(--muted)] mt-0.5">
                                {room?.participant_count || 0} participants • Cap: {room?.participant_cap || 500} • {formatRoomExpiry(room)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {['ACTIVE', 'EXPIRED', 'SCHEDULED'].includes(room.computed_status) && (
                                <button
                                  onClick={() => handleEnterRoomDirectly(room.public_code)}
                                  className="px-2.5 py-1 bg-[#E5B54F] text-[#12110D] text-xs font-semibold rounded-md hover:bg-[#D4A33E] transition flex items-center gap-1"
                                  title="Open room"
                                >
                                  <LogIn className="w-3 h-3" />
                                  <span>Open</span>
                                </button>
                              )}

                              <button
                                onClick={() => handleOpenStealthView(room.id)}
                                className="px-2.5 py-1 bg-[var(--paper)] border border-[var(--line)] text-xs rounded-md hover:border-[var(--accent)] transition flex items-center gap-1"
                                title="Open stealth moderation console"
                              >
                                <Eye className="w-3 h-3 text-[var(--accent)]" />
                                <span>Console</span>
                              </button>

                              <button
                                onClick={() => handleSuspendRoom(room.id)}
                                className="px-2.5 py-1 text-red-500 border border-red-500/30 text-xs rounded-md hover:bg-red-500/10 transition"
                              >
                                Suspend
                              </button>

                              <button
                                onClick={() => handlePurgeRoom(room.id)}
                                disabled={!isSuperAdmin || room.computed_status === 'DELETED' || Date.now() < Math.min(room.available_until, room.created_at + 24 * 60 * 60 * 1000)}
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
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Incident Reports</h3>
                    <select aria-label="Filter reports" className="admin-button" value={reportFilter} onChange={event => setReportFilter(event.target.value)}>
                      <option value="OPEN">Open reports</option>
                      <option value="PENDING">Pending</option>
                      <option value="INVESTIGATING">Investigating</option>
                      <option value="ESCALATED">Escalated</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="ALL">All reports</option>
                    </select>
                  </div>

                  {loading && reports.length === 0 ? <p className="admin-empty">Loading reports…</p> : visibleReports.length === 0 ? (
                    <div className="text-center py-12 text-xs text-[var(--muted)]">
                      No reports match this filter.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {visibleReports.map((rep) => (
                        <div
                          key={rep.id}
                          className="p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-md flex flex-wrap items-center justify-between gap-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-red-500 uppercase">
                                [{rep.category}]
                              </span>
                              <span className="text-xs text-[var(--muted)]">
                                Status: {rep.status}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--ink)] mt-1">{rep.note || 'No details provided.'}</p>
                            <p className="text-[10px] text-[var(--muted)] mt-1">
                              Room: {rep.room_id} • Reported at: {new Date(rep.created_at).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-xs text-[var(--muted)]">
                              Assigned to{' '}
                              <select className="admin-button" value={rep.assigned_moderator_id || ''}
                                disabled={assigningReport !== null || !moderators.length}
                                onChange={event => void assignReport(rep.id, event.target.value || null)}>
                                <option value="">Unassigned</option>
                                {rep.assigned_moderator_id && !moderators.some(item => item.id === rep.assigned_moderator_id) && (
                                  <option value={rep.assigned_moderator_id} disabled>Unavailable moderator</option>
                                )}
                                {moderators.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                              </select>
                            </label>
                            {rep.message_id && (
                              <button type="button" className="admin-button" onClick={() => viewReportEvidence(rep.id)}>
                                View evidence
                              </button>
                            )}
                            <button
                              onClick={() => handleUpdateReport(rep.id, 'RESOLVED')}
                              disabled={rep.status === 'RESOLVED'}
                              className="px-3 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs rounded-md hover:bg-emerald-500/20 transition"
                            >
                              Resolve
                            </button>
                            <button
                              onClick={() => handleUpdateReport(rep.id, 'INVESTIGATING')}
                              disabled={rep.status === 'RESOLVED' || rep.status === 'INVESTIGATING'}
                              className="px-3 py-1 bg-[var(--paper)] border border-[var(--line)] text-[var(--muted)] text-xs rounded-md hover:text-[var(--ink)] transition"
                            >
                              Investigate
                            </button>
                          </div>
                          {reportEvidence?.reportId === rep.id && (
                            <div className="basis-full border-t border-[var(--line)] pt-3 space-y-2">
                              <p className="text-xs whitespace-pre-wrap break-words">{reportEvidence.message?.body || (
                                reportEvidence.message ? 'Image evidence' : 'The reported message is no longer available.'
                              )}</p>
                              {reportEvidence.message?.image_url?.startsWith('data:image/') && (
                                <img src={reportEvidence.message.image_url} alt="Reported attachment" className="max-h-64 max-w-full rounded" />
                              )}
                              <button className="admin-button" onClick={() => setReportEvidence(null)}>Close evidence</button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 21: AI-Assisted Moderation Alerts */}
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--ink)]">Automated safety alerts</h3>
                      <p className="text-xs text-[var(--muted)]">
                        Platform-wide policy detection, risk classification (LOW / MEDIUM / HIGH / CRITICAL) & prioritization
                      </p>
                    </div>
                    <span className="text-xs text-[var(--muted)]">{aiAlerts.length} alerts</span>
                  </div>

                  {aiAlerts.length === 0 ? (
                    <div className="text-center py-6 text-xs text-[var(--muted)]">
                      No automated policy alerts triggered.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {aiAlerts.map((alert) => (
                        <div
                          key={alert.id}
                          className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-md flex flex-wrap items-center justify-between gap-4"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] uppercase font-bold ${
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
                              <span className="text-[10px] text-[var(--muted)]">
                                Match score: {(alert.score * 100).toFixed(0)}%
                              </span>
                            </div>
                            <p className="text-xs text-[var(--muted)] mt-1 truncate max-w-md">
                              "{alert.snippet}"
                            </p>
                            <p className="text-[10px] text-[var(--muted)] mt-0.5">
                              № {alert.anon_number} • Room: {alert.room_id} • {new Date(alert.created_at).toLocaleTimeString()}
                            </p>
                          </div>

                          <button
                            onClick={() => handleReviewAIAlert(alert.id)}
                            disabled={alert.reviewed}
                            className={`px-3 py-1 text-[11px] rounded-md transition ${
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
                <div className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Recorded actions</h3>
                    <span className="text-xs text-[var(--muted)]">{auditLogs.length} events</span>
                  </div>

                  {!loading && auditLogs.length === 0 && <p className="admin-empty">No audit entries loaded.</p>}
                  <div className="space-y-2">
                    {auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-md text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--accent)]">{log.action}</span>
                          <span className="text-[var(--muted)]">
                            {new Date(log.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-[var(--muted)] text-[11px]">
                          Admin: {log.admin_name || log.admin_id} • Target: {log.target_type} ({log.target_id || 'N/A'})
                        </p>
                        {log.context && (
                          <pre className="p-1.5 bg-[var(--paper)] border border-[var(--line)] rounded-md text-[10px] overflow-x-auto text-[var(--ink)]">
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
                <div className="p-5 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[var(--ink)]">
                        Registered User Accounts
                      </h3>
                      <p className="text-xs text-[var(--muted)]">
                        Account records returned by the admin API.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] rounded-md text-xs text-[var(--ink)]">
                        {filteredUsers.length} of {users.length} users
                      </span>
                      <button
                        onClick={loadData}
                        className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] rounded-md text-xs text-[var(--ink)] transition"
                      >
                        Refresh Data
                      </button>
                    </div>
                  </div>

                  {/* Summary Metric Badges */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                      <span className="text-[10px] text-[var(--muted)] block">Total Accounts</span>
                      <span className="font-semibold text-sm text-[var(--ink)]">{users.length}</span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                      <span className="text-[10px] text-[var(--muted)] block">Active Accounts</span>
                      <span className="font-semibold text-sm text-emerald-600">
                        {users.filter((u) => u.status === 'ACTIVE').length}
                      </span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-md">
                      <span className="text-[10px] text-[var(--muted)] block">Email Verified</span>
                      <span className="font-semibold text-sm text-[var(--accent)]">
                        {users.filter((u) => u.email_verified_at).length}
                      </span>
                    </div>
                    <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-md">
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
                        aria-label="Search accounts"
                        placeholder="Search name, email or ID"
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-md focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[var(--muted)] shrink-0">Role:</span>
                      <select
                        aria-label="Filter by role"
                        value={userRoleFilter}
                        onChange={(e) => setUserRoleFilter(e.target.value)}
                        className="w-full px-2.5 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-md focus:outline-none focus:border-[var(--accent)]"
                      >
                        <option value="ALL">All Roles</option>
                        <option value="USER">User</option>
                        <option value="MODERATOR">Moderator</option>
                        <option value="SUPER_ADMIN">Super Admin</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[var(--muted)] shrink-0">Status:</span>
                      <select
                        aria-label="Filter by account status"
                        value={userStatusFilter}
                        onChange={(e) => setUserStatusFilter(e.target.value)}
                        className="w-full px-2.5 py-2 bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] rounded-md focus:outline-none focus:border-[var(--accent)]"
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
                <div className="bg-[var(--paper)] border border-[var(--line)] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--line)] bg-[var(--surface)] text-[10px] uppercase tracking-wider text-[var(--muted)]">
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
                            <td colSpan={6} className="py-12 text-center text-xs text-[var(--muted)]">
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
                                      <span className="text-[10px] text-[var(--accent)]">
                                        @{u.username}
                                      </span>
                                    ) : (
                                      <span className="text-[var(--muted)] italic text-[10px]">
                                        Handle not provided
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-[var(--muted)] truncate max-w-[200px]" title={u.id}>
                                    ID: {u.id}
                                  </p>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="space-y-1">
                                  <div className="text-[11px] text-[var(--ink)] truncate max-w-[190px]">
                                    {u.email}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {u.email_verified_at ? (
                                      <span className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-600 text-[9px] rounded">
                                        ✓ Verified
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-600 text-[9px] rounded">
                                        ⚠ Unverified
                                      </span>
                                    )}
                                    {u.age_confirmed_at ? (
                                      <span className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-600 text-[9px] rounded">
                                        18+ Confirmed
                                      </span>
                                    ) : (
                                      <span className="px-1.5 py-0.5 bg-red-500/10 text-red-500 italic text-[9px] rounded">
                                        Age not confirmed
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-3 px-3">
                                <div className="space-y-1">
                                  <span
                                    className={`inline-block px-1.5 py-0.5 text-[9px] uppercase font-bold rounded ${
                                      u.role === 'SUPER_ADMIN'
                                        ? 'bg-[#E5B54F]/20 text-[#E5B54F] border border-[#E5B54F]/40'
                                        : u.role === 'MODERATOR'
                                        ? 'bg-blue-500/15 text-blue-500 border border-blue-500/30'
                                        : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)]'
                                    }`}
                                  >
                                    {u.role || 'USER'}
                                  </span>
                                  <p className="text-[10px] text-[var(--muted)]">
                                    Tier: {u.trust_tier} • Plan: {u.plan}
                                  </p>
                                </div>
                              </td>

                              <td className="py-3 px-3 text-[11px]">
                                <p className="text-[var(--ink)]">
                                  {u.rooms_count || 0} rooms created
                                </p>
                                <p className="text-[var(--muted)] text-[10px]">
                                  {u.messages_count || 0} msgs • {u.password_room_trial_used || 0}/3 trials
                                </p>
                              </td>

                              <td className="py-3 px-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-[10px] uppercase font-semibold ${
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
                                    className="px-2.5 py-1 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--accent)] text-[10px] uppercase rounded-md transition"
                                  >
                                    Inspect
                                  </button>

                                  {u.status === 'ACTIVE' ? (
                                    <button
                                      disabled={statusUpdatingId === u.id || u.role === 'SUPER_ADMIN'}
                                      onClick={() => handleUpdateUserStatus(u.id, 'SUSPENDED')}
                                      className="px-2 py-1 text-amber-500 hover:bg-amber-500/10 border border-amber-500/30 text-[10px] uppercase rounded-md transition disabled:opacity-30"
                                      title="Suspend Account"
                                    >
                                      Suspend
                                    </button>
                                  ) : (
                                    <button
                                      disabled={statusUpdatingId === u.id}
                                      onClick={() => handleUpdateUserStatus(u.id, 'ACTIVE')}
                                      className="px-2 py-1 text-emerald-500 hover:bg-emerald-500/10 border border-emerald-500/30 text-[10px] uppercase rounded-md transition disabled:opacity-30"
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
              <div className="p-8 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-4">
                <h3 className="font-serif text-2xl text-[var(--ink)]">Platform Security Settings</h3>
                <p className="text-xs text-[var(--muted)] max-w-xl leading-relaxed">
                  Room defaults are configured by the application.
                </p>
                <div className="p-4 bg-[var(--surface)] border border-[var(--line)] rounded-xl text-xs space-y-2 text-[var(--muted)]">
                  <p>• Participant Limit Ceiling: 1,100 per room</p>
                  <p>• Default Participant Cap: 500</p>
                  <p>• Room Expiry Default: Scheduled / Active timer</p>
                </div>
              </div>
            )}
        </div>
      </main>

      {pendingAction && (
        <dialog className="admin-confirm" ref={actionDialog} aria-labelledby="admin-action-title" onCancel={event => {
          event.preventDefault();
          if (!busy) { actionDialog.current?.close(); setPendingAction(null); }
        }}>
          <form onSubmit={submitAction}>
            <h2 id="admin-action-title">{pendingAction.title}</h2>
            <p>{pendingAction.description}</p>
            {pendingAction.reason && <label>Reason<textarea rows={3} required value={actionReason} onChange={event => setActionReason(event.target.value)} /></label>}
            {actionError && <p className="admin-notice" role="alert">{actionError}</p>}
            <div>
              <button type="button" className="admin-button" disabled={busy} onClick={() => { actionDialog.current?.close(); setPendingAction(null); }}>Cancel</button>
              <button type="submit" className="admin-button admin-danger" disabled={busy || (pendingAction.reason && !actionReason.trim())}>{busy ? 'Working…' : pendingAction.label}</button>
            </div>
          </form>
        </dialog>
      )}

      {/* Inspect User Full Record Modal */}
      {inspectingUser && (
        <dialog ref={userDialog} className="admin-confirm admin-user-dialog" aria-labelledby="admin-user-title" onCancel={event => { event.preventDefault(); setInspectingUser(null); }}>
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#E5B54F]" />
                <h2 id="admin-user-title">User account record</h2>
              </div>
              <button
                onClick={() => setInspectingUser(null)}
                aria-label="Close account record"
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
              <div className="p-3 bg-[var(--paper)] border border-[var(--line)] rounded-xl space-y-2">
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
                className="px-4 py-2 bg-[var(--paper)] border border-[var(--line)] text-xs uppercase rounded-md hover:border-[var(--accent)] transition"
              >
                Close Record
              </button>
            </div>
          </div>
        </dialog>
      )}
    </dialog>
  );
};
