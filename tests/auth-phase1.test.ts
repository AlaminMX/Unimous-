/**
 * Unimous v1 Verification & Persistence Test Suite
 *
 * Covers Phase 2, Phase 3, and Phase 4 requirements:
 * Phase 2:
 * 1. New email signup returns a token and logs in straight away.
 * 2. Signup with the SAME email again returns 409 and does NOT change password.
 * 3. Login with a wrong password returns 401.
 * 4. Logged-out request to POST /api/rooms returns 401.
 * 5. GET /api/auth/me with valid token returns user with trust_tier: "T1".
 *
 * Phase 3:
 * 6. Create a room, hit GET /api/rooms/my 5 times in a row; room is present every time.
 * 7. Join with two different accounts; they get different anon numbers, and same account joining twice keeps same number.
 * 8. Send a message; fetch messages list 5 times; present every time.
 * 9. Cap = 2 room: third account is rejected with capacity reached error.
 *
 * Phase 4:
 * 10. GET /api/rooms/:code/messages/since returns messages, status, participant_count, and server_time.
 */

import http from 'http';
import { createApp } from '../src/server/app';

let BASE_URL = process.env.TEST_URL || 'http://localhost:3000';
let ephemeralServer: http.Server | null = null;

interface TestResult {
  name: string;
  passed: boolean;
  details?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`\x1b[32m✔ PASS\x1b[0m: ${name}`);
  } catch (err: any) {
    results.push({ name, passed: false, details: err.message });
    console.error(`\x1b[31m✖ FAIL\x1b[0m: ${name}`);
    console.error(`  Error: ${err.message}`);
  }
}

