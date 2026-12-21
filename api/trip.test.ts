import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeSupabase } from './_lib/fakeSupabase'

const supabase = fakeSupabase()
vi.mock('./_lib/supabaseAdmin', () => ({ supabaseAdmin: vi.fn(() => supabase) }))
import { supabaseAdmin } from './_lib/supabaseAdmin'
import handler from './trip'

function get(id?: string, sessionToken?: string): Request {
  const url = id ? `https://harnkao.vercel.app/api/trip?id=${id}` : 'https://harnkao.vercel.app/api/trip'
  return new Request(url, { headers: sessionToken ? { 'x-trip-session': sessionToken } : {} })
}

function post(body: unknown, sessionToken?: string): Request {
  return new Request('https://harnkao.vercel.app/api/trip', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(sessionToken ? { 'x-trip-session': sessionToken } : {}) },
    body: JSON.stringify(body)
  })
}

function del(id?: string, sessionToken?: string): Request {
  const url = id ? `https://harnkao.vercel.app/api/trip?id=${id}` : 'https://harnkao.vercel.app/api/trip'
  return new Request(url, { method: 'DELETE', headers: sessionToken ? { 'x-trip-session': sessionToken } : {} })
}

beforeEach(() => {
  supabase._tables.trips.clear()
  supabase._tables.trip_sessions.clear()
})

describe('api/trip — method guard', () => {
  it('rejects methods other than GET/POST/DELETE', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/trip', { method: 'PUT' }))
    expect(res.status).toBe(405)
  })

  it('returns 503 when Supabase is not configured', async () => {
    vi.mocked(supabaseAdmin).mockReturnValueOnce(null)
    const res = await handler(get('trip_pub'))
    expect(res.status).toBe(503)
  })
})

describe('api/trip — GET', () => {
  it('requires an id', async () => {
    const res = await handler(get())
    expect(res.status).toBe(400)
  })

  it('404s for an unknown trip', async () => {
    const res = await handler(get('nope'))
    expect(res.status).toBe(404)
  })

  it('returns a public trip with no session needed', async () => {
    supabase._tables.trips.set('trip_pub', { id: 'trip_pub', data: { tripName: 'Osaka' }, visibility: 'public', password_hash: null })
    const res = await handler(get('trip_pub'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { tripName: 'Osaka' } })
  })

  it('401s a private trip with no session', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', data: {}, visibility: 'private', password_hash: 'x' })
    const res = await handler(get('trip_priv'))
    expect(res.status).toBe(401)
  })

  it('200s a private trip with a valid session', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', data: { tripName: 'Secret' }, visibility: 'private', password_hash: 'x' })
    const { mintSession } = await import('./_lib/tripSession')
    const token = await mintSession(supabase as never, 'trip_priv')
    const res = await handler(get('trip_priv', token))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { tripName: 'Secret' } })
  })
})

