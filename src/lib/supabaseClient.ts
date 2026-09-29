import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Reads Vite client env vars if provided by the user
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export let supabaseClient: SupabaseClient | null = null;

if (supabaseUrl && supabaseAnonKey) {
  try {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey);
    console.log('[Unimous Client] Supabase client initialized with environment keys.');
  } catch (err) {
    console.warn('[Unimous Client] Could not initialize Supabase client:', err);
  }
}

export function hasSupabaseConfig(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey && supabaseClient);
}
