import { createClient } from '@supabase/supabase-js'

// Server-only service-role client — bypasses RLS, so the browser must never receive this key.
// A function, not a top-level const, so a missing env var 503s per request instead of crashing on import.
export function supabaseAdmin() {
  // return type left inferred — `SupabaseClient` pins SchemaName to "public", which a runtime schema string can't satisfy
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  // preview/development share prod's Supabase project under a separate `dev` schema
  const schema = process.env.SUPABASE_SCHEMA || 'public'
  return createClient(url, key, { auth: { persistSession: false }, db: { schema } })
}
