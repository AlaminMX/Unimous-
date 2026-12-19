import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/server/app';
import { createAdminToken } from '../src/server/auth-middleware';
import { db, DbUnavailableError } from '../src/server/db';
import { realtimeHub } from '../src/server/realtime';

const reviewers = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Reviewer A' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Reviewer B' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'Reviewer C' },
];
process.env.ADMIN_PASSWORD = 'only-admin-password-fixture';
process.env.MODERATOR_PASSWORD = 'obsolete-moderator-password-fixture';
process.env.ADMIN_JWT_SECRET = 'moderation-drill-local-signed-fixture';
process.env.UNIMOUS_MODERATORS = JSON.stringify(reviewers);

const code = 'DrillPublicCode123456789';
const guestKey = 'anon_00000000000000000000000000000001';
const now = Date.now();
const room = { id: 'drill-room', creator_id: 'creator', scheduled_at: now - 1000,
  active_until: now + 60000, available_until: now + 120000, password_hash: 'private-room-hash' };
const message = { id: 'message-1', room_id: room.id, body: 'Drill evidence', hidden_at: null };
const participant = { id: 'guest-participant', user_id: guestKey, anon_number: 19 };
const audits: { admin_id: string; action: string }[] = [];
let report: any;
let failAudit = false;
let evidenceReads = 0;

Object.assign(db, {
  getRoom: async (id: string) => id === room.id ? room : null,
  getRoomParticipants: async () => [participant],
  getModeratorMessages: async () => [message, { ...message, id: 'unapproved', pending_approval: true }],
  listAccountProfiles: async () => [{ id: reviewers[0].id, status: 'ACTIVE', email_verified_at: now }],
  removeMessage: async (id: string) => {
    if (id === 'db-down') throw new DbUnavailableError('Simulated message store outage.');
    if (id !== message.id) throw new Error('Message not found');
    return message;
  },
  purgeExpiredRooms: async () => ({ count: 1, failed: 1 }),
  getRoomByPublicCode: async (value: string) => value === code ? room : null,
  getParticipant: async (_room: string, key: string) => key === guestKey ? participant : null,
  getMessageById: async (id: string) => {
    evidenceReads += 1;
    return id === message.id ? message : null;
  },
  createReport: async (input: { reporterId: string; messageId: string }) => {
    if (report) throw new Error('DUPLICATE_REPORT');
    report = { id: 'report-1', room_id: room.id, message_id: input.messageId,
      reporter_id: input.reporterId, status: 'PENDING' };
    return report;
  },
  getReports: async () => [report],
  getReport: async (id: string) => id === report?.id ? report : null,
  getProfileAsync: async (id: string) =>
    reviewers.some(reviewer => reviewer.id === id) ? { id, status: 'ACTIVE' } : null,
  assignReport: async (_id: string, reviewer: string, actor: string) => {
    audits.push({ admin_id: actor, action: 'ASSIGN_REPORT' });
    report = { ...report, assigned_moderator_id: reviewer };
    return report;
  },
  logAuditStrict: async (entry: typeof audits[number]) => {
    if (failAudit) throw new Error('Simulated audit failure');
    audits.push(entry);
  },
  updateReportStatus: async (_id: string, status: string) => {
    report = { ...report, status };
    return report;
  },
  logAudit: async () => {},
});

const server = createApp().listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert(address && typeof address === 'object');
const { port } = address;

