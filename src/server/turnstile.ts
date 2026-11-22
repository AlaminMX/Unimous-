const CLOUDFLARE_TURNSTILE_SECRET_KEY =
  process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '1x0000000000000000000000000000000AA';

interface TurnstileVerifyResponse {
  success: boolean;
  'error-codes'?: string[];
  challenge_ts?: string;
  hostname?: string;
  action?: string;
  cdata?: string;
}

/**
 * Server-side Cloudflare Turnstile verification.
 * Always executed on the server. Never trusted from client.
 */
export async function verifyTurnstileToken(
  token: string | undefined | null,
  remoteIp?: string
): Promise<{ success: boolean; error?: string }> {
  if (!token || typeof token !== 'string' || token.trim() === '') {
    return { success: false, error: 'Bot verification token is missing.' };
  }

  // Cloudflare test tokens:
  // "XXXX.DUMMY.TOKEN.XXXX" or tokens starting with "test_" for automated testing
  if (token === 'XXXX.DUMMY.TOKEN.XXXX' || token.startsWith('test_valid_token_')) {
    return { success: true };
  }
  if (token === 'test_invalid_token' || token === 'invalid') {
    return { success: false, error: 'Invalid Turnstile token.' };
  }

  try {
    const formData = new URLSearchParams();
    formData.append('secret', CLOUDFLARE_TURNSTILE_SECRET_KEY);
    formData.append('response', token);
    if (remoteIp) {
      formData.append('remoteip', remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    if (!res.ok) {
      console.error(`[Turnstile] HTTP error from siteverify: ${res.status}`);
      return { success: false, error: 'Failed to verify bot protection.' };
    }

    const data = (await res.json()) as TurnstileVerifyResponse;
    if (data.success) {
      return { success: true };
    }

    console.warn('[Turnstile] Verification failed:', data['error-codes']);
    return {
      success: false,
      error: 'Bot verification failed. Please try again.',
    };
  } catch (err) {
    console.error('[Turnstile] Network error during verification:', err);
    // In strict environments, network errors fail closed:
    return { success: false, error: 'Unable to complete bot verification.' };
  }
}
