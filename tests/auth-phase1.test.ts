/**
 * Unimous v1 Phase 1 — Authentication Test Suite
 *
 * Verifies all 7 required Phase 1 specifications:
 * 1. Unverified user is refused by a protected endpoint.
 * 2. Signup without valid Turnstile token is refused server-side.
 * 3. A logged-in user cannot update their own trust_tier, plan, status, or password_room_trial_used.
 * 4. Profile row auto-created on signup with correct defaults (T0, FREE, 0).
 * 5. Suspended user cannot log in.
 * 6. Login for a nonexistent email and a wrong password return the identical message.
 * 7. Rate limit triggers after repeated failed logins.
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

  const uniqueSuffix = Date.now().toString().slice(-6);

  // Test 1: Unverified user is refused by a protected endpoint
  await runTest('1. Unverified user is refused by a protected endpoint (requireVerifiedUser)', async () => {
    const email = `unverified_${uniqueSuffix}@unimous-test.edu`;
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'ValidPassword10!',
        ageConfirmed: true,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    if (signup.status !== 201) {
      throw new Error(`Signup failed with status ${signup.status}: ${JSON.stringify(signup.data)}`);
    }

    const token = signup.data.token;
    if (!token) throw new Error('No session token returned on signup');

    // Attempt to access protected route with unverified user token
    const protectedReq = await api('/api/protected/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (protectedReq.status !== 403) {
      throw new Error(`Expected status 403 Forbidden, but got ${protectedReq.status}`);
    }
    if (protectedReq.data.code !== 'EMAIL_NOT_VERIFIED') {
      throw new Error(`Expected error code EMAIL_NOT_VERIFIED, got ${protectedReq.data.code}`);
    }
  });

  // Test 2: Signup without valid Turnstile token is refused server-side
  await runTest('2. Signup without valid Turnstile token is refused server-side', async () => {
    // Case A: Missing token
    const resA = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: `bot_${uniqueSuffix}@test.com`,
        password: 'ValidPassword10!',
        ageConfirmed: true,
      }),
    });

    if (resA.status !== 400) {
      throw new Error(`Expected status 400 for missing Turnstile token, got ${resA.status}`);
    }

    // Case B: Invalid / fake token
    const resB = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: `bot_fake_${uniqueSuffix}@test.com`,
        password: 'ValidPassword10!',
        ageConfirmed: true,
        turnstileToken: 'test_invalid_token',
      }),
    });

    if (resB.status !== 400) {
      throw new Error(`Expected status 400 for invalid Turnstile token, got ${resB.status}`);
    }
  });

  // Test 3: A logged-in user cannot update their own trust_tier, plan, status, or password_room_trial_used
  await runTest('3. Logged-in user cannot update trust_tier, plan, status, or password_room_trial_used', async () => {
    const email = `tamper_${uniqueSuffix}@unimous-test.edu`;
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'ValidPassword10!',
        ageConfirmed: true,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    const token = signup.data.token;
    const devCode = signup.data.devVerificationCode;

    // Verify email to unlock profile updates
    const verify = await api('/api/auth/verify-email', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ code: devCode }),
    });

    if (verify.status !== 200) {
      throw new Error(`Failed to verify email for tamper test: ${JSON.stringify(verify.data)}`);
    }

    // Attempt forbidden updates
    const forbiddenPayloads = [
      { trust_tier: 'T2' },
      { plan: 'PREMIUM' },
      { status: 'BANNED' },
      { password_room_trial_used: 10 },
    ];

    for (const payload of forbiddenPayloads) {
      const updateReq = await api('/api/profile', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });

      if (updateReq.status !== 403) {
        throw new Error(
          `Server allowed forbidden update ${JSON.stringify(payload)}. Expected status 403, got ${updateReq.status}`
        );
      }
    }

    // Verify profile remained unchanged
    const checkReq = await api('/api/protected/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });

    const profile = checkReq.data.profile;
    if (profile.trust_tier !== 'T1') {
      throw new Error(`Trust tier tampered! Expected T1, got ${profile.trust_tier}`);
    }
    if (profile.plan !== 'FREE') {
      throw new Error(`Plan tampered! Expected FREE, got ${profile.plan}`);
    }
    if (profile.status !== 'ACTIVE') {
      throw new Error(`Status tampered! Expected ACTIVE, got ${profile.status}`);
    }
    if (profile.password_room_trial_used !== 0) {
      throw new Error(`Password trial tampered! Expected 0, got ${profile.password_room_trial_used}`);
    }
  });

  // Test 4: Profile row auto-created on signup with correct defaults
  await runTest('4. Profile row auto-created on signup with correct defaults (T0, FREE, 0, age_confirmed_at)', async () => {
    const email = `defaults_${uniqueSuffix}@unimous-test.edu`;
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'Minimum10CharPass!',
        ageConfirmed: true,
        displayName: 'Test Student',
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    if (signup.status !== 201) {
      throw new Error(`Signup failed: ${JSON.stringify(signup.data)}`);
    }

    const profile = signup.data.profile;
    if (profile.trust_tier !== 'T0') {
      throw new Error(`Expected default trust_tier T0, got ${profile.trust_tier}`);
    }
    if (profile.plan !== 'FREE') {
      throw new Error(`Expected default plan FREE, got ${profile.plan}`);
    }
    if (profile.password_room_trial_used !== 0) {
      throw new Error(`Expected default password_room_trial_used 0, got ${profile.password_room_trial_used}`);
    }
    if (profile.status !== 'ACTIVE') {
      throw new Error(`Expected default status ACTIVE, got ${profile.status}`);
    }
    if (profile.email_verified_at !== null) {
      throw new Error(`Expected email_verified_at to be null on signup, got ${profile.email_verified_at}`);
    }
    if (!profile.age_confirmed_at) {
      throw new Error(`Expected age_confirmed_at timestamp, but got null or undefined`);
    }
  });

  // Test 5: Suspended user cannot log in
  await runTest('5. Suspended user cannot log in', async () => {
    const email = `suspended_${uniqueSuffix}@unimous-test.edu`;
    const signup = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'ValidPassword10!',
        ageConfirmed: true,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    const userId = signup.data.profile.id;

    // Use admin persona to suspend the user in the server database
    const adminLogin = await api('/api/auth/dev-switch-user', {
      method: 'POST',
      body: JSON.stringify({ role: 'SUPER_ADMIN' }),
    });

    const suspendRes = await api(`/api/admin/users/${userId}/suspend`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminLogin.data.token}` },
      body: JSON.stringify({ reason: 'Terms of service violation' }),
    });

    if (suspendRes.status !== 200) {
      throw new Error(`Failed to suspend user: ${JSON.stringify(suspendRes.data)}`);
    }

    // Attempt login as suspended user
    const loginAttempt = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password: 'ValidPassword10!',
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    if (loginAttempt.status !== 403) {
      throw new Error(`Expected status 403 for suspended user login, got ${loginAttempt.status}`);
    }
    if (!loginAttempt.data.error.toLowerCase().includes('suspended')) {
      throw new Error(`Expected error mentioning suspended account, got: ${loginAttempt.data.error}`);
    }
  });

  // Test 6: Login for a nonexistent email and a wrong password return the identical message
  await runTest('6. Nonexistent email and wrong password return identical generic error message', async () => {
    // Attempt 1: Nonexistent email
    const resNonexistent = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: `doesnotexist_${uniqueSuffix}@ghostdomain.xyz`,
        password: 'SomePassword123456!',
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    // Attempt 2: Valid email, wrong password
    const realEmail = `realuser_${uniqueSuffix}@unimous-test.edu`;
    await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: realEmail,
        password: 'CorrectPassword10!',
        ageConfirmed: true,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    const resWrongPass = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: realEmail,
        password: 'WRONG_PASSWORD_999!',
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    if (resNonexistent.status !== 401) {
      throw new Error(`Expected 401 for nonexistent email, got ${resNonexistent.status}`);
    }
    if (resWrongPass.status !== 401) {
      throw new Error(`Expected 401 for wrong password, got ${resWrongPass.status}`);
    }

    if (resNonexistent.data.error !== resWrongPass.data.error) {
      throw new Error(
        `Error messages differ! Nonexistent: "${resNonexistent.data.error}", Wrong pass: "${resWrongPass.data.error}"`
      );
    }

    if (resNonexistent.data.error !== 'Incorrect email or password.') {
      throw new Error(
        `Expected exact generic string "Incorrect email or password.", got "${resNonexistent.data.error}"`
      );
    }
  });

  // Test 7: Rate limit triggers after repeated failed logins
  await runTest('7. Rate limit / lockout triggers after repeated failed logins', async () => {
    const targetEmail = `brute_victim_${uniqueSuffix}@unimous-test.edu`;

    await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: targetEmail,
        password: 'TargetPassword10!',
        ageConfirmed: true,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      }),
    });

    let lockoutTriggered = false;

    // Send 6 consecutive failed login attempts
    for (let i = 1; i <= 6; i++) {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: targetEmail,
          password: `WrongGuess_${i}!`,
          turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
        }),
      });

      if (res.status === 429) {
        lockoutTriggered = true;
        break;
      }
    }

    if (!lockoutTriggered) {
      throw new Error('Lockout / rate limit did not trigger with status 429 after repeated failed attempts.');
    }
  });

  console.log(`\n------------------------------------------------------`);
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`------------------------------------------------------\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