try {
  const tokens = reviewers.map(reviewer => createAdminToken('MODERATOR', reviewer.id));
  async function request(path: string, method: string, expected: number, body?: object, headers?: Record<string, string>) {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, expected, await response.clone().text());
    return response.json();
  }
  await request('/admin/auth/verify-password', 'POST', 401, { password: process.env.MODERATOR_PASSWORD });
  const admin = await request('/admin/auth/verify-password', 'POST', 200, { password: process.env.ADMIN_PASSWORD });
  assert.equal(admin.adminRole, 'SUPER_ADMIN');
  const adminHeaders = { authorization: `Bearer ${admin.token}` };
  const legacyToken = createAdminToken('MODERATOR', 'usr_mod_admin_002');
  process.env.VERCEL = '1';
  try {
    await request('/admin/users', 'GET', 401, undefined, { authorization: `Bearer ${legacyToken}` });
  } finally {
    delete process.env.VERCEL;
  }
  const directory = await request('/admin/users', 'GET', 200, undefined, adminHeaders);
  assert.equal(directory.total, 1);
  assert.equal(directory.users[0].role, 'MODERATOR');
  const roomView = await request(`/admin/rooms/${room.id}/moderator-view`, 'GET', 200, undefined, adminHeaders);
  assert.equal(roomView.room.password_hash, undefined);
  assert.equal(roomView.participants[0].user_id, undefined);
  assert.equal(roomView.participants[0].anon_number, participant.anon_number);
  assert(roomView.messages.some((entry: { pending_approval?: boolean }) => entry.pending_approval));
  await request('/admin/messages/not-found/remove', 'POST', 404, {}, adminHeaders);
  await request('/admin/messages/db-down/remove', 'POST', 503, {}, adminHeaders);
  const purge = await request('/admin/rooms/purge-expired', 'POST', 200, {}, adminHeaders);
  assert.equal(purge.success, false);
  assert.equal(purge.failed, 1);

  const guest = { 'x-participant-id': guestKey };
  const auth = (index: number) => ({ authorization: `Bearer ${tokens[index]}` });
  await request('/admin/rooms/purge-expired', 'POST', 403, {}, auth(0));
  await request(`/admin/users/${reviewers[1].id}/status`, 'POST', 403, { status: 'SUSPENDED' }, auth(0));
  await request(`/admin/users/${reviewers[1].id}/suspend`, 'POST', 403, {}, auth(0));
  const filing = { category: 'harassment', message_id: message.id };
  await request(`/rooms/${code}/report`, 'POST', 403, filing);
  const receipt = await request(`/rooms/${code}/report`, 'POST', 200, filing, guest);
  assert.match(report.reporter_id, /^guest_report_[a-f0-9]{64}$/);
  await request(`/rooms/${code}/report`, 'POST', 400, filing, guest);
  const path = `/admin/reports/${receipt.report_id}`;
  const queued = await request('/admin/reports', 'GET', 200, undefined, auth(0));
  assert.equal(queued.reports[0].id, receipt.report_id);
  await request(path + '/evidence', 'POST', 401, { reason: 'Guest attempt' }, guest);
  await request(path + '/evidence', 'POST', 400, {}, auth(0));
  const assignment = await request(path + '/assignment', 'PATCH', 200, { moderator_id: reviewers[1].id }, auth(0));
  assert.equal(assignment.report.assigned_moderator_id, reviewers[1].id);

  const before = evidenceReads;
  failAudit = true;
  await request(path + '/evidence', 'POST', 500, { reason: 'Fail-closed check' }, auth(1));
  assert.equal(evidenceReads, before);
  failAudit = false;

  // Sustain three separate moderator sessions together for ten seconds.
  const started = Date.now();
  let requests = 0;
  while (Date.now() - started < 10000) {
    await Promise.all(tokens.map(async (_, reviewer) => {
      const result = await request(path + '/evidence', 'POST', 200, { reason: 'Staging drill' }, auth(reviewer));
      assert.equal(result.message.body, message.body);
      requests += 1;
    }));
    await delay(200);
  }
  const resolved = await request(path + '/status', 'POST', 200, { status: 'RESOLVED' }, auth(1));
  assert.equal(resolved.report.status, 'RESOLVED');
  const reads = audits.filter(entry => entry.action === 'VIEW_REPORT_EVIDENCE');
  assert.equal(reads.length, requests);
  assert.deepEqual(new Set(reads.map(entry => entry.admin_id)), new Set(reviewers.map(reviewer => reviewer.id)));
  console.log(`Moderation drill passed: guest filing, assignment, resolution, fail-closed evidence and ${requests} audited reads across three reviewers.`);
} finally {
  server.close();
  server.closeAllConnections();
  realtimeHub.destroy();
}
