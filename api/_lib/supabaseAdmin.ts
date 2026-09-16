import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Server-only service-role client — bypasses RLS, so the browser must never receive this key.
// A function, not a top-level const, so a missing env var 503s per request instead of crashing on import.
export function supabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}
