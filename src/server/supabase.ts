import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY;

export let supabase: SupabaseClient | null = null;

if (supabaseUrl && supabaseKey) {
  try {
    supabase = createClient(supabaseUrl, supabaseKey);
    console.log('[Unimous] Supabase client initialized with provided credentials.');
  } catch (err) {
    console.warn('[Unimous] Failed to initialize Supabase client:', err);
  }
} else {
  console.log('[Unimous] Running with embedded database & auth engine (Supabase keys can be supplied via .env).');
}

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}
