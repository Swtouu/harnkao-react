import { supabaseAdmin } from './_lib/supabaseAdmin'
import { verifyPassword } from './_lib/passwordHash'
import { mintSession } from './_lib/tripSession'

export const config = { runtime: 'edge' }

const MAX_ATTEMPTS = 5
const LOCK_MS = 5 * 60 * 1000

interface TripRow {
  visibility: 'public' | 'private'
  password_hash: string | null
  failed_attempts: number | null
  locked_until: string | null
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const supabase = supabaseAdmin()
  if (!supabase) return new Response('Service unavailable', { status: 503 })

  let body: { id?: string; password?: string }
  try {
    body = await req.json()
  } catch {
    return new Response('Invalid JSON', { status: 400 })
  }
  if (!body.id || !body.password) return new Response('id and password required', { status: 400 })

  const { data: row } = await supabase
    .from('trips')
    .select('visibility, password_hash, failed_attempts, locked_until')
    .eq('id', body.id)
    .maybeSingle<TripRow>()
  if (!row) return new Response('Not found', { status: 404 })
  if (row.visibility !== 'private' || !row.password_hash) {
    return new Response('Trip is not password-protected', { status: 400 })
  }
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    return new Response('Too many attempts — try again later', { status: 429 })
  }

  if (!(await verifyPassword(body.password, row.password_hash))) {
    // a single atomic UPDATE, not read-then-write — see bump_failed_attempts in schema.sql
    await supabase.rpc('bump_failed_attempts', { p_id: body.id, p_max_attempts: MAX_ATTEMPTS, p_lock_ms: LOCK_MS }).single()
    return new Response('Incorrect password', { status: 401 })
  }

  await supabase.from('trips').update({ failed_attempts: 0, locked_until: null }).eq('id', body.id)
  const sessionToken = await mintSession(supabase, body.id)
  return new Response(JSON.stringify({ sessionToken }), {
    headers: { 'content-type': 'application/json' }
  })
}
