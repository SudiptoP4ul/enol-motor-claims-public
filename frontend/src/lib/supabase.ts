import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False until .env.local has the Supabase values; the login page explains what to do. */
export const isSupabaseConfigured = Boolean(url && anonKey);

/**
 * The Supabase client is used ONLY for Google sign-in and session handling.
 * All claim data goes through our FastAPI backend.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true },
    })
  : null;
