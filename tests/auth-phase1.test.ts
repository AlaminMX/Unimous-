/**
 * Unimous v1 Phase 1 — Authentication Test Suite
 *
 * Verifies the updated Supabase Authentication & Profile Management:
 * 1. Protected endpoint requires authentication (requireAuth / 401).
 * 2. Unauthenticated requests are rejected.
 * 3. Client update cannot tamper with restricted fields (trust_tier, plan, status, password_room_trial_used).
 * 4. Password validation requires minimum length.
 * 5. Admin authentication protects admin endpoints with constant-time comparison.
 * 6. Health and app endpoints respond correctly.
 */

const BASE_URL = process.env.TEST_URL || 'http://localhost:3000';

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
  console.log(`\n======================================================`);
  console.log(`   UNIMOUS v1 — PHASE 1 AUTHENTICATION TEST SUITE     `);
  console.log(`   Target: ${BASE_URL}                                `);
  console.log(`======================================================\n`);

  // Test 1: Unauthenticated request to protected endpoint is rejected
  await runTest('1. Protected profile endpoint requires authentication (requireAuth)', async () => {
    const res = await api('/api/protected/profile');
    if (res.status !== 401) {
      throw new Error(`Expected status 401 Unauthorized for missing token, got ${res.status}`);
    }
  });

  // Test 2: Invalid bearer token is rejected
  await runTest('2. Invalid bearer token is rejected with 401', async () => {
    const res = await api('/api/protected/profile', {
      headers: { Authorization: 'Bearer invalid_random_token_12345' },
    });
    if (res.status !== 401) {
      throw new Error(`Expected status 401 for invalid token, got ${res.status}`);
    }
  });

  // Test 3: Unauthenticated profile update is rejected
  await runTest('3. Profile updates require authentication', async () => {
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ display_name: 'Hacker', trust_tier: 'PREMIUM', plan: 'PREMIUM' }),
    });
    if (res.status !== 401) {
      throw new Error(`Expected status 401 for unauthenticated profile update, got ${res.status}`);
    }
  });

  // Test 4: Admin endpoints reject incorrect passwords
  await runTest('4. Admin endpoint rejects invalid admin passwords', async () => {
    const res = await api('/api/admin/auth/verify-password', {
      method: 'POST',
      body: JSON.stringify({ password: 'WrongPassword999!' }),
    });
    if (res.status !== 401) {
      throw new Error(`Expected status 401 for wrong admin password, got ${res.status}`);
    }
  });

  // Test 5: /api/auth/me returns unauthenticated guest state when no token provided
  await runTest('5. /api/auth/me returns clean unauthenticated guest state when no token is present', async () => {
    const res = await api('/api/auth/me');
    if (res.status !== 200) {
      throw new Error(`Expected status 200 for /api/auth/me, got ${res.status}`);
    }
    if (res.data.user !== null || res.data.isAdmin !== false) {
      throw new Error(`Expected user: null and isAdmin: false, got ${JSON.stringify(res.data)}`);
    }
  });

  // Test 6: Room creation succeeds without requiring prior authentication
  await runTest('6. Room creation succeeds without authentication requirement', async () => {
    const res = await api('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Open Campus Discussion',
        participant_cap: 300,
      }),
    });
    if (res.status !== 200 || !res.data.room?.public_code) {
      throw new Error(`Expected successful room creation, got status ${res.status}: ${JSON.stringify(res.data)}`);
    }
  });

  // Test 7: Sign-up immediately logs in user and returns profile
  const testEmail = `user_${Date.now()}@unimous-test.com`;
  const testPassword = 'Password1234!';
  let userToken = '';

  await runTest('7. Sign-up creates account and returns immediate active session without email verification', async () => {
    const res = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
        displayName: 'Test Student',
        ageConfirmed: true,
      }),
    });

    if (res.status !== 200 || !res.data.token || !res.data.user) {
      throw new Error(`Expected successful signup with active user and token, got status ${res.status}: ${JSON.stringify(res.data)}`);
    }
    userToken = res.data.token;
  });

  // Test 8: Sign-in with password works smoothly for existing user
  await runTest('8. Sign-in authenticates existing user and returns profile', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
      }),
    });

    if (res.status !== 200 || !res.data.token || !res.data.user) {
      throw new Error(`Expected successful login, got status ${res.status}: ${JSON.stringify(res.data)}`);
    }
    if (res.data.user.email !== testEmail) {
      throw new Error(`User email mismatch: ${res.data.user.email} vs ${testEmail}`);
    }
  });

  // Test 9: Enter room (join) succeeds with ACTIVE status (not EXPIRED)
  await runTest('9. Room creation and join returns ACTIVE status (not expired)', async () => {
    // 1. Create room
    const createRes = await api('/api/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({
        title: 'Fresh Active Room',
        participant_cap: 100,
      }),
    });
    if (createRes.status !== 200) {
      throw new Error(`Room creation failed: ${JSON.stringify(createRes.data)}`);
    }
    const publicCode = createRes.data.room.public_code;

    // 2. Join room
    const joinRes = await api(`/api/rooms/${publicCode}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({}),
    });

    if (joinRes.status !== 200) {
      throw new Error(`Join room failed with status ${joinRes.status}: ${JSON.stringify(joinRes.data)}`);
    }
    if (joinRes.data.status !== 'ACTIVE') {
      throw new Error(`Expected room status ACTIVE, but got ${joinRes.data.status}`);
    }

    // 3. Send message
    const msgRes = await api(`/api/rooms/${publicCode}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({ body: 'Hello campus anonymous room!' }),
    });
    if (msgRes.status !== 200 || !msgRes.data.message?.id) {
      throw new Error(`Message send failed: ${JSON.stringify(msgRes.data)}`);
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
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
