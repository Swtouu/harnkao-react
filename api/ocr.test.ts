import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { fakeSupabase } from './_lib/fakeSupabase'

const supabase = fakeSupabase()
vi.mock('./_lib/supabaseAdmin', () => ({ supabaseAdmin: vi.fn(() => supabase) }))
import { supabaseAdmin } from './_lib/supabaseAdmin'
import handler from './ocr'

beforeEach(() => {
  supabase._ocrCounts.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.OPENTYPHOON_API_KEY
})

function postForm(fields?: Record<string, string | Blob>, headers: Record<string, string> = { origin: 'https://harnkao.vercel.app' }): Request {
  const form = new FormData()
  if (fields) for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return new Request('https://harnkao.vercel.app/api/ocr', { method: 'POST', body: form, headers })
}

function withKey() {
  process.env.OPENTYPHOON_API_KEY = 'test-key'
}

describe('api/ocr — request validation', () => {
  it('rejects non-POST methods', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/ocr'))
    expect(res.status).toBe(405)
  })

  it('returns 503 when no API key is configured', async () => {
    const res = await handler(postForm({ file: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }))
    expect(res.status).toBe(503)
  })

  it('rejects a request with no same-host origin or referer', async () => {
    withKey()
    const res = await handler(postForm({ file: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }, {}))
    expect(res.status).toBe(403)
  })

  it('rejects a foreign origin', async () => {
    withKey()
    const res = await handler(postForm({ file: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }, { origin: 'https://evil.example' }))
    expect(res.status).toBe(403)
  })

  it('returns 503 when Supabase is not configured', async () => {
    withKey()
    vi.mocked(supabaseAdmin).mockReturnValueOnce(null)
    const res = await handler(postForm({ file: new File(['x'], 'r.jpg', { type: 'image/jpeg' }) }))
    expect(res.status).toBe(503)
  })

  it('returns 429 after 20 OCR requests from the same IP in the window', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ results: [{ success: true, message: { choices: [{ message: { content: 'ok' } }] } }] })
    })))
    const file = new File(['x'], 'r.jpg', { type: 'image/jpeg' })
    for (let i = 0; i < 20; i++) {
      expect((await handler(postForm({ file }, { origin: 'https://harnkao.vercel.app', 'x-forwarded-for': '1.2.3.4' }))).status).toBe(200)
    }
    const blocked = await handler(postForm({ file }, { origin: 'https://harnkao.vercel.app', 'x-forwarded-for': '1.2.3.4' }))
    expect(blocked.status).toBe(429)
  })

  it('rejects a request with no file field', async () => {
    withKey()
    const res = await handler(postForm({}))
    expect(res.status).toBe(400)
  })

  it('rejects a "file" field submitted as a plain text value, not a File', async () => {
    withKey()
    const res = await handler(postForm({ file: 'not-a-file' }))
    expect(res.status).toBe(400)
  })

  it('rejects a non-image file', async () => {
    withKey()
    const res = await handler(postForm({ file: new File(['x'], 'r.pdf', { type: 'application/pdf' }) }))
    expect(res.status).toBe(400)
  })

  it('rejects a file over the size cap', async () => {
    withKey()
    const big = new File([new Uint8Array(9 * 1024 * 1024)], 'r.jpg', { type: 'image/jpeg' })
    const res = await handler(postForm({ file: big }))
    expect(res.status).toBe(413)
  })

  it('rejects a body that is not valid multipart form data', async () => {
    withKey()
    const req = new Request('https://harnkao.vercel.app/api/ocr', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x', origin: 'https://harnkao.vercel.app' },
      body: 'garbage'
    })
    const res = await handler(req)
    expect(res.status).toBe(400)
  })
})

describe('api/ocr — upstream handling', () => {
  const file = () => new File(['x'], 'r.jpg', { type: 'image/jpeg' })

  it('returns the extracted text, unwrapping a JSON natural_text payload', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [{ success: true, message: { choices: [{ message: { content: JSON.stringify({ natural_text: 'Total 100.00' }) } }] } }]
      })
    })))
    const res = await handler(postForm({ file: file() }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Total 100.00' })
  })

  it('falls back to raw content when it is plain text, not JSON', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [{ success: true, message: { choices: [{ message: { content: 'Plain receipt text' } }] } }]
      })
    })))
    const res = await handler(postForm({ file: file() }))
    expect(await res.json()).toEqual({ text: 'Plain receipt text' })
  })

  it('joins multiple successful pages with a newline and skips failed pages', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [
          { success: true, message: { choices: [{ message: { content: 'page one' } }] } },
          { success: false, error: 'bad page' },
          { success: true, message: { choices: [{ message: { content: 'page two' } }] } }
        ]
      })
    })))
    const res = await handler(postForm({ file: file() }))
    expect(await res.json()).toEqual({ text: 'page one\npage two' })
  })

  it('returns 502 when no page succeeded', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ results: [{ success: false, error: 'bad' }] })
    })))
    const res = await handler(postForm({ file: file() }))
    expect(res.status).toBe(502)
  })

  it('returns 502 when the upstream is unreachable', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    const res = await handler(postForm({ file: file() }))
    expect(res.status).toBe(502)
  })

  it('returns 502 when the upstream responds with a non-OK status', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    const res = await handler(postForm({ file: file() }))
    expect(res.status).toBe(502)
  })

  it('returns 502 when the upstream response body is not valid JSON', async () => {
    withKey()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => { throw new Error('bad json') } })))
    const res = await handler(postForm({ file: file() }))
    expect(res.status).toBe(502)
  })

  it('sends the API key as a bearer token and forwards the file to the upstream', async () => {
    withKey()
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      json: async () => ({ results: [{ success: true, message: { choices: [{ message: { content: 'ok' } }] } }] })
    }))
    vi.stubGlobal('fetch', fetchSpy)
    await handler(postForm({ file: file() }))
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe('https://api.opentyphoon.ai/v1/ocr')
    expect(init?.headers).toEqual({ Authorization: 'Bearer test-key' })
    expect(init?.body).toBeInstanceOf(FormData)
  })
})
