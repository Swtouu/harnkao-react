import { supabaseAdmin } from './_lib/supabaseAdmin'
import { verifySession, mintSession, revokeSessions } from './_lib/tripSession'
import { hashPassword } from './_lib/passwordHash'
import { hashCreatorToken, verifyCreatorToken } from './_lib/creatorToken'
import { deleteTripReceipts } from './_lib/receiptStorage'

export const config = { runtime: 'edge' }

interface TripRow {
  id: string
  data: unknown
  visibility: 'public' | 'private'
  password_hash: string | null
  creator_token_hash: string | null
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
    return new Response('Method not allowed', { status: 405 })
  }

  const supabase = supabaseAdmin()
  if (!supabase) return new Response('Service unavailable', { status: 503 })

  const sessionToken = req.headers.get('x-trip-session')

  if (req.method === 'GET') {
    const id = new URL(req.url).searchParams.get('id')
    if (!id) return new Response('id required', { status: 400 })

    const { data: row } = await supabase
      .from('trips')
      .select('id, data, visibility, password_hash')
      .eq('id', id)
      .maybeSingle<TripRow>()
    if (!row) return new Response('Not found', { status: 404 })

    if (row.visibility === 'private' && !(await verifySession(supabase, id, sessionToken))) {
      return new Response('Password required', { status: 401 })
    }

    return new Response(JSON.stringify({ data: row.data }), {
      headers: { 'content-type': 'application/json' }
    })
  }

  if (req.method === 'DELETE') {
    const id = new URL(req.url).searchParams.get('id')
    if (!id) return new Response('id required', { status: 400 })

    const { data: row } = await supabase
      .from('trips')
      .select('id, data, visibility, password_hash, creator_token_hash')
      .eq('id', id)
      .maybeSingle<TripRow>()
    if (!row) return new Response('Not found', { status: 404 })

    if (row.visibility === 'private' && !(await verifySession(supabase, id, sessionToken))) {
      return new Response('Password required', { status: 401 })
    }
    // public trips stay editable by anyone with the link, but only the creating
    // device's token can delete the cloud row — a share-link holder must not wipe it
    if (row.visibility === 'public' && row.creator_token_hash) {
      const creatorToken = req.headers.get('x-trip-creator')
      if (!creatorToken || !(await verifyCreatorToken(creatorToken, row.creator_token_hash))) {
        return new Response('Creator token required to delete this trip', { status: 403 })
      }
    }

    await deleteTripReceipts(supabase, id)
    await supabase.from('trips').delete().eq('id', id)
    await revokeSessions(supabase, id)
    return new Response(null, { status: 204 })
  }

  // POST — upsert, optionally changing visibility/password in the same call
  let body: { id?: string; data?: unknown; visibility?: 'public' | 'private'; password?: string; creatorToken?: string }
  try {
    body = await req.json()
  } catch {
    return new Response('Invalid JSON', { status: 400 })
  }
  if (!body.id || body.data === undefined) return new Response('id and data required', { status: 400 })

  const { data: existing } = await supabase
    .from('trips')
    .select('visibility, password_hash, creator_token_hash')
    .eq('id', body.id)
    .maybeSingle<Pick<TripRow, 'visibility' | 'password_hash' | 'creator_token_hash'>>()

  if (existing?.visibility === 'private' && !(await verifySession(supabase, body.id, sessionToken))) {
    return new Response('Password required', { status: 401 })
  }

  const visibility = body.visibility ?? existing?.visibility ?? 'public'

  // privatizing a trip that's already public is the one action open to anyone who merely
  // knows the id — gate it on the token minted by whichever device first pushed this trip
  if (existing?.visibility === 'public' && visibility === 'private' && existing.creator_token_hash) {
    if (!body.creatorToken || !(await verifyCreatorToken(body.creatorToken, existing.creator_token_hash))) {
      return new Response('Creator token required to make this trip private', { status: 401 })
    }
  }
  if (body.password && body.password.length < 8) {
    return new Response('password must be at least 8 characters', { status: 400 })
  }

  const passwordHash =
    visibility === 'public' ? null :
    body.password ? await hashPassword(body.password) :
    existing?.password_hash ?? null

  if (visibility === 'private' && !passwordHash) {
    return new Response('password required to make a trip private', { status: 400 })
  }

  // bound to whichever device's token arrived on the very first push — never overwritten after
  const creatorTokenHash = existing
    ? existing.creator_token_hash
    : body.creatorToken ? await hashCreatorToken(body.creatorToken) : null

  const { error } = await supabase.from('trips').upsert({
    id: body.id,
    data: body.data,
    visibility,
    password_hash: passwordHash,
    creator_token_hash: creatorTokenHash,
    updated_at: new Date().toISOString()
  })
  if (error) return new Response('Could not save trip', { status: 502 })

  // a session minted under the old password must stop working the moment it changes —
  // revoke everything and mint fresh only then; otherwise the caller already has one
  const hashChanged = passwordHash !== (existing?.password_hash ?? null)
  if (hashChanged) {
    await revokeSessions(supabase, body.id)
    if (visibility === 'private') {
      const newSessionToken = await mintSession(supabase, body.id)
      return new Response(JSON.stringify({ sessionToken: newSessionToken }), {
        headers: { 'content-type': 'application/json' }
      })
    }
  }
  return new Response(JSON.stringify({}), { headers: { 'content-type': 'application/json' } })
}
