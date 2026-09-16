import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('@vercel/edge-config', () => ({ get: vi.fn() }))
import { get } from '@vercel/edge-config'
import handler from './flags'

afterEach(() => {
  vi.mocked(get).mockReset()
})

describe('api/flags', () => {
  it('rejects non-GET methods', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/flags', { method: 'POST' }))
    expect(res.status).toBe(405)
  })

  it('returns cloudSyncEnabled: true when the Edge Config key is exactly true', async () => {
    vi.mocked(get).mockResolvedValue(true)
    const res = await handler(new Request('https://harnkao.vercel.app/api/flags'))
    expect(await res.json()).toEqual({ cloudSyncEnabled: true })
  })

  it('returns false for any non-true value (unset, false, or a stray string)', async () => {
    vi.mocked(get).mockResolvedValue(undefined)
    let res = await handler(new Request('https://harnkao.vercel.app/api/flags'))
    expect(await res.json()).toEqual({ cloudSyncEnabled: false })

    vi.mocked(get).mockResolvedValue('yes')
    res = await handler(new Request('https://harnkao.vercel.app/api/flags'))
    expect(await res.json()).toEqual({ cloudSyncEnabled: false })
  })

  it('fails safe to false when Edge Config is not linked (get() throws)', async () => {
    vi.mocked(get).mockRejectedValue(new Error('No connection string provided'))
    const res = await handler(new Request('https://harnkao.vercel.app/api/flags'))
    expect(await res.json()).toEqual({ cloudSyncEnabled: false })
  })

  it('never lets the response be cached', async () => {
    vi.mocked(get).mockResolvedValue(true)
    const res = await handler(new Request('https://harnkao.vercel.app/api/flags'))
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  describe('key selection by environment', () => {
    const originalVercelEnv = process.env.VERCEL_ENV

    afterEach(() => {
      process.env.VERCEL_ENV = originalVercelEnv
    })

    it('reads cloud_sync_enabled in production', async () => {
      process.env.VERCEL_ENV = 'production'
      vi.mocked(get).mockResolvedValue(true)
      await handler(new Request('https://harnkao.vercel.app/api/flags'))
      expect(get).toHaveBeenCalledWith('cloud_sync_enabled')
    })

    it('reads cloud_sync_enabled_dev outside production', async () => {
      process.env.VERCEL_ENV = 'preview'
      vi.mocked(get).mockResolvedValue(true)
      await handler(new Request('https://harnkao.vercel.app/api/flags'))
      expect(get).toHaveBeenCalledWith('cloud_sync_enabled_dev')
    })
  })
})
