import { describe, it, expect } from 'vitest'
import { mintSession, verifySession, revokeSessions } from './tripSession'
import { fakeSupabase } from './fakeSupabase'

describe('mintSession / verifySession', () => {
  it('a freshly minted token verifies for the same trip', async () => {
    const supabase = fakeSupabase() as never
    const token = await mintSession(supabase, 'trip_abc')
    expect(await verifySession(supabase, 'trip_abc', token)).toBe(true)
  })

  it('rejects a token for a different trip id', async () => {
    const supabase = fakeSupabase() as never
    const token = await mintSession(supabase, 'trip_abc')
    expect(await verifySession(supabase, 'trip_other', token)).toBe(false)
  })

  it('rejects null/missing tokens without querying', async () => {
    const supabase = fakeSupabase() as never
    expect(await verifySession(supabase, 'trip_abc', null)).toBe(false)
  })

  it('rejects an unknown token', async () => {
    const supabase = fakeSupabase() as never
    expect(await verifySession(supabase, 'trip_abc', 'made-up-token')).toBe(false)
  })

  it('rejects an expired session', async () => {
    const supabase = fakeSupabase()
    const token = await mintSession(supabase as never, 'trip_abc')
    // back-date the stored expiry instead of waiting 24h
    for (const row of supabase._tables.trip_sessions.values()) row.expires_at = new Date(Date.now() - 1000).toISOString()
    expect(await verifySession(supabase as never, 'trip_abc', token)).toBe(false)
  })

  it('prunes this trip\'s already-expired sessions when minting a new one', async () => {
    const supabase = fakeSupabase()
    const staleToken = await mintSession(supabase as never, 'trip_abc')
    for (const row of supabase._tables.trip_sessions.values()) row.expires_at = new Date(Date.now() - 1000).toISOString()

    await mintSession(supabase as never, 'trip_abc')
    expect(await verifySession(supabase as never, 'trip_abc', staleToken)).toBe(false)
    expect(supabase._tables.trip_sessions.size).toBe(1)
  })
})

describe('revokeSessions', () => {
  it('invalidates every session for the trip, but not other trips\'', async () => {
    const supabase = fakeSupabase()
    const tokenA = await mintSession(supabase as never, 'trip_a')
    const tokenB = await mintSession(supabase as never, 'trip_b')

    await revokeSessions(supabase as never, 'trip_a')

    expect(await verifySession(supabase as never, 'trip_a', tokenA)).toBe(false)
    expect(await verifySession(supabase as never, 'trip_b', tokenB)).toBe(true)
  })
})
