/**
 * Regression and Reliability Tests for Room Lookup and DB Error Handling
 *
 * Covers Task 9 requirements:
 * 1. Supabase error on room lookup -> getRoomByPublicCode throws DbUnavailableError (not null).
 * 2. Clean "no rows" response -> returns null.
 * 3. Invalid public code ("a,b", "x)or(id.neq.0") returns null without querying Supabase.
 * 4. createRoom rejects when insert errors and leaves nothing in memory.
 * 5. Concurrent joinRoomTransaction calls for same (room, user) return same participant and anon number, exactly one isNew: true.
 * 6. HTTP: DB error on POST /api/rooms/:code/join returns 503 TEMPORARILY_UNAVAILABLE; bad code returns 404 ROOM_UNAVAILABLE.
 * 7. With process.env.VERCEL = '1', POST /api/clock/offset returns 404.
 * 8. computeRoomStatus table test covering all branches and the strict evaluation order.
 * 9. scripts/verify-api-bundle.mjs exits non-zero on a bundle missing the marker.
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { db, DbUnavailableError, isValidPublicCode, encodeMessageBody, presentRoomMessage } from '../src/server/db';
import { computeRoomStatus } from '../src/server/lifecycle';
import { setSupabaseClientForTests } from '../src/server/supabase';
import { createApp } from '../src/server/app';
import { createUserSessionToken } from '../src/server/auth-middleware';
import { Message, Room } from '../src/types/unimous';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface TestResult {
  name: string;
  passed: boolean;
  details?: string;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void) {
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

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

async function runAll() {
  console.log(`\n======================================================`);
  console.log(`   TASK 9: ROOM LOOKUP & RESILIENCE REGRESSION SUITE  `);
  console.log(`======================================================\n`);

  const validPublicCode = 'V1TestPublicCode12345678';

  // 1. Supabase error on room lookup -> getRoomByPublicCode throws DbUnavailableError
  await test('1. Supabase error on lookup throws DbUnavailableError (does not return null)', async () => {
    const mockClient: any = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { code: '500', message: 'connection to server failed' },
            }),
          }),
        }),
      }),
    };

    setSupabaseClientForTests(mockClient);
    try {
      let threw = false;
      try {
        await db.getRoomByPublicCode(validPublicCode);
      } catch (err: any) {
        threw = true;
        assert(err instanceof DbUnavailableError, `Expected DbUnavailableError, got ${err.name}`);
        assert(err.code === '500', `Expected error code 500, got ${err.code}`);
      }
      assert(threw, 'Expected getRoomByPublicCode to throw on DB error, but it returned.');
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  // 2. Clean "no rows" response -> returns null
  await test('2. Clean "no rows" response returns null', async () => {
    const mockClient: any = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: null,
            }),
          }),
        }),
      }),
    };

    setSupabaseClientForTests(mockClient);
    try {
      const result = await db.getRoomByPublicCode(validPublicCode);
      assert(result === null, `Expected null, got ${JSON.stringify(result)}`);
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  // 3. Invalid public code returns null without querying Supabase
  await test('3. Invalid public code returns null without calling Supabase', async () => {
    let fromCalled = false;
    const mockClient: any = {
      from: () => {
        fromCalled = true;
        return {};
      },
    };

    setSupabaseClientForTests(mockClient);
    try {
      const res1 = await db.getRoomByPublicCode('a,b');
      const res2 = await db.getRoomByPublicCode('x)or(id.neq.0');
      const res3 = await db.getRoomByPublicCode('');
      assert(res1 === null, 'Expected res1 to be null');
      assert(res2 === null, 'Expected res2 to be null');
      assert(res3 === null, 'Expected res3 to be null');
      assert(!fromCalled, 'Supabase .from() was called for invalid public codes');
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  // 4. createRoom rejects when the insert errors and leaves nothing in memory
  await test('4. createRoom rejects when insert errors and leaves nothing in memory', async () => {
    const code = 'TestRoomCreateCode123456';
    const mockClient: any = {
      from: (table: string) => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: '42P01', message: 'relation "rooms" does not exist' },
            }),
          }),
        }),
      }),
    };

    setSupabaseClientForTests(mockClient);
    try {
      let rejected = false;
      try {
        await db.createRoom({
          public_code: code,
          creator_id: 'usr_test_creator',
          title: 'Failing Room',
          scheduled_at: 1000,
          active_until: 5000,
          available_until: 10000,
          password_hash: null,
          participant_cap: 10,
        });
      } catch (err: any) {
        rejected = true;
        assert(err instanceof DbUnavailableError, `Expected DbUnavailableError, got ${err.name}`);
      }
      assert(rejected, 'createRoom should have rejected on DB error');

      // Verify no phantom room in memory
      const memRoom = (db as any).rooms.get(code);
      const memByCode = (db as any).roomCodeIndex.get(code);
      assert(!memRoom && !memByCode, 'Room was saved in memory despite DB error');
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  await test('5. Room joins preserve the participant and active count returned by the database', async () => {
    const roomId = 'b0000000-0000-0000-0000-000000000001';
    const userId = 'usr_race_test_123';
    let calls = 0;
    setSupabaseClientForTests({
      rpc: async (name: string, args: Record<string, unknown>) => {
        assert(name === 'enter_room_presence', 'Room entry should use the atomic presence RPC');
        assert(args.target_room === roomId && args.target_user === userId, 'The RPC must use the room and account identifiers');
        return {
          error: null,
          data: {
            participant: { id: 'part_stable', room_id: roomId, user_id: userId, anon_number: 712, presence_until: 30000 },
            is_new: ++calls === 1,
            active_count: 1,
          },
        };
      },
    } as any);
    try {
      const results = await Promise.all([db.joinRoomTransaction(roomId, userId), db.joinRoomTransaction(roomId, userId)]);
      assert(results.every(result => result.participant.id === 'part_stable' && result.activeCount === 1), 'Stable identity and one active seat');
      assert(results.filter(result => result.isNew).length === 1, 'Only one join is new');
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  // 6. HTTP level: DB error on join returns 503 TEMPORARILY_UNAVAILABLE; bad code returns 404 ROOM_UNAVAILABLE
  await test('6. HTTP: DB error returns 503 TEMPORARILY_UNAVAILABLE, bad code returns 404 ROOM_UNAVAILABLE', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address: any = server.address();
    const port = address.port;

    try {
      // Scenario A: DB error during join -> 503 TEMPORARILY_UNAVAILABLE
      const mockClientError: any = {
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: null,
                error: { code: 'XX000', message: 'database disk read error' },
              }),
            }),
          }),
        }),
      };
      setSupabaseClientForTests(mockClientError);

      const noConsent = await fetch(`http://127.0.0.1:${port}/api/rooms/ValidRoomCode1234567890/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ageConfirmed: false }),
      });
      assert(noConsent.status === 400, "Joining without consent must return 400");
      assert((await noConsent.json()).code === "ROOM_CONSENT_REQUIRED", "Missing consent should have a specific error code");

      const dbErrRes = await fetch(`http://127.0.0.1:${port}/api/rooms/ValidRoomCode1234567890/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ageConfirmed: true }),
      });
      const dbErrJson = await dbErrRes.json();
      assert(dbErrRes.status === 503, `Expected status 503 on DB error, got ${dbErrRes.status}`);
      assert(dbErrJson.code === 'TEMPORARILY_UNAVAILABLE', `Expected code TEMPORARILY_UNAVAILABLE, got ${dbErrJson.code}`);
      assert(dbErrRes.headers.get('retry-after') === '2', `Expected Retry-After: 2 header, got ${dbErrRes.headers.get('retry-after')}`);

      // Scenario B: Bad code -> 404 ROOM_UNAVAILABLE
      const badCodeRes = await fetch(`http://127.0.0.1:${port}/api/rooms/bad,code/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ageConfirmed: true }),
      });
      const badCodeJson = await badCodeRes.json();
      assert(badCodeRes.status === 404, `Expected status 404 on bad code, got ${badCodeRes.status}`);
      assert(badCodeJson.code === 'ROOM_UNAVAILABLE', `Expected code ROOM_UNAVAILABLE, got ${badCodeJson.code}`);
    } finally {
      setSupabaseClientForTests(null);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 7. With process.env.VERCEL = '1', POST /api/clock/offset returns 404
  await test('7. With process.env.VERCEL = 1, POST /api/clock/offset returns 404', async () => {
    const originalVercel = process.env.VERCEL;
    const originalSigningSecret = process.env.ADMIN_JWT_SECRET;
    process.env.ADMIN_JWT_SECRET = 'test-only-signing-secret-for-room-suite';
    process.env.VERCEL = '1';

    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address: any = server.address();
    const port = address.port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/clock/offset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ advanceMs: 10000 }),
      });
      assert(res.status === 404, `Expected status 404 for clock offset under VERCEL=1, got ${res.status}`);
    } finally {
      if (originalSigningSecret === undefined) {
        delete process.env.ADMIN_JWT_SECRET;
      } else {
        process.env.ADMIN_JWT_SECRET = originalSigningSecret;
      }
      if (originalVercel === undefined) {
        delete process.env.VERCEL;
      } else {
        process.env.VERCEL = originalVercel;
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 8. computeRoomStatus table test covering every branch and strict order
  await test('8. computeRoomStatus table test covering all branches and order', () => {
    const baseRoom: Room = {
      id: 'r_1',
      public_code: 'RoomStatusTest1234567890',
      creator_id: 'creator_1',
      title: 'Status Test',
      scheduled_at: 1000,
      active_until: 5000,
      available_until: 10000,
      closed_at: null,
      suspended_at: null,
      purged_at: null,
      password_hash: null,
      password_version: 0,
      participant_cap: 100,
      participant_count: 0,
      allow_images: true,
      created_at: 1000,
    };

    // NaN / non-finite active_until -> UNAVAILABLE
    assert(computeRoomStatus({ ...baseRoom, active_until: NaN }, 2000) === 'UNAVAILABLE', 'NaN active_until should be UNAVAILABLE');

    // 1. Purged -> DELETED (takes precedence over suspended, available_until, closed)
    assert(
      computeRoomStatus({ ...baseRoom, purged_at: 2000, suspended_at: 1500, available_until: 1000 }, 15000) === 'DELETED',
      'purged_at must return DELETED'
    );

    // 2. Suspended -> UNAVAILABLE (takes precedence over available_until, closed, active)
    assert(
      computeRoomStatus({ ...baseRoom, suspended_at: 2000, closed_at: 1500 }, 2500) === 'UNAVAILABLE',
      'suspended_at must return UNAVAILABLE'
    );

    // 3. now >= available_until -> UNAVAILABLE (takes precedence over closed_at & active_until)
    assert(
      computeRoomStatus({ ...baseRoom, closed_at: 3000, active_until: 5000, available_until: 10000 }, 10001) === 'UNAVAILABLE',
      'now >= available_until must return UNAVAILABLE'
    );

    // 4. closed_at !== null -> EXPIRED (before available_until)
    assert(
      computeRoomStatus({ ...baseRoom, closed_at: 2000, active_until: 5000, available_until: 10000 }, 2500) === 'EXPIRED',
      'closed_at !== null must return EXPIRED'
    );

    // 5. now >= active_until -> EXPIRED (before available_until, not closed)
    assert(
      computeRoomStatus({ ...baseRoom, active_until: 5000, available_until: 10000 }, 6000) === 'EXPIRED',
      'now >= active_until must return EXPIRED'
    );

    const lifetime = 24 * 60 * 60 * 1000;
    const legacyRoom = { ...baseRoom, available_until: baseRoom.active_until + lifetime };
    assert(computeRoomStatus(legacyRoom, baseRoom.created_at + lifetime - 1) === 'EXPIRED',
      'Legacy room must remain readable just before 24 hours from creation');
    assert(computeRoomStatus(legacyRoom, baseRoom.created_at + lifetime) === 'UNAVAILABLE',
      'Legacy post-close grace must be capped at 24 hours from creation');

    // 6. now < scheduled_at -> SCHEDULED
    assert(
      computeRoomStatus({ ...baseRoom, scheduled_at: 5000, active_until: 8000, available_until: 10000 }, 3000) === 'SCHEDULED',
      'now < scheduled_at must return SCHEDULED'
    );

    // 7. Active window -> ACTIVE
    assert(
      computeRoomStatus({ ...baseRoom, scheduled_at: 1000, active_until: 5000, available_until: 10000 }, 2000) === 'ACTIVE',
      'active window must return ACTIVE'
    );
  });

  // 9. scripts/verify-api-bundle.mjs exits non-zero on a bundle missing the marker
  await test('9. scripts/verify-api-bundle.mjs exits non-zero on bundle missing marker', () => {
    const apiPath = path.resolve(__dirname, '../api/index.js');
    const backupPath = path.resolve(__dirname, '../api/index.js.bak');
    const verifyScriptPath = path.resolve(__dirname, '../scripts/verify-api-bundle.mjs');

    const hadOriginal = fs.existsSync(apiPath);
    if (hadOriginal) {
      fs.copyFileSync(apiPath, backupPath);
    } else {
      fs.mkdirSync(path.dirname(apiPath), { recursive: true });
    }

    try {
      // Write a bundle missing the marker
      fs.writeFileSync(apiPath, '// Stale bundle with no marker\nconsole.log("hello");');
      const badRun = spawnSync('node', [verifyScriptPath], { encoding: 'utf8' });
      assert(badRun.status !== 0, `Expected non-zero exit code for invalid bundle, got ${badRun.status}`);

      // Write a bundle containing the valid marker
      fs.writeFileSync(apiPath, '// Valid bundle\nexport const marker = "rooms-v2-db-errors-503";');
      const goodRun = spawnSync('node', [verifyScriptPath], { encoding: 'utf8' });
      assert(goodRun.status === 0, `Expected exit code 0 for valid bundle, got ${goodRun.status}`);
    } finally {
      if (hadOriginal && fs.existsSync(backupPath)) {
        fs.copyFileSync(backupPath, apiPath);
        fs.unlinkSync(backupPath);
      } else if (fs.existsSync(apiPath)) {
        fs.unlinkSync(apiPath);
      }
    }
  });

  // 10. Message tagging reply metadata encoding and parsing
  await test('10. Message tagging reply metadata encodes cleanly into message payload', () => {
    const raw = 'Hello there!';
    const reply = { id: 'msg_123', anon_number: 554, body: 'Quoted message text' };
    const encoded = encodeMessageBody(raw, reply);
    assert(encoded.startsWith('<!--unimous-reply:'), 'Encoded message should contain unimous-reply prefix');
    assert(encoded.includes('"anon_number":554'), 'Encoded message should preserve anon number');
    assert(encoded.endsWith('Hello there!'), 'Encoded message should end with original body');
  });

  await test('11. Only the creator can extend an unexpired room within its lifetime', async () => {
    const now = Date.now();
    const initialDeadline = now + 60_000;
    const lifetimeDeadline = now + 20 * 60_000;
    const host = 'usr_super_admin_001';
    let room: Room = {
      id: 'extension-fixture', public_code: validPublicCode, creator_id: host,
      title: 'Extension fixture', created_at: now, scheduled_at: now,
      active_until: initialDeadline, available_until: lifetimeDeadline,
      closed_at: null, suspended_at: null, purged_at: null, password_hash: null,
      password_version: 0, participant_cap: 10, participant_count: 0,
    };
    let writes = 0;
    setSupabaseClientForTests({
      from: () => {
        let expected = room.active_until;
        let replacement: number | undefined;
        const query = {
          select: () => query,
          update: (payload: { active_until: number }) => {
            replacement = payload.active_until;
            return query;
          },
          eq: (column: string, value: number) => {
            if (column === 'active_until') expected = value;
            return query;
          },
          gt: () => query,
          gte: () => query,
          is: () => query,
          maybeSingle: async () => {
            if (replacement !== undefined) {
              if (expected !== room.active_until) return { data: null, error: null };
              room = { ...room, active_until: replacement };
              writes++;
            }
            return { data: room, error: null };
          },
        };
        return query;
      },
    } as any);

    const server = http.createServer(createApp());
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    const extend = (userId: string, expected = initialDeadline, minutes = 30) => fetch(
      `http://127.0.0.1:${address.port}/api/rooms/${validPublicCode}/extend`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${createUserSessionToken(userId)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes, expected_active_until: expected }),
      },
    );

    try {
      const headers = { Authorization: `Bearer ${createUserSessionToken(host)}`, 'Content-Type': 'application/json' };
      const roomApi = `http://127.0.0.1:${address.port}/api/rooms`;
      const fractionalCreate = await fetch(roomApi, {
        method: 'POST', headers, body: JSON.stringify({ title: 'Fixture', participant_cap: 100.5 }),
      });
      assert(fractionalCreate.status === 400, 'Creating with a fractional participant limit must be refused');
      const fractionalUpdate = await fetch(`${roomApi}/${validPublicCode}/settings`, {
        method: 'PATCH', headers, body: JSON.stringify({ participant_cap: 100.5 }),
      });
      assert(fractionalUpdate.status === 400, 'Updating to a fractional participant limit must be refused');
      assert((await extend('usr_mod_admin_002')).status === 403, 'A non-creator must be refused');
      assert((await extend(host, initialDeadline, -15)).status === 400, 'Invalid duration must be refused');
      const results = await Promise.all([extend(host), extend(host)]);
      assert(results.some(result => result.status === 200) && results.some(result => result.status === 409), 'Concurrent requests must only extend once');
      assert(room.active_until === lifetimeDeadline, 'Extension must stop at the original availability deadline');
      assert((await extend(host, lifetimeDeadline)).status === 409, 'No extension is possible beyond the room lifetime');
      room = { ...room, active_until: now - 1 };
      assert((await extend(host, now - 1)).status === 409, 'An expired room must stay closed');
      room = { ...room, active_until: initialDeadline, closed_at: now };
      assert((await extend(host)).status === 409, 'A manually closed room must stay closed');
      room = { ...room, active_until: initialDeadline, closed_at: null, scheduled_at: now + 30_000 };
      const scheduled = await extend(host, initialDeadline, 15);
      assert(scheduled.status === 200, 'The creator can extend a scheduled room');
      assert(room.active_until === initialDeadline + 15 * 60_000, 'An extension adds time to the prior deadline');
      assert(writes === 2, 'Only the successful extensions may write');
    } finally {
      setSupabaseClientForTests(null);
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  await test('12. A Cross-check sender sees the same bubble before and after approval', () => {
    const pending: Message = {
      id: 'message', room_id: 'room', participant_id: 'sender', anon_number: 42,
      body: 'Hello', type: 'TEXT', created_at: 100, feed_at: 100,
      cross_check_submission: true, pending_approval: true,
      removed_at: null, removed_by: null, hidden_at: null, report_count: 0,
    };
    const approved = { ...pending, pending_approval: false, feed_at: 200 };
    const before = presentRoomMessage(pending, 'sender');
    const after = presentRoomMessage(approved, 'sender', { reactions: { '👍': 1 } });
    assert(before.body === after.body && before.ts === after.ts, 'Sender bubble and timestamp stay the same');
    assert(before.pending_approval === undefined && after.pending_approval === undefined, 'Sender payload omits approval status');
    assert(after.feed_ts === 200 && Object.keys(after.reactions ?? {}).length === 0, 'Advance the feed cursor without showing reactions to the sender');
    assert(presentRoomMessage(pending, 'creator').pending_approval === true, 'Creator payload retains the approval control');
  });

  await test('13. Moderation reads all pages, including unapproved Cross-check submissions', async () => {
    const roomId = 'moderation-fixture';
    const rows = Array.from({ length: 101 }, (_, index) => ({
      id: `message-${index}`, room_id: roomId, created_at: index, pending_approval: index === 100,
      body: `Fixture ${index}`,
    }));
    const query = {
      select: () => query,
      eq: (key: string, value: string) => {
        assert(key === 'room_id' && value === roomId, 'Moderation must select the room without filtering approval status');
        return query;
      },
      order: () => query,
      range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
    };
    setSupabaseClientForTests({ from: () => query } as any);
    try {
      const messages = await db.getModeratorMessages(roomId);
      assert(messages.length === 101 && messages[100].pending_approval === true, 'Include pending submissions beyond the first page');
    } finally {
      setSupabaseClientForTests(null);
    }
  });

  console.log(`\n------------------------------------------------------`);
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = total - passed;
  console.log(`Total: ${total} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`------------------------------------------------------\n`);

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runAll().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