describe('api/trip — POST', () => {
  it('rejects invalid JSON', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/trip', { method: 'POST', body: '{bad' }))
    expect(res.status).toBe(400)
  })

  it('requires id and data', async () => {
    const res = await handler(post({ id: 'trip_x' }))
    expect(res.status).toBe(400)
  })

  it('creates a new public trip with no session token in the response', async () => {
    const res = await handler(post({ id: 'trip_new', data: { tripName: 'A' } }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({})
    expect(supabase._tables.trips.get('trip_new')).toMatchObject({ visibility: 'public', password_hash: null })
  })

  it('rejects going private without a password', async () => {
    const res = await handler(post({ id: 'trip_new', data: {}, visibility: 'private' }))
    expect(res.status).toBe(400)
  })

  it('going private for the first time needs no prior session, and returns one to use next', async () => {
    const res = await handler(post({ id: 'trip_new', data: { tripName: 'A' }, visibility: 'private', password: 'hunter22' }))
    expect(res.status).toBe(200)
    const { sessionToken } = await res.json()
    expect(typeof sessionToken).toBe('string')
    expect(supabase._tables.trips.get('trip_new')).toMatchObject({ visibility: 'private' })
  })

  it('rejects privatizing an existing public trip without the creator token', async () => {
    await handler(post({ id: 'trip_pub', data: { tripName: 'A' }, creatorToken: 'secret' }))
    const res = await handler(post({ id: 'trip_pub', data: {}, visibility: 'private', password: 'hunter22' }))
    expect(res.status).toBe(401)
    expect(supabase._tables.trips.get('trip_pub')).toMatchObject({ visibility: 'public' })
  })

  it('allows privatizing an existing public trip with the correct creator token', async () => {
    await handler(post({ id: 'trip_pub', data: { tripName: 'A' }, creatorToken: 'secret' }))
    const res = await handler(post({ id: 'trip_pub', data: {}, visibility: 'private', password: 'hunter22', creatorToken: 'secret' }))
    expect(res.status).toBe(200)
    expect(supabase._tables.trips.get('trip_pub')).toMatchObject({ visibility: 'private' })
  })

  it('allows privatizing a public trip that has no creator token on record', async () => {
    await handler(post({ id: 'trip_pub', data: { tripName: 'A' } }))
    const res = await handler(post({ id: 'trip_pub', data: {}, visibility: 'private', password: 'hunter22' }))
    expect(res.status).toBe(200)
  })

  it('rejects editing an already-private trip without the session token', async () => {
    await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const res = await handler(post({ id: 'trip_new', data: { tripName: 'edited' } }))
    expect(res.status).toBe(401)
  })

  it('allows editing a private trip with a valid session token, keeping the same password', async () => {
    const first = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken } = await first.json()
    const res = await handler(post({ id: 'trip_new', data: { tripName: 'edited' } }, sessionToken))
    expect(res.status).toBe(200)
    expect((supabase._tables.trips.get('trip_new') as { data: unknown }).data).toEqual({ tripName: 'edited' })
  })

  it('going back to public clears the password hash', async () => {
    const first = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken } = await first.json()
    await handler(post({ id: 'trip_new', data: {}, visibility: 'public' }, sessionToken))
    expect(supabase._tables.trips.get('trip_new')).toMatchObject({ visibility: 'public', password_hash: null })
  })

  it('does not mint a new session token on an edit that leaves the password unchanged', async () => {
    const first = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken } = await first.json()
    const res = await handler(post({ id: 'trip_new', data: { tripName: 'edited' } }, sessionToken))
    expect(await res.json()).toEqual({})
  })

  it('changing the password revokes sessions minted under the old one', async () => {
    const first = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken: oldToken } = await first.json()

    await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'newpass1' }, oldToken))

    const res = await handler(get('trip_new', oldToken))
    expect(res.status).toBe(401)
  })

  it('going back to public also revokes sessions minted while private', async () => {
    const first = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken } = await first.json()
    await handler(post({ id: 'trip_new', data: {}, visibility: 'public' }, sessionToken))

    await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'different' }))
    const res = await handler(get('trip_new', sessionToken))
    expect(res.status).toBe(401)
  })
})

describe('api/trip — DELETE', () => {
  it('requires an id', async () => {
    const res = await handler(del())
    expect(res.status).toBe(400)
  })

  it('404s for an unknown trip', async () => {
    const res = await handler(del('nope'))
    expect(res.status).toBe(404)
  })

  it('deletes a public trip with no creator token on record', async () => {
    supabase._tables.trips.set('trip_pub', { id: 'trip_pub', data: {}, visibility: 'public', password_hash: null, creator_token_hash: null })
    const res = await handler(del('trip_pub'))
    expect(res.status).toBe(204)
    expect(supabase._tables.trips.has('trip_pub')).toBe(false)
  })

  it('403s a public trip delete without the creator token', async () => {
    await handler(post({ id: 'trip_pub', data: { tripName: 'A' }, creatorToken: 'secret' }))
    const res = await handler(del('trip_pub'))
    expect(res.status).toBe(403)
    expect(supabase._tables.trips.has('trip_pub')).toBe(true)
  })

  it('deletes a public trip when the creator token matches', async () => {
    await handler(post({ id: 'trip_pub', data: { tripName: 'A' }, creatorToken: 'secret' }))
    const res = await handler(new Request('https://harnkao.vercel.app/api/trip?id=trip_pub', {
      method: 'DELETE',
      headers: { 'x-trip-creator': 'secret' }
    }))
    expect(res.status).toBe(204)
    expect(supabase._tables.trips.has('trip_pub')).toBe(false)
  })

  it('rejects a new private-trip password shorter than 8 characters', async () => {
    const res = await handler(post({ id: 'trip_new', data: {}, visibility: 'private', password: 'short' }))
    expect(res.status).toBe(400)
    expect(supabase._tables.trips.has('trip_new')).toBe(false)
  })

  it('401s a private trip with no session', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', data: {}, visibility: 'private', password_hash: 'x' })
    const res = await handler(del('trip_priv'))
    expect(res.status).toBe(401)
    expect(supabase._tables.trips.has('trip_priv')).toBe(true)
  })

  it('deletes a private trip with a valid session, and revokes its sessions', async () => {
    const first = await handler(post({ id: 'trip_priv', data: {}, visibility: 'private', password: 'hunter22' }))
    const { sessionToken } = await first.json()
    const res = await handler(del('trip_priv', sessionToken))
    expect(res.status).toBe(204)
    expect(supabase._tables.trips.has('trip_priv')).toBe(false)
    expect(supabase._tables.trip_sessions.size).toBe(0)
  })
})
