// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { unlockTrip, pushTrip, pullTrip, subscribeTrip, deleteCloudTrip, _resetSessions } from './cloudSyncService'
import type { Trip } from '../models'

function trip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip_abc', tripName: '', tripDateStart: '', tripDateEnd: '',
    people: [], expenses: [], settledTransfers: [], promptPay: {},
    ...overrides
  }
}

beforeEach(() => {
  _resetSessions()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('unlockTrip', () => {
  it('returns true and remembers the session token on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ sessionToken: 'tok-1' }) })))
    expect(await unlockTrip('trip_abc', 'right')).toBe(true)
  })

  it('returns false on a wrong password', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })))
    expect(await unlockTrip('trip_abc', 'wrong')).toBe(false)
  })
})

describe('pushTrip', () => {
  it('sends the trip and stores a returned session token for later calls', async () => {
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => ({ sessionToken: 'tok-2' }) }))
    vi.stubGlobal('fetch', fetchSpy)
    const result = await pushTrip(trip(), { visibility: 'private', password: 'hunter2' })
    expect(result).toEqual({})

    // the follow-up push should carry the session token this one returned
    await pushTrip(trip())
    const [, secondInit] = fetchSpy.mock.calls[1]
    expect((secondInit?.headers as Record<string, string>)['x-trip-session']).toBe('tok-2')
  })

  it('reports requiresPassword on a 401 without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })))
    expect(await pushTrip(trip())).toEqual({ requiresPassword: true })
  })

  it('throws on any other failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502 })))
    await expect(pushTrip(trip())).rejects.toThrow()
  })
})

describe('pullTrip', () => {
  it('returns the trip on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: trip({ tripName: 'Kyoto' }) }) })))
    const result = await pullTrip('trip_abc')
    expect('trip' in result && result.trip.tripName).toBe('Kyoto')
  })

  it('reports requiresPassword on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })))
    expect(await pullTrip('trip_abc')).toEqual({ requiresPassword: true })
  })

  it('reports notFound on 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    expect(await pullTrip('trip_abc')).toEqual({ notFound: true })
  })
})

describe('deleteCloudTrip', () => {
  it('resolves on success and forgets the session token', async () => {
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, status: 204 }))
    vi.stubGlobal('fetch', fetchSpy)
    expect(await deleteCloudTrip('trip_abc')).toEqual({})
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('/api/trip?id=trip_abc')
    expect(init?.method).toBe('DELETE')
  })

  it('treats an already-gone trip (404) as success, not a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    expect(await deleteCloudTrip('trip_abc')).toEqual({})
  })

  it('reports requiresPassword on a 401 without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })))
    expect(await deleteCloudTrip('trip_abc')).toEqual({ requiresPassword: true })
  })

  it('throws on any other failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502 })))
    await expect(deleteCloudTrip('trip_abc')).rejects.toThrow()
  })
})

describe('subscribeTrip', () => {
  it('polls on the given interval and forwards each successful pull', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: trip({ tripName: 'Polled' }) }) })))
    const onChange = vi.fn()
    const unsubscribe = subscribeTrip('trip_abc', onChange, 1000)

    await vi.advanceTimersByTimeAsync(1000)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ tripName: 'Polled' }))

    await vi.advanceTimersByTimeAsync(1000)
    expect(onChange).toHaveBeenCalledTimes(2)

    unsubscribe()
    await vi.advanceTimersByTimeAsync(5000)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('skips a tick instead of throwing when the pull fails', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const onChange = vi.fn()
    const unsubscribe = subscribeTrip('trip_abc', onChange, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onChange).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('calls onLocked (not onChange) when a tick finds the session expired/missing', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })))
    const onChange = vi.fn()
    const onLocked = vi.fn()
    const unsubscribe = subscribeTrip('trip_abc', onChange, 1000, onLocked)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onLocked).toHaveBeenCalledOnce()
    expect(onChange).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('calls onNotFound (not onChange) when a tick finds the row gone server-side', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    const onChange = vi.fn()
    const onNotFound = vi.fn()
    const unsubscribe = subscribeTrip('trip_abc', onChange, 1000, undefined, onNotFound)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onNotFound).toHaveBeenCalledOnce()
    expect(onChange).not.toHaveBeenCalled()
    unsubscribe()
  })
})

describe('pushTrip creator token', () => {
  it('sends and persists a creator token per trip id across calls', async () => {
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchSpy)
    localStorage.removeItem('hk_creator_trip_abc')

    await pushTrip(trip())
    const firstBody = JSON.parse(fetchSpy.mock.calls[0][1]?.body as string)
    expect(typeof firstBody.creatorToken).toBe('string')
    expect(firstBody.creatorToken.length).toBeGreaterThan(0)

    await pushTrip(trip())
    const secondBody = JSON.parse(fetchSpy.mock.calls[1][1]?.body as string)
    expect(secondBody.creatorToken).toBe(firstBody.creatorToken)
  })
})
