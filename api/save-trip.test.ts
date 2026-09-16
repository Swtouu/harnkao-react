import { describe, it, expect, vi, afterEach } from 'vitest'
import handler from './save-trip'

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.JSONBIN_MASTER_KEY
})

function post(body: string): Request {
  return new Request('https://harnkao.vercel.app/api/save-trip', { method: 'POST', body })
}

describe('api/save-trip', () => {
  it('rejects non-POST methods', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/save-trip'))
    expect(res.status).toBe(405)
  })

  it('rejects invalid JSON', async () => {
    const res = await handler(post('{not json'))
    expect(res.status).toBe(400)
  })

  it('returns 503 when the server has no JSONBIN key configured', async () => {
    const res = await handler(post('{}'))
    expect(res.status).toBe(503)
  })

  it('saves the trip and returns its bin id', async () => {
    process.env.JSONBIN_MASTER_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ metadata: { id: 'bin123' } })
    })))
    const res = await handler(post(JSON.stringify({ people: ['A'] })))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: 'bin123' })
  })

  it('propagates an upstream failure', async () => {
    process.env.JSONBIN_MASTER_KEY = 'test-key'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    const res = await handler(post('{}'))
    expect(res.status).toBe(502)
  })
})
