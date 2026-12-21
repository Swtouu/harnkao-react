import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeSupabase } from './_lib/fakeSupabase'

const supabase = fakeSupabase()
vi.mock('./_lib/supabaseAdmin', () => ({ supabaseAdmin: vi.fn(() => supabase) }))
import { supabaseAdmin } from './_lib/supabaseAdmin'
import { mintSession } from './_lib/tripSession'
import handler from './receipt'

function upload(tripId: string, file: File | null, sessionToken?: string): Request {
  const form = new FormData()
  form.append('tripId', tripId)
  if (file) form.append('file', file)
  return new Request('https://harnkao.vercel.app/api/receipt', {
    method: 'POST',
    headers: sessionToken ? { 'x-trip-session': sessionToken } : {},
    body: form
  })
}

function download(tripId: string, path: string, sessionToken?: string): Request {
  const url = `https://harnkao.vercel.app/api/receipt?tripId=${encodeURIComponent(tripId)}&path=${encodeURIComponent(path)}`
  return new Request(url, { headers: sessionToken ? { 'x-trip-session': sessionToken } : {} })
}

function imageFile(bytes = 10): File {
  return new File([new Uint8Array(bytes)], 'receipt.jpg', { type: 'image/jpeg' })
}

beforeEach(() => {
  supabase._tables.trips.clear()
  supabase._tables.trip_sessions.clear()
})

describe('api/receipt — method guard', () => {
  it('rejects methods other than GET/POST/DELETE', async () => {
    const res = await handler(new Request('https://harnkao.vercel.app/api/receipt', { method: 'PUT' }))
    expect(res.status).toBe(405)
  })

  it('returns 503 when Supabase is not configured', async () => {
    vi.mocked(supabaseAdmin).mockReturnValueOnce(null)
    const res = await handler(upload('trip1', imageFile()))
    expect(res.status).toBe(503)
  })
})

describe('api/receipt — POST (upload)', () => {
  it('400s with no tripId or no file', async () => {
    expect((await handler(upload('', imageFile()))).status).toBe(400)
    expect((await handler(upload('trip1', null))).status).toBe(400)
  })

  it('400s on a non-image file', async () => {
    const file = new File(['x'], 'a.txt', { type: 'text/plain' })
    const res = await handler(upload('trip1', file))
    expect(res.status).toBe(400)
  })

  it('413s on a file over the size limit', async () => {
    const res = await handler(upload('trip1', imageFile(9 * 1024 * 1024)))
    expect(res.status).toBe(413)
  })

  it('404s for an unknown trip', async () => {
    const res = await handler(upload('nope', imageFile()))
    expect(res.status).toBe(404)
  })

  it('uploads for a public trip with no session, returning a path scoped to the trip', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'public' })
    const res = await handler(upload('trip1', imageFile()))
    expect(res.status).toBe(200)
    const { path } = await res.json()
    expect(path.startsWith('trip1/')).toBe(true)
  })

  it('401s for a private trip with no session', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'private' })
    const res = await handler(upload('trip1', imageFile()))
    expect(res.status).toBe(401)
  })

  it('uploads for a private trip with a valid session', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'private' })
    const token = await mintSession(supabase as never, 'trip1')
    const res = await handler(upload('trip1', imageFile(), token))
    expect(res.status).toBe(200)
  })
})

describe('api/receipt — GET (signed url)', () => {
  it('400s with no tripId or no path', async () => {
    expect((await handler(download('', 'trip1/x.jpg'))).status).toBe(400)
    expect((await handler(download('trip1', ''))).status).toBe(400)
  })

  it('404s for an unknown trip', async () => {
    const res = await handler(download('nope', 'nope/x.jpg'))
    expect(res.status).toBe(404)
  })

  it('400s when the path does not belong to the given trip', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'public' })
    const res = await handler(download('trip1', 'other-trip/x.jpg'))
    expect(res.status).toBe(400)
  })

  it('400s on a path that satisfies the prefix check only via traversal', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'public' })
    const res = await handler(download('trip1', 'trip1/../trip2/x.jpg'))
    expect(res.status).toBe(400)
  })

  it('401s for a private trip with no session', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'private' })
    const res = await handler(download('trip1', 'trip1/x.jpg'))
    expect(res.status).toBe(401)
  })

  it('returns a signed url for a public trip, no session needed', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'public' })
    const uploadRes = await handler(upload('trip1', imageFile()))
    const { path } = await uploadRes.json()
    const res = await handler(download('trip1', path))
    expect(res.status).toBe(200)
    const { url } = await res.json()
    expect(typeof url).toBe('string')
  })

  it('returns a signed url for a private trip with a valid session', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'private' })
    const token = await mintSession(supabase as never, 'trip1')
    const uploadRes = await handler(upload('trip1', imageFile(), token))
    const { path } = await uploadRes.json()
    const res = await handler(download('trip1', path, token))
    expect(res.status).toBe(200)
  })
})

describe('api/receipt — DELETE', () => {
  it('deletes one receipt for a public trip', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'public' })
    const uploadRes = await handler(upload('trip1', imageFile()))
    const { path } = await uploadRes.json()
    const res = await handler(new Request(`https://harnkao.vercel.app/api/receipt?tripId=trip1&path=${encodeURIComponent(path)}`, { method: 'DELETE' }))
    expect(res.status).toBe(204)
    expect((await handler(download('trip1', path))).status).toBe(502)
  })

  it('401s a private trip delete with no session', async () => {
    supabase._tables.trips.set('trip1', { id: 'trip1', visibility: 'private' })
    const res = await handler(new Request('https://harnkao.vercel.app/api/receipt?tripId=trip1&path=trip1/x.jpg', { method: 'DELETE' }))
    expect(res.status).toBe(401)
  })
})
