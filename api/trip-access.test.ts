import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeSupabase } from './_lib/fakeSupabase'

const supabase = fakeSupabase()
vi.mock('./_lib/supabaseAdmin', () => ({ supabaseAdmin: vi.fn(() => supabase) }))
import { supabaseAdmin } from './_lib/supabaseAdmin'
import handler from './trip-access'
import { hashPassword } from './_lib/passwordHash'

function post(body: unknown): Request {
  return new Request('https://harnkao.vercel.app/api/trip-access', {
    method: 'POST',
    body: JSON.stringify(body)
  })
}

beforeEach(() => {
  supabase._tables.trips.clear()
  supabase._tables.trip_sessions.clear()
})

describe('api/trip-access', () => {
  it('rejects non-POST methods', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/trip-access'))
    expect(res.status).toBe(405)
  })

  it('returns 503 when Supabase is not configured', async () => {
    vi.mocked(supabaseAdmin).mockReturnValueOnce(null)
    const res = await handler(post({ id: 'trip_x', password: 'p' }))
    expect(res.status).toBe(503)
  })

  it('rejects invalid JSON', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/trip-access', { method: 'POST', body: '{bad' }))
    expect(res.status).toBe(400)
  })

  it('requires id and password', async () => {
    expect((await handler(post({ id: 'trip_x' }))).status).toBe(400)
    expect((await handler(post({ password: 'p' }))).status).toBe(400)
  })

  it('404s an unknown trip', async () => {
    const res = await handler(post({ id: 'nope', password: 'p' }))
    expect(res.status).toBe(404)
  })

  it('rejects a public trip (nothing to unlock)', async () => {
    supabase._tables.trips.set('trip_pub', { id: 'trip_pub', visibility: 'public', password_hash: null })
    const res = await handler(post({ id: 'trip_pub', password: 'p' }))
    expect(res.status).toBe(400)
  })

  it('401s the wrong password', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', visibility: 'private', password_hash: await hashPassword('right') })
    const res = await handler(post({ id: 'trip_priv', password: 'wrong' }))
    expect(res.status).toBe(401)
  })

  it('returns a session token for the correct password', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', visibility: 'private', password_hash: await hashPassword('right') })
    const res = await handler(post({ id: 'trip_priv', password: 'right' }))
    expect(res.status).toBe(200)
    const { sessionToken } = await res.json()
    expect(typeof sessionToken).toBe('string')
  })

  it('resets the failed-attempt counter on a correct password', async () => {
    supabase._tables.trips.set('trip_priv', { id: 'trip_priv', visibility: 'private', password_hash: await hashPassword('right'), failed_attempts: 3 })
    await handler(post({ id: 'trip_priv', password: 'right' }))
    expect(supabase._tables.trips.get('trip_priv')).toMatchObject({ failed_attempts: 0, locked_until: null })
  })

  describe('rate limiting', () => {
    beforeEach(() => {
      supabase._tables.trips.set('trip_priv', { id: 'trip_priv', visibility: 'private', password_hash: 'unreachable', failed_attempts: 0, locked_until: null })
    })

    it('locks out after 5 wrong attempts and 429s further attempts, even with the right password', async () => {
      for (let i = 0; i < 5; i++) {
        expect((await handler(post({ id: 'trip_priv', password: 'wrong' }))).status).toBe(401)
      }
      expect(supabase._tables.trips.get('trip_priv')).toMatchObject({ failed_attempts: 0 })

      const locked = await handler(post({ id: 'trip_priv', password: 'wrong' }))
      expect(locked.status).toBe(429)
    })

    it('does not lock out before the 5th wrong attempt', async () => {
      for (let i = 0; i < 4; i++) {
        expect((await handler(post({ id: 'trip_priv', password: 'wrong' }))).status).toBe(401)
      }
      expect(supabase._tables.trips.get('trip_priv')).toMatchObject({ failed_attempts: 4, locked_until: null })
    })
  })
})
