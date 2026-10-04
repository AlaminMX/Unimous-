import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { DbUnavailableError } from './db-error';

let testSupabaseClient: SupabaseClient | null = null;

/**
 * Injects a test Supabase client for unit/regression tests.
 * Strictly ignored in production environments.
 */
export function setSupabaseClientForTests(client: SupabaseClient | null): void {
  const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProduction) {
    return;
  }
  testSupabaseClient = client;
}

/**
 * Returns names of missing Supabase environment variables.
 * Values are NEVER returned or logged.
 */
export function getMissingSupabaseEnv(): string[] {
  const missing: string[] = [];
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  return missing;
}

/**
 * Checks whether Supabase is properly configured via environment variables or test client.
 */
export function isSupabaseConfigured(): boolean {
  if (testSupabaseClient) return true;
  return getMissingSupabaseEnv().length === 0;
}

let cachedServiceRoleClient: SupabaseClient | null = null;

/**
 * Returns the primary Supabase service-role client.
 * Throws DbUnavailableError on first USE if configuration is missing.
 */
export function getSupabase(): SupabaseClient {
  if (testSupabaseClient) {
    return testSupabaseClient;
  }

  const missing = getMissingSupabaseEnv();
  if (missing.length > 0) {
    const errorMsg = `Supabase is not configured. Missing environment variables: ${missing.join(', ')}`;
    console.error(`[db.supabase] ${errorMsg}`);
    throw new DbUnavailableError(errorMsg, 'SUPABASE_NOT_CONFIGURED');
  }

  if (!cachedServiceRoleClient) {
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    cachedServiceRoleClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return cachedServiceRoleClient;
}

/**
 * Shared service role client: bypasses RLS and manages backend data.
 * Throws DbUnavailableError on first use if Supabase is unconfigured.
 * NEVER expose this client or its key to the browser.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabase();
    const val = (client as any)[prop];
    return typeof val === 'function' ? val.bind(client) : val;
  },
});

/**
 * Returns a brand-new, throwaway client for end-user sign-in (signInWithPassword).
 *
 * WHY: supabase-js keeps the session of whoever signs in on the client instance,
 * even with persistSession: false, and then sends that user's JWT on every later
 * request. Doing the sign-in on the shared service-role client above turned it into a
 * logged-in-user client, so Row Level Security started blocking inserts and
 * reads (error 42501). Never call signInWithPassword/signUp on the shared client.
 */
export function createIsolatedAuthClient(): SupabaseClient {
  const missing = getMissingSupabaseEnv();
  if (missing.length > 0) {
    const errorMsg = `Supabase is not configured. Missing environment variables: ${missing.join(', ')}`;
    console.error(`[db.createIsolatedAuthClient] ${errorMsg}`);
    throw new DbUnavailableError(errorMsg, 'SUPABASE_NOT_CONFIGURED');
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)!;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(supabaseUrl, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
