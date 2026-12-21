import { describe, it, expect, vi, afterEach } from 'vitest'
import handler from './shorten'

function post(body: unknown): Request {
  return new Request('https://harnkao.vercel.app/api/shorten', {
    method: 'POST',
    body: JSON.stringify(body)
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.SHORTEN_ALLOWED_HOSTS
})

describe('api/shorten', () => {
  it('rejects non-POST methods', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/shorten'))
    expect(res.status).toBe(405)
  })

  it('rejects invalid JSON', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/shorten', { method: 'POST', body: '{not json' }))
    expect(res.status).toBe(400)
  })

  it('rejects a missing url', async () => {
    const res = await handler(post({}))
    expect(res.status).toBe(400)
  })

  it('rejects a non-https url', async () => {
    const res = await handler(post({ url: 'http://harnkao.vercel.app/?d=x' }))
    expect(res.status).toBe(400)
  })

  it('rejects a url on a different host (open-proxy guard)', async () => {
    const res = await handler(post({ url: 'https://evil.example/?d=x' }))
    expect(res.status).toBe(400)
  })

  it('rejects a url on the right host with neither d nor t param', async () => {
    const res = await handler(post({ url: 'https://harnkao.vercel.app/' }))
    expect(res.status).toBe(400)
  })

  it('returns the shortened url on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => 'https://tinyurl.com/abc123' })))
    const res = await handler(post({ url: 'https://harnkao.vercel.app/?d=x' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ short: 'https://tinyurl.com/abc123' })
  })

  it('accepts a host listed in SHORTEN_ALLOWED_HOSTS', async () => {
    process.env.SHORTEN_ALLOWED_HOSTS = 'harnkao.vercel.app,trips.example.com'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => 'https://tinyurl.com/abc123' })))
    const res = await handler(post({ url: 'https://trips.example.com/?t=trip_abc' }))
    expect(res.status).toBe(200)
  })

  it('accepts a private trip link (t param) in place of d', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => 'https://tinyurl.com/abc123' })))
    const res = await handler(post({ url: 'https://harnkao.vercel.app/?t=trip_abc' }))
    expect(res.status).toBe(200)
  })

  it('treats a TinyURL error body (HTTP 200, body "Error") as a failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => 'Error' })))
    const res = await handler(post({ url: 'https://harnkao.vercel.app/?d=x' }))
    expect(res.status).toBe(502)
  })

  it('propagates an upstream HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    const res = await handler(post({ url: 'https://harnkao.vercel.app/?d=x' }))
    expect(res.status).toBe(502)
  })
})
