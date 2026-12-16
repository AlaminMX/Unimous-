import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/server/app';
import { createAdminToken } from '../src/server/auth-middleware';
import { db } from '../src/server/db';

const reviewers = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Reviewer A' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Reviewer B' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'Reviewer C' },
];
process.env.UNIMOUS_MODERATORS = JSON.stringify(reviewers);

const code = 'DrillPublicCode123456789';
const guestKey = 'anon_00000000000000000000000000000001';
const now = Date.now();
const room = { id: 'drill-room', creator_id: 'creator', scheduled_at: now - 1000,
  active_until: now + 60000, available_until: now + 120000 };
const message = { id: 'message-1', room_id: room.id, body: 'Drill evidence', hidden_at: null };
const participant = { id: 'guest-participant', user_id: guestKey };
const audits: { admin_id: string; action: string }[] = [];
let report: any;
let failAudit = false;
let evidenceReads = 0;

Object.assign(db, {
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
  const guest = { 'x-participant-id': guestKey };
  const auth = (index: number) => ({ authorization: `Bearer ${tokens[index]}` });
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
}
