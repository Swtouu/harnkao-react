import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeSupabase } from './_lib/fakeSupabase'

const supabase = fakeSupabase()
vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => supabase) }))
vi.mock('ws', () => ({ default: class {} }))
import { mintSession } from './_lib/tripSession'
import realHandler from './trip-stream'
const handler = realHandler as unknown as (req: ReturnType<typeof fakeReq>, res: ReturnType<typeof fakeRes>) => Promise<void>

process.env.SUPABASE_URL = 'https://fake.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-key'

function fakeReq(url: string, headers: Record<string, string> = {}) {
  const listeners: Record<string, () => void> = {}
  return { url, headers, on: (event: string, cb: () => void) => { listeners[event] = cb }, _emitClose: () => listeners.close?.() }
}

function fakeRes() {
  const chunks: string[] = []
  return {
    writeHead: vi.fn(),
    write: vi.fn((chunk: string) => { chunks.push(chunk); return true }),
    end: vi.fn(),
    _chunks: chunks
  }
}

beforeEach(() => {
  supabase._tables.trips.clear()
  supabase._tables.trip_sessions.clear()
})

describe('api/trip-stream — validation', () => {
  it('400s with no id', async () => {
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream'), res)
    expect(res.writeHead).toHaveBeenCalledWith(400)
  })

  it('404s for an unknown trip', async () => {
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=nope'), res)
    expect(res.writeHead).toHaveBeenCalledWith(404)
  })

  it('503s when Supabase is not configured', async () => {
    const url = process.env.SUPABASE_URL
    delete process.env.SUPABASE_URL
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=t1'), res)
    expect(res.writeHead).toHaveBeenCalledWith(503)
    process.env.SUPABASE_URL = url
  })

  it('401s a private trip with no session token', async () => {
    supabase._tables.trips.set('t1', { id: 't1', visibility: 'private', password_hash: 'x' })
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=t1'), res)
    expect(res.writeHead).toHaveBeenCalledWith(401)
  })

  it('401s a private trip with a wrong session token', async () => {
    supabase._tables.trips.set('t1', { id: 't1', visibility: 'private', password_hash: 'x' })
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=t1', { 'x-trip-session': 'wrong' }), res)
    expect(res.writeHead).toHaveBeenCalledWith(401)
  })
})

describe('api/trip-stream — streaming', () => {
  it('opens the stream and forwards a postgres_changes update as an SSE message', async () => {
    supabase._tables.trips.set('t1', { id: 't1', visibility: 'public' })
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=t1'), res)

    expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ 'content-type': 'text/event-stream' }))

    supabase._emitChange('trip-t1', { data: { id: 't1', tripName: 'Live update' } })
    expect(res._chunks[0]).toBe(`data: ${JSON.stringify({ data: { id: 't1', tripName: 'Live update' } })}\n\n`)
  })

  it('lets an already-unlocked session through for a private trip', async () => {
    supabase._tables.trips.set('t1', { id: 't1', visibility: 'private', password_hash: 'x' })
    const token = await mintSession(supabase as never, 't1')
    const res = fakeRes()
    await handler(fakeReq('/api/trip-stream?id=t1', { 'x-trip-session': token }), res)
    expect(res.writeHead).toHaveBeenCalledWith(200, expect.objectContaining({ 'content-type': 'text/event-stream' }))
  })

  it('ends the response when the client closes the connection', async () => {
    supabase._tables.trips.set('t1', { id: 't1', visibility: 'public' })
    const res = fakeRes()
    const req = fakeReq('/api/trip-stream?id=t1')
    await handler(req, res)
    req._emitClose()
    expect(res.end).toHaveBeenCalled()
  })
})
