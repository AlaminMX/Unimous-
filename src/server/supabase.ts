import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  const missing: string[] = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL (or VITE_SUPABASE_URL)');
  if (!serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  const errorMessage = `[Fatal Error] Missing required Supabase server configuration: ${missing.join(', ')}. The backend requires SUPABASE_SERVICE_ROLE_KEY to authenticate and manage data securely.`;
  console.error(errorMessage);
  throw new Error(errorMessage);
}

// Service role client: bypasses RLS and verifies auth tokens server-side.
// NEVER expose this client or its key to the browser.
export const supabase: SupabaseClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

export function isSupabaseConfigured(): boolean {
  return true;
}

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
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || serviceRoleKey!;
  return createClient(supabaseUrl!, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
    }
                      
