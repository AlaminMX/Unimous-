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
} from 'lucide-react';
import { unimousApi } from '../lib/api';
import { Room, Report, AuditLog } from '../types/unimous';

interface AdminViewProps {
  onClose: () => void;
  adminRole: string | null;
}

export const AdminView: React.FC<AdminViewProps> = ({ onClose, adminRole }) => {
  const [tab, setTab] = useState<'rooms' | 'reports' | 'audit'>('rooms');
  const [searchQuery, setSearchQuery] = useState('');
  const [rooms, setRooms] = useState<any[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(false);

  // Stealth Moderator View state
  const [activeStealthRoom, setActiveStealthRoom] = useState<{ room: Room; messages: any[] } | null>(
    null
  );
  const [investigatedAuthor, setInvestigatedAuthor] = useState<{
    msgId: string;
    account: any;
    participant: any;
  } | null>(null);
  const [investigateReason, setInvestigateReason] = useState('');
  const [showInvestigatePrompt, setShowInvestigatePrompt] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, [tab]);

  const loadData = async () => {
    setLoading(true);
    try {
      if (tab === 'rooms') {
        const res = await unimousApi.adminSearchRooms(searchQuery);
        setRooms(res.rooms);
      } else if (tab === 'reports') {
        const res = await unimousApi.adminGetReports();
        setReports(res.reports);
      } else if (tab === 'audit') {
        const res = await unimousApi.adminGetAuditLogs();
        setAuditLogs(res.logs);
      }
    } catch (err: any) {
      alert(err.message || 'Admin action failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  const handleOpenStealthView = async (roomId: string) => {
    try {
      const res = await unimousApi.adminModeratorView(roomId);
      setActiveStealthRoom(res);
    } catch (err: any) {
      alert(err.message || 'Could not enter stealth moderator view');
    }
  };

  const handleRemoveMessage = async (msgId: string) => {
    const reason = prompt('Specify moderation reason:');
    if (!reason) return;
    try {
      await unimousApi.adminRemoveMessage(msgId, reason);
      if (activeStealthRoom) {
        handleOpenStealthView(activeStealthRoom.room.id);
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleRestoreMessage = async (msgId: string) => {
    try {
      await unimousApi.adminRestoreMessage(msgId);
      if (activeStealthRoom) {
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

  const handleUnsuspendRoom = async (roomId: string) => {
    try {
      await unimousApi.adminUnsuspendRoom(roomId);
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

  const handleUpdateReport = async (reportId: string, status: string) => {
    try {
      await unimousApi.adminUpdateReportStatus(reportId, status);
      loadData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-[2px]">
      <div className="relative w-full max-w-6xl h-[92vh] bg-[var(--paper)] border border-[var(--line)] rounded-[2px] flex flex-col overflow-hidden text-[var(--ink)]">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-[var(--line)] bg-[var(--surface)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[var(--line)] rounded-[2px] text-[var(--ink)]">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-serif text-2xl text-[var(--ink)]">Moderator Console</h2>
                <span className="font-mono text-[11px] px-2 py-0.5 border border-[var(--line)] rounded-[2px] text-[var(--ink)] uppercase">
                  {adminRole}
                </span>
                <span className="font-mono text-[10px] text-[var(--muted)] flex items-center gap-1">
                  <Check className="w-3 h-3 text-[var(--ink)]" /> MFA ENROLLED
                </span>
              </div>
              <p className="font-mono text-[11px] text-[var(--muted)]">
                Stealth observation, append-only auditing, safety triage & audited author lookup.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="px-3 py-1.5 border border-[var(--line)] text-[var(--ink)] font-mono text-xs uppercase tracking-wider rounded-[2px] hover:bg-[var(--surface)] transition min-h-[44px]"
          >
            Exit Console
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 border-b border-[var(--line)] flex gap-6 font-mono text-xs uppercase tracking-wider">
          <button
            onClick={() => {
              setTab('rooms');
              setActiveStealthRoom(null);
            }}
            className={`py-3 border-b-2 transition ${
              tab === 'rooms' ? 'border-[var(--ink)] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Rooms & Stealth Observation
          </button>
          <button
            onClick={() => {
              setTab('reports');
              setActiveStealthRoom(null);
            }}
            className={`py-3 border-b-2 transition ${
              tab === 'reports' ? 'border-[var(--ink)] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Incident Reports
          </button>
          <button
            onClick={() => {
              setTab('audit');
              setActiveStealthRoom(null);
            }}
            className={`py-3 border-b-2 transition ${
              tab === 'audit' ? 'border-[var(--ink)] text-[var(--ink)] font-bold' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Append-Only Audit Log
          </button>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 overflow-y-auto p-6 font-sans">
          {/* TAB 1: ROOMS & STEALTH VIEW */}
          {tab === 'rooms' && (
            <div className="space-y-4">
              {activeStealthRoom ? (
                /* Stealth View Mode */
                <div className="space-y-4">
                  <div className="p-4 border border-[var(--accent)] rounded-[2px] bg-[var(--surface)] flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Radio className="w-3.5 h-3.5 text-[var(--accent)] animate-pulse" />
                        <span className="font-mono text-xs font-bold text-[var(--accent)] uppercase tracking-wider">
                          Stealth Observation Active
                        </span>
                      </div>
                      <h3 className="font-serif text-2xl text-[var(--ink)] mt-1">
                        {activeStealthRoom.room.title}
                      </h3>
                      <p className="font-mono text-xs text-[var(--muted)]">
                        Code: <code className="text-[var(--ink)]">{activeStealthRoom.room.public_code}</code> •
                        Participants: {activeStealthRoom.room.participant_count} (Your presence is invisible and does not alter count)
                      </p>
                    </div>

                    <button
                      onClick={() => setActiveStealthRoom(null)}
                      className="px-3 py-1.5 border border-[var(--line)] font-mono text-xs uppercase rounded-[2px] hover:bg-[var(--paper)] transition"
                    >
                      Close Stealth View
                    </button>
                  </div>

                  {/* Messages Feed in Stealth View */}
                  <div className="p-4 border border-[var(--line)] rounded-[2px] space-y-3 bg-[var(--paper)]">
                    <h4 className="font-mono text-xs uppercase tracking-wider text-[var(--muted)]">
                      Live Room Feed ({activeStealthRoom.messages.length})
                    </h4>

                    {activeStealthRoom.messages.length === 0 ? (
                      <p className="font-mono text-xs text-[var(--muted)] py-4 text-center">No messages in room ledger.</p>
                    ) : (
                      activeStealthRoom.messages.map((m: any) => {
                        const isRemoved = m.removed_at !== null;
                        const isHidden = m.hidden_at !== null;

                        return (
                          <div
                            key={m.id}
                            className={`p-3 border rounded-[2px] text-xs ${
                              isRemoved
                                ? 'border-[var(--line)] bg-[var(--surface)] opacity-60'
                                : isHidden
                                ? 'border-[var(--line)] bg-[var(--surface)]'
                                : 'border-[var(--line)] bg-[var(--paper)]'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1.5 font-mono text-[11px]">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[var(--ink)]">
                                  № {m.anon_number}
                                </span>
                                <span className="text-[10px] text-[var(--muted)]">ID: {m.id}</span>
                                {isHidden && (
                                  <span className="px-1.5 py-0.2 border border-[var(--line)] text-[var(--accent)] text-[10px]">
                                    AUTO-HIDDEN ({m.report_count} REPORTS)
                                  </span>
                                )}
                                {isRemoved && (
                                  <span className="px-1.5 py-0.2 border border-[var(--line)] text-[var(--muted)] text-[10px]">
                                    REMOVED BY MOD
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2">
                                {!isRemoved ? (
                                  <button
                                    onClick={() => handleRemoveMessage(m.id)}
                                    className="p-1 text-[var(--muted)] hover:text-[var(--accent)] transition"
                                    title="Remove message"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => handleRestoreMessage(m.id)}
                                    className="p-1 text-[var(--muted)] hover:text-[var(--ink)] transition"
                                    title="Restore message"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                {/* Audited Investigate Author Button (Section 12) */}
                                <button
                                  onClick={() => setShowInvestigatePrompt(m.id)}
                                  className="px-2 py-0.5 border border-[var(--line)] rounded-[2px] text-[10px] uppercase font-mono flex items-center gap-1 hover:bg-[var(--surface)]"
                                  title="Audited author lookup"
                                >
                                  <Eye className="w-3 h-3" />
                                  Investigate
                                </button>
                              </div>
                            </div>

                            <p className="text-[var(--ink)] font-sans text-xs whitespace-pre-wrap">{m.body}</p>

                            {/* Author investigation result box if checked */}
                            {investigatedAuthor?.msgId === m.id && investigatedAuthor && (
                              <div className="mt-2.5 p-2.5 border border-[var(--line)] bg-[var(--surface)] font-mono text-[11px] text-[var(--ink)]">
                                <span className="text-[var(--accent)] font-semibold">AUDITED AUTHOR MATCH:</span>{' '}
                                User ID: <code className="font-mono">{investigatedAuthor.account.id}</code> • Email:{' '}
                                <strong>{investigatedAuthor.account.email}</strong> • Tier:{' '}
                                {investigatedAuthor.account.trust_tier}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                /* Rooms Table */
                <>
                  <form onSubmit={handleSearch} className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-2.5 w-4 h-4 text-[var(--muted)]" />
                      <input
                        type="text"
                        placeholder="Search rooms by title, public code, or creator..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-[var(--paper)] border border-[var(--line)] rounded-[2px] pl-9 pr-3 py-2 font-mono text-xs text-[var(--ink)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--ink)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[var(--ink)] text-[var(--paper)] font-mono text-xs uppercase tracking-wider rounded-[2px]"
                    >
                      Filter
                    </button>
                  </form>

                  <div className="border border-[var(--line)] rounded-[2px] overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--surface)] text-[var(--muted)] font-mono text-[11px] uppercase tracking-wider border-b border-[var(--line)]">
                        <tr>
                          <th className="p-3 font-normal">Title & Code</th>
                          <th className="p-3 font-normal">Status</th>
                          <th className="p-3 font-normal">Participants</th>
                          <th className="p-3 font-normal">Passkey</th>
                          <th className="p-3 font-normal text-right">Moderation Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)] font-sans">
                        {rooms.map((r) => (
                          <tr key={r.id} className="hover:bg-[var(--surface)]">
                            <td className="p-3">
                              <div className="font-medium text-[var(--ink)]">{r.title}</div>
                              <div className="font-mono text-[11px] text-[var(--muted)]">
                                {r.public_code}
                              </div>
                            </td>
                            <td className="p-3">
                              <span
                                className={`font-mono text-[10px] px-1.5 py-0.5 border ${
                                  r.computed_status === 'ACTIVE'
                                    ? 'border-[var(--accent)] text-[var(--accent)]'
                                    : 'border-[var(--line)] text-[var(--muted)]'
                                }`}
                              >
                                {r.computed_status}
                              </span>
                            </td>
                            <td className="p-3 font-mono text-[11px] text-[var(--muted)]">
                              {r.participant_count} / {r.participant_cap}
                            </td>
                            <td className="p-3 font-mono text-[11px]">
                              {r.password_version > 0 ? 'Yes' : 'No'}
                            </td>
                            <td className="p-3 text-right space-x-1.5 font-mono text-[11px]">
                              <button
                                onClick={() => handleOpenStealthView(r.id)}
                                className="px-2 py-1 border border-[var(--line)] rounded-[2px] text-[var(--ink)] hover:bg-[var(--surface)]"
                              >
                                Stealth View
                              </button>
                              {!r.suspended_at ? (
                                <button
                                  onClick={() => handleSuspendRoom(r.id)}
                                  className="px-2 py-1 border border-[var(--line)] rounded-[2px] text-[var(--accent)] hover:bg-[var(--surface)]"
                                >
                                  Suspend
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleUnsuspendRoom(r.id)}
                                  className="px-2 py-1 border border-[var(--line)] rounded-[2px] text-[var(--ink)] hover:bg-[var(--surface)]"
                                >
                                  Unsuspend
                                </button>
                              )}
                              {adminRole === 'SUPER_ADMIN' && (
                                <button
                                  onClick={() => handlePurgeRoom(r.id)}
                                  className="px-2 py-1 border border-[var(--line)] rounded-[2px] text-[var(--muted)] hover:text-[var(--accent)]"
                                  title="Permanent purge"
                                >
                                  Purge
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: REPORTS QUEUE */}
          {tab === 'reports' && (
            <div className="space-y-3">
              <h3 className="font-serif text-2xl text-[var(--ink)] mb-2">Campus Incident Queue</h3>
              {reports.length === 0 ? (
                <div className="p-8 text-center font-mono text-xs text-[var(--muted)] border border-[var(--line)] rounded-[2px]">
                  No active reports in queue.
                </div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-4 bg-[var(--paper)] border border-[var(--line)] rounded-[2px] flex items-start justify-between gap-4 text-xs font-sans"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1 font-mono text-[11px]">
                        <span className="px-1.5 py-0.5 border border-[var(--line)] text-[var(--accent)] font-semibold uppercase text-[10px]">
                          {rep.category}
                        </span>
                        <span className="text-[var(--muted)]">Report: {rep.id}</span>
                        <span className="text-[var(--muted)]">•</span>
                        <span className="text-[var(--muted)]">
                          {new Date(rep.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[var(--ink)] font-normal">Note: {rep.note || '(No note provided)'}</p>
                      <div className="font-mono text-[10px] text-[var(--muted)] mt-1">
                        Target:{' '}
                        {rep.message_id ? `Message (${rep.message_id})` : `Room (${rep.room_id})`}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                      <button
                        onClick={() => handleUpdateReport(rep.id, 'RESOLVED')}
                        className="px-2.5 py-1 border border-[var(--line)] rounded-[2px] hover:bg-[var(--surface)] text-[var(--ink)] font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        onClick={() => handleUpdateReport(rep.id, 'ESCALATED')}
                        className="px-2.5 py-1 bg-[var(--accent)] text-[var(--accent-ink)] rounded-[2px] font-semibold"
                      >
                        Escalate
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: APPEND-ONLY AUDIT LOG */}
          {tab === 'audit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-serif text-2xl text-[var(--ink)]">
                  Append-Only Moderator Action Log
                </h3>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  Immutable record under compliance standards
                </span>
              </div>

              <div className="border border-[var(--line)] rounded-[2px] overflow-hidden font-mono text-xs">
                <div className="divide-y divide-[var(--line)]">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="p-3 bg-[var(--paper)] hover:bg-[var(--surface)] flex items-start gap-3">
                      <span className="text-[var(--muted)] shrink-0">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </span>
                      <span className="px-1.5 py-0.5 border border-[var(--line)] text-[var(--ink)] text-[10px] font-semibold shrink-0">
                        {log.action}
                      </span>
                      <div className="flex-1 text-[var(--ink)]">
                        <span className="text-[var(--muted)]">Target:</span> {log.target_type} ({log.target_id})
                        <div className="text-[11px] text-[var(--muted)] mt-0.5">
                          Context: {JSON.stringify(log.context)}
                        </div>
                      </div>
                      <span className="text-[var(--muted)] text-[10px] shrink-0">Admin: {log.admin_id}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Investigate Author Confirmation Dialog */}
        {showInvestigatePrompt && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]">
            <div className="w-full max-w-sm bg-[var(--paper)] border border-[var(--line)] rounded-[2px] p-5 text-[var(--ink)]">
              <h4 className="font-serif text-xl text-[var(--ink)] flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-[var(--accent)]" />
                Audited Author Investigation
              </h4>
              <p className="font-mono text-xs text-[var(--muted)] mb-3 leading-relaxed">
                Section 12: Revealing account identity is restricted and recorded in the immutable audit log. Enter formal justification:
              </p>
              <textarea
                rows={2}
                placeholder="e.g. Investigation of credible safety threat ticket #419"
                value={investigateReason}
                onChange={(e) => setInvestigateReason(e.target.value)}
                className="w-full font-mono text-xs bg-[var(--paper)] border border-[var(--line)] rounded-[2px] p-2 text-[var(--ink)] mb-3 focus:outline-none focus:border-[var(--ink)]"
              />
              <div className="flex justify-end gap-2 font-mono text-xs">
                <button
                  onClick={() => setShowInvestigatePrompt(null)}
                  className="px-3 py-1.5 border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] rounded-[2px]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleConfirmInvestigate(showInvestigatePrompt)}
                  className="px-3 py-1.5 bg-[var(--accent)] text-[var(--accent-ink)] font-semibold rounded-[2px]"
                >
                  Proceed & Log
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