async function api(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  if (!process.env.TEST_URL) {
    try {
      const ping = await fetch('http://localhost:3000/api/health').catch(() => null);
      if (!ping || !ping.ok) {
        const app = createApp();
        ephemeralServer = http.createServer(app);
        await new Promise<void>((resolve) => ephemeralServer!.listen(0, resolve));
        const addr = ephemeralServer!.address() as any;
        BASE_URL = `http://127.0.0.1:${addr.port}`;
      }
    } catch {
      const app = createApp();
      ephemeralServer = http.createServer(app);
      await new Promise<void>((resolve) => ephemeralServer!.listen(0, resolve));
      const addr = ephemeralServer!.address() as any;
      BASE_URL = `http://127.0.0.1:${addr.port}`;
    }
  }

  console.log(`\n======================================================`);
  console.log(`   UNIMOUS v1 — PHASES 2, 3 & 4 TEST SUITE            `);
  console.log(`   Target: ${BASE_URL}                                `);
  console.log(`======================================================\n`);

  // Phase 2 Tests
  const testEmail1 = `student1_${Date.now()}@unimous-test.com`;
  const testPassword1 = 'SecurePass123!';
  let tokenUser1 = '';

  const testEmail2 = `student2_${Date.now()}@unimous-test.com`;
  const testPassword2 = 'SecurePass456!';
  let tokenUser2 = '';

  const testEmail3 = `student3_${Date.now()}@unimous-test.com`;
  const testPassword3 = 'SecurePass789!';
  let tokenUser3 = '';

  // 1. New email signup returns a token and logs in straight away
  await runTest('Phase 2.1: New email signup returns a token and logs in immediately', async () => {
    const res = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail1,
        password: testPassword1,
        displayName: 'Student One',
        ageConfirmed: true,
      }),
    });
    if (res.status !== 200 || !res.data.token || !res.data.user) {
      throw new Error(`Expected 200 with token and user, got status ${res.status}: ${JSON.stringify(res.data)}`);
    }
    tokenUser1 = res.data.token;
  });

  // 2. Signup with the SAME email again returns 409 and does NOT change the password
  await runTest('Phase 2.2: Signup with SAME email returns 409 and preserves existing password', async () => {
    const dupRes = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail1,
        password: 'AttemptedNewPassword999!',
        displayName: 'Attacker Impersonator',
        ageConfirmed: true,
      }),
    });
    if (dupRes.status !== 409) {
      throw new Error(`Expected status 409 for duplicate email signup, got ${dupRes.status}`);
    }

    // Verify original password still logs in successfully
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail1,
        password: testPassword1,
      }),
    });
    if (loginRes.status !== 200 || !loginRes.data.token) {
      throw new Error(`Original password failed to log in after duplicate signup attempt`);
    }
  });

  // 3. Login with a wrong password returns 401
  await runTest('Phase 2.3: Login with wrong password returns 401', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail1,
        password: 'CompletelyWrongPassword!',
      }),
    });
    if (res.status !== 401) {
      throw new Error(`Expected status 401 for wrong password, got ${res.status}`);
    }
  });

  // 4. Logged-out request to POST /api/rooms returns 401
  await runTest('Phase 2.4: Logged-out request to POST /api/rooms returns 401', async () => {
    const res = await api('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Unauthorized Room',
        participant_cap: 100,
      }),
    });
    if (res.status !== 401) {
      throw new Error(`Expected status 401 for unauthenticated room creation, got ${res.status}`);
    }
  });

  // 5. GET /api/auth/me with valid token returns user with trust_tier: "T1"
  await runTest('Phase 2.5: GET /api/auth/me returns user with trust_tier T1', async () => {
    const res = await api('/api/auth/me', {
      headers: { Authorization: `Bearer ${tokenUser1}` },
    });
    if (res.status !== 200 || !res.data.user) {
      throw new Error(`Expected 200 with user, got ${res.status}`);
    }
    if (res.data.user.trust_tier !== 'T1') {
      throw new Error(`Expected trust_tier T1, got ${res.data.user.trust_tier}`);
    }
  });

  // Setup second and third user accounts
  await api('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: testEmail2, password: testPassword2, displayName: 'Student Two', ageConfirmed: true }),
  }).then((r) => { tokenUser2 = r.data.token; });

  await api('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: testEmail3, password: testPassword3, displayName: 'Student Three', ageConfirmed: true }),
  }).then((r) => { tokenUser3 = r.data.token; });

  // Phase 3 Tests
  let createdRoomCode = '';

  // 6. Create a room, hit GET /api/rooms/my 5 times in a row; room is present every time
  await runTest('Phase 3.1: Create a room and verify persistence across 5 consecutive GET /rooms/my requests', async () => {
    const createRes = await api('/api/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` },
      body: JSON.stringify({
        title: 'Persistent Campus Discussion',
        participant_cap: 2, // set to 2 to test capacity later
      }),
    });
    if (createRes.status !== 200 || !createRes.data.room?.public_code) {
      throw new Error(`Room creation failed: ${JSON.stringify(createRes.data)}`);
    }
    createdRoomCode = createRes.data.room.public_code;

    for (let i = 1; i <= 5; i++) {
      const myRoomsRes = await api('/api/rooms/my', {
        headers: { Authorization: `Bearer ${tokenUser1}` },
      });
      if (myRoomsRes.status !== 200) {
        throw new Error(`GET /rooms/my attempt ${i} failed with status ${myRoomsRes.status}`);
      }
      const found = myRoomsRes.data.rooms?.some((r: any) => r.public_code === createdRoomCode);
      if (!found) {
        throw new Error(`Room ${createdRoomCode} missing from /rooms/my on attempt ${i}`);
      }
    }
  });

  // 7. Join with two different accounts: different anon numbers, same account rejoining keeps same anon number
  await runTest('Phase 3.2: Join with 2 different accounts gets distinct anon numbers, rejoining keeps same anon number', async () => {
    // User 1 joins
    const join1 = await api(`/api/rooms/${createdRoomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` },
      body: JSON.stringify({ ageConfirmed: true }),
    });
    if (join1.status !== 200 || !join1.data.anon_number) {
      throw new Error(`User 1 join failed: ${JSON.stringify(join1.data)}`);
    }
    const anon1 = join1.data.anon_number;

    // User 2 joins
    const join2 = await api(`/api/rooms/${createdRoomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser2}` },
      body: JSON.stringify({ ageConfirmed: true }),
    });
    if (join2.status !== 200 || !join2.data.anon_number) {
      throw new Error(`User 2 join failed: ${JSON.stringify(join2.data)}`);
    }
    const anon2 = join2.data.anon_number;

    if (anon1 === anon2) {
      throw new Error(`Expected distinct anon numbers for different users, got both=${anon1}`);
    }

    // User 1 rejoins
    const rejoin1 = await api(`/api/rooms/${createdRoomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` },
      body: JSON.stringify({ ageConfirmed: true }),
    });
    if (rejoin1.data.anon_number !== anon1) {
      throw new Error(`Expected rejoining user to keep anon_number ${anon1}, got ${rejoin1.data.anon_number}`);
    }
  });

  // 8. Send a message, fetch message list 5 times in a row; present every time
  await runTest('Phase 3.3: Send message and verify persistence across 5 consecutive message list fetches', async () => {
    const testMsgBody = `Persistent test message at ${Date.now()}`;
    const sendRes = await api(`/api/rooms/${createdRoomCode}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` },
      body: JSON.stringify({ body: testMsgBody }),
    });
    if (sendRes.status !== 200 || !sendRes.data.message?.id) {
      throw new Error(`Message send failed: ${JSON.stringify(sendRes.data)}`);
    }
    const msgId = sendRes.data.message.id;

    for (let i = 1; i <= 5; i++) {
      const getRes = await api(`/api/rooms/${createdRoomCode}/messages`, {
        headers: { Authorization: `Bearer ${tokenUser1}` },
      });
      if (getRes.status !== 200) {
        throw new Error(`GET messages attempt ${i} failed: ${getRes.status}`);
      }
      const found = getRes.data.messages?.some((m: any) => m.id === msgId);
      if (!found) {
        throw new Error(`Message ${msgId} not found in messages list on attempt ${i}`);
      }
    }
  });

  // 9. Cap = 2 room: third account is rejected
  await runTest('Phase 3.4: Cap = 2 room: third account is rejected with capacity reached error', async () => {
    const join3 = await api(`/api/rooms/${createdRoomCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser3}` },
      body: JSON.stringify({ ageConfirmed: true }),
    });
    if (join3.status !== 403) {
      throw new Error(`Expected status 403 for 3rd participant in cap=2 room, got ${join3.status}: ${JSON.stringify(join3.data)}`);
    }
  });

  // Phase 4 Tests: Polling transport
  await runTest('Phase 4: GET /api/rooms/:code/messages/since returns messages, status, and participant count', async () => {
    const sinceRes = await api(`/api/rooms/${createdRoomCode}/messages/since?sinceCreatedAt=0`, {
      headers: { Authorization: `Bearer ${tokenUser2}` },
    });
    if (sinceRes.status !== 200) {
      throw new Error(`GET /messages/since failed: ${sinceRes.status}`);
    }
    if (!Array.isArray(sinceRes.data.messages)) {
      throw new Error(`Expected messages array in response`);
    }
    if (sinceRes.data.status !== 'ACTIVE') {
      throw new Error(`Expected room status ACTIVE, got ${sinceRes.data.status}`);
    }
    if (typeof sinceRes.data.participant_count !== 'number') {
      throw new Error(`Expected participant_count number, got ${sinceRes.data.participant_count}`);
    }
  });

  await runTest('Protected room preserves its members and becomes read-only after closing', async () => {
    const host = { Authorization: `Bearer ${tokenUser1}` };
    const guest = { Authorization: `Bearer ${tokenUser2}` };
    const password = 'LocalRoomFixture42';
    const created = await api('/api/rooms', {
      method: 'POST', headers: host, body: JSON.stringify({ title: 'Protected fixture', password, participant_cap: 2 }),
    });
    if (created.status !== 200) throw new Error(`Room creation returned ${created.status}`);
    const room = `/api/rooms/${created.data.room.public_code}`;
    const join = (headers: HeadersInit, roomPassword?: string) => api(`${room}/join`, {
      method: 'POST', headers, body: JSON.stringify({ ageConfirmed: true, password: roomPassword }),
    });

    const hostJoin = await join(host);
    if (hostJoin.status !== 200 || !hostJoin.data.is_creator) throw new Error('Host join failed');
    const challenge = await join(guest);
    if (challenge.status !== 401 || challenge.data.code !== 'PASSWORD_REQUIRED') throw new Error('Missing password challenge');
    const guestJoin = await join(guest, password);
    if (guestJoin.status !== 200 || guestJoin.data.anon_number === hostJoin.data.anon_number) {
      throw new Error('Guest join must assign a separate number');
    }
    const guestRejoin = await join(guest);
    if (guestRejoin.data.anon_number !== guestJoin.data.anon_number) throw new Error('Guest number changed on rejoin');
    const message = await api(`${room}/messages`, {
      method: 'POST', headers: host, body: JSON.stringify({ body: 'A fixture message' }),
    });
    if (message.status !== 200 || message.data.message.anon_number !== hostJoin.data.anon_number) {
      throw new Error('Message was not attributed to the host number');
    }
    const reply = await api(`${room}/messages`, {
      method: 'POST', headers: guest, body: JSON.stringify({
        body: 'A fixture reply', reply_to: { id: message.data.message.id },
      }),
    });
    if (reply.status !== 200 || reply.data.message.reply_to?.anon_number !== hostJoin.data.anon_number) {
      throw new Error('Reply did not use the original message identity');
    }
    const react = (emoji: string, selected: boolean) => api(`${room}/messages/${message.data.message.id}/react`, {
      method: 'POST', headers: guest, body: JSON.stringify({ emoji, selected }),
    });
    if ((await react('👍', true)).status !== 200) throw new Error('Reaction failed');
    const combined = await react('❤️', true);
    if (combined.data.reactions?.['👍'] !== 1 || combined.data.reactions?.['❤️'] !== 1) {
      throw new Error('The same participant could not keep two different emojis');
    }
    const retried = await react('👍', true);
    if (retried.data.reactions?.['👍'] !== 1) throw new Error('Repeated selection changed the reaction');
    const hostHistory = await api(`${room}/messages`, { headers: host });
    const seen = hostHistory.data.messages?.find((item: { id: string }) => item.id === message.data.message.id);
    if (seen?.reactions?.['👍'] !== 1 || seen?.reactions?.['❤️'] !== 1 || seen.user_reactions.length !== 0) {
      throw new Error('History did not return aggregate reactions for another participant');
    }
    const removed = await react('👍', false);
    if (removed.data.reactions?.['👍'] || removed.data.reactions?.['❤️'] !== 1) {
      throw new Error('Removing one emoji changed another selection');
    }
    const info = await api(`${room}/info`, { headers: host });
    if (info.data.participant_count !== 2 || info.data.participant_cap !== 2) throw new Error('Share count was not current');
    const close = await api(`${room}/close`, { method: 'POST', headers: host });
    if (close.status !== 200) throw new Error(`Room close returned ${close.status}`);
    const rejoinClosed = await join(host);
    if (rejoinClosed.data.status !== 'EXPIRED' || rejoinClosed.data.anon_number !== hostJoin.data.anon_number) {
      throw new Error('Closing changed the host identity or failed to enter read-only mode');
    }
    const history = await api(`${room}/messages`, { headers: guest });
    if (history.status !== 200 || history.data.messages.length !== 2) throw new Error('Closed room history was lost');
    const closedPost = await api(`${room}/messages`, {
      method: 'POST', headers: guest, body: JSON.stringify({ body: 'A late fixture message' }),
    });
    if (closedPost.status !== 403 || closedPost.data.code !== 'ROOM_EXPIRED') throw new Error('Closed room accepted a post');
  });

  if (ephemeralServer) {
    await runTest('A one-hour room stays readable until its 24-hour creation deadline', async () => {
      const host = { Authorization: `Bearer ${tokenUser1}` };
      const guest = { 'x-participant-id': 'local-lifecycle-guest' };
      const hour = 3600000;
      const create = (title: string, schedule_delay_ms = 0) => api('/api/rooms', {
        method: 'POST', headers: host, body: JSON.stringify({ title, duration_hours: 1, schedule_delay_ms }),
      });
      const created = await create('One-hour fixture');
      if (created.status !== 200) throw new Error('Fixture room creation failed');
      const room = created.data.room;
      if (room.available_until !== room.created_at + 24 * hour) throw new Error('Incorrect link deadline');
      const route = `/api/rooms/${room.public_code}`;
      const join = (path: string, headers: HeadersInit) => api(`${path}/join`, { method: 'POST', headers, body: JSON.stringify({ ageConfirmed: true }) });
      const send = (headers: HeadersInit) => api(`${route}/messages`, {
        method: 'POST', headers, body: JSON.stringify({ body: 'Lifecycle fixture message' }),
      });
      const time = (timestamp: number) => api('/api/clock/offset', { method: 'POST', body: JSON.stringify({ timestamp }) });

      try {
        if ((await join(route, host)).data.status !== 'ACTIVE' || (await send(host)).status !== 200) {
          throw new Error('Active room could not accept a post');
        }
        const scheduled = await create('Scheduled fixture', hour);
        const scheduleRoute = `/api/rooms/${scheduled.data.room.public_code}`;
        if (scheduled.status !== 200 || (await join(scheduleRoute, guest)).data.status !== 'SCHEDULED') {
          throw new Error('Scheduled room did not show its waiting screen');
        }
        if ((await create('Too late', 24 * hour)).status !== 400) throw new Error('Accepted a schedule past the deadline');
        if ((await create('Closes too late', 23.5 * hour)).status !== 400) throw new Error('Accepted a closing time past the deadline');

        if ((await time(room.active_until)).status !== 200) throw new Error('Test clock could not be set');
        const readOnly = await join(route, guest);
        if (readOnly.status !== 200 || readOnly.data.status !== 'EXPIRED') throw new Error('Fresh link visitor could not enter read-only');
        const history = await api(`${route}/messages`, { headers: guest });
        if (history.status !== 200 || history.data.messages.length !== 1) throw new Error('Read-only history was unavailable');
        if ((await send(guest)).data.code !== 'ROOM_EXPIRED') throw new Error('Read-only room accepted a post');
        if ((await send(host)).data.code !== 'ROOM_EXPIRED') throw new Error('Host could post after closing time');

        await time(room.available_until - 500);
        if ((await join(route, guest)).status !== 200) throw new Error('Link stopped working before the deadline');
        await time(room.available_until);
        if ((await join(route, guest)).status !== 410) throw new Error('Link still worked at the deadline');
        if ((await api(`${route}/messages`, { headers: guest })).status !== 404) throw new Error('History still worked after the deadline');
      } finally {
        await api('/api/clock/reset', { method: 'POST' });
      }

      const toDelete = await create('Delete before deadline');
      const deletedRoute = `/api/rooms/${toDelete.data.room.public_code}`;
      if ((await api(`${deletedRoute}/purge`, { method: 'POST', headers: host })).status !== 200) {
        throw new Error('Host could not delete the room');
      }
      const deleted = await join(deletedRoute, guest);
      if (deleted.status !== 410 || deleted.data.code !== 'ROOM_DELETED') throw new Error('Deleted link still worked');
    });
  }

  console.log(`\n------------------------------------------------------`);
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = total - passed;
  console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`------------------------------------------------------\n`);

  if (ephemeralServer) {
    await new Promise<void>((resolve) => ephemeralServer!.close(() => resolve()));
  }

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
