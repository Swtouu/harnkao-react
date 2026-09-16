import { toBase64Url } from './base64url'
import type { supabaseAdmin } from './supabaseAdmin'

// matches supabaseAdmin()'s inferred type, not the library's `SupabaseClient` — that
// default pins SchemaName to "public", which our runtime schema string can't satisfy
type SupabaseClient = NonNullable<ReturnType<typeof supabaseAdmin>>

const SESSION_TTL_MS = 24 * 60 * 60 * 1000

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('')
}

// Stores only the token's hash — a DB read doesn't hand out a usable session. Also
// opportunistically prunes this trip's expired sessions, since nothing else ever does.
export async function mintSession(supabase: SupabaseClient, tripId: string): Promise<string> {
  await supabase.from('trip_sessions').delete().eq('trip_id', tripId).lt('expires_at', new Date().toISOString())

  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
  const tokenHash = await sha256Hex(token)
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  await supabase.from('trip_sessions').upsert({ token_hash: tokenHash, trip_id: tripId, expires_at: expiresAt })
  return token
}

export async function verifySession(supabase: SupabaseClient, tripId: string, token: string | null): Promise<boolean> {
  if (!token) return false
  const tokenHash = await sha256Hex(token)
  const { data } = await supabase
    .from('trip_sessions')
    .select('expires_at')
    .eq('token_hash', tokenHash)
    .eq('trip_id', tripId)
    .maybeSingle<{ expires_at: string }>()
  if (!data) return false
  return new Date(data.expires_at).getTime() > Date.now()
}

// Call whenever a private trip's password changes (or it goes back to public) — a
// session minted under the old password must not keep working after that.
export async function revokeSessions(supabase: SupabaseClient, tripId: string): Promise<void> {
  await supabase.from('trip_sessions').delete().eq('trip_id', tripId)
}
