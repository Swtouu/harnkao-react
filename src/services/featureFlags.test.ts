// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { isCloudSyncEnabled, useCloudSyncEnabled, _resetFlagCache } from './featureFlags'

afterEach(() => {
  vi.unstubAllGlobals()
  _resetFlagCache()
})

describe('isCloudSyncEnabled', () => {
  it('resolves true when the endpoint reports the flag on', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ cloudSyncEnabled: true }) })))
    expect(await isCloudSyncEnabled()).toBe(true)
  })

  it('resolves false when the endpoint reports the flag off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ cloudSyncEnabled: false }) })))
    expect(await isCloudSyncEnabled()).toBe(false)
  })

  it('fails safe to false on a non-OK response or a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    expect(await isCloudSyncEnabled()).toBe(false)

    _resetFlagCache()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await isCloudSyncEnabled()).toBe(false)
  })

  it('only fetches once per cache lifetime', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ cloudSyncEnabled: true }) }))
    vi.stubGlobal('fetch', fetchSpy)
    await isCloudSyncEnabled()
    await isCloudSyncEnabled()
    expect(fetchSpy).toHaveBeenCalledOnce()
  })
})

describe('useCloudSyncEnabled', () => {
  it('starts false and updates once the flag resolves true', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ cloudSyncEnabled: true }) })))
    const { result } = renderHook(() => useCloudSyncEnabled())
    expect(result.current).toBe(false)
    await waitFor(() => expect(result.current).toBe(true))
  })
})
