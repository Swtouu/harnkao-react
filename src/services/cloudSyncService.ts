import type { Trip } from '../models'

// v2 cloud sync. All Supabase access happens server-side in api/trip.ts and
// api/trip-access.ts; the browser only ever talks to those.
export type PushResult = { requiresPassword: true } | { requiresPassword?: false }
export type PullResult = { trip: Trip } | { requiresPassword: true } | { notFound: true }

// Session tokens are per-trip and live only for this tab (not persisted) — a private
// trip's password is asked for again on the next visit, which is the safer default.
const sessionTokens = new Map<string, string>()

function sessionHeaders(id: string): HeadersInit {
  const token = sessionTokens.get(id)
  return token ? { 'x-trip-session': token } : {}
}

// Minted once per trip on its first push and kept in localStorage (never synced) — proves
// this device initiated the trip, required server-side to privatize a currently-public one.
function creatorToken(id: string): string {
  const key = `hk_creator_${id}`
  const existing = localStorage.getItem(key)
  if (existing) return existing
  const token = crypto.randomUUID()
  localStorage.setItem(key, token)
  return token
}

function existingCreatorToken(id: string): string | null {
  return localStorage.getItem(`hk_creator_${id}`)
}

// test-only: clears remembered session tokens between tests
export function _resetSessions(): void {
  sessionTokens.clear()
}

export async function unlockTrip(id: string, password: string): Promise<boolean> {
  const res = await fetch('/api/trip-access', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, password })
  })
  if (!res.ok) return false
  const { sessionToken } = (await res.json()) as { sessionToken: string }
  sessionTokens.set(id, sessionToken)
  return true
}

export async function pushTrip(
  trip: Trip,
  opts?: { visibility?: 'public' | 'private'; password?: string }
): Promise<PushResult> {
  const res = await fetch('/api/trip', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...sessionHeaders(trip.id) },
    body: JSON.stringify({ id: trip.id, data: trip, ...opts, creatorToken: creatorToken(trip.id) })
  })
  if (res.status === 401) return { requiresPassword: true }
  if (!res.ok) throw new Error('Could not sync trip')
  const { sessionToken } = (await res.json()) as { sessionToken?: string }
  if (sessionToken) sessionTokens.set(trip.id, sessionToken)
  return {}
}

export type DeleteResult = { requiresPassword: true } | { requiresPassword?: false }

export async function deleteCloudTrip(id: string): Promise<DeleteResult> {
  const creator = existingCreatorToken(id)
  const res = await fetch(`/api/trip?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      ...sessionHeaders(id),
      ...(creator ? { 'x-trip-creator': creator } : {})
    }
  })
  if (res.status === 401) return { requiresPassword: true }
  // a trip that's already gone (404) is not a failure — the caller's goal is already met
  if (!res.ok && res.status !== 404) throw new Error('Could not delete trip')
  sessionTokens.delete(id)
  return {}
}

export async function pullTrip(id: string): Promise<PullResult> {
  const res = await fetch(`/api/trip?id=${encodeURIComponent(id)}`, { headers: sessionHeaders(id) })
  if (res.status === 401) return { requiresPassword: true }
  if (res.status === 404) return { notFound: true }
  if (!res.ok) throw new Error('Could not fetch trip')
  const { data } = (await res.json()) as { data: Trip }
  return { trip: data }
}

export type UploadReceiptResult = { path: string } | { requiresPassword: true } | { error: true }

// Only ever called for a cloud-synced trip — the browser still never talks to Supabase
// Storage directly, same as the trips table (see api/receipt.ts).
export async function uploadReceipt(tripId: string, file: File): Promise<UploadReceiptResult> {
  const form = new FormData()
  form.append('tripId', tripId)
  form.append('file', file)
  const res = await fetch('/api/receipt', { method: 'POST', headers: sessionHeaders(tripId), body: form })
  if (res.status === 401) return { requiresPassword: true }
  if (!res.ok) return { error: true }
  const { path } = (await res.json()) as { path: string }
  return { path }
}

// Signed urls expire, so the path (not a url) is what's stored on the expense — this
// fetches a fresh one for the current viewer just before it's used.
export async function getReceiptUrl(tripId: string, path: string): Promise<string | null> {
  const url = `/api/receipt?tripId=${encodeURIComponent(tripId)}&path=${encodeURIComponent(path)}`
  const res = await fetch(url, { headers: sessionHeaders(tripId) })
  if (!res.ok) return null
  const { url: signedUrl } = (await res.json()) as { url: string }
  return signedUrl
}

export async function deleteReceipt(tripId: string, path: string): Promise<void> {
  const url = `/api/receipt?tripId=${encodeURIComponent(tripId)}&path=${encodeURIComponent(path)}`
  await fetch(url, { method: 'DELETE', headers: sessionHeaders(tripId) }).catch(() => {})
}

// `onLocked`/`onNotFound` fire on a tick finding the session expired or the row gone
// (a network error just skips the tick).
function subscribeViaPolling(
  id: string,
  onChange: (trip: Trip) => void,
  intervalMs: number,
  onLocked?: () => void,
  onNotFound?: () => void
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout>

  async function tick() {
    if (stopped) return
    const result = await pullTrip(id).catch(() => null)
    if (result && 'trip' in result) onChange(result.trip)
    else if (result && 'requiresPassword' in result) onLocked?.()
    else if (result && 'notFound' in result) onNotFound?.()
    if (!stopped) timer = setTimeout(tick, intervalMs)
  }

  timer = setTimeout(tick, intervalMs)
  return () => { stopped = true; clearTimeout(timer) }
}

async function readTripStream(
  id: string,
  onChange: (trip: Trip) => void,
  signal: AbortSignal
): Promise<void> {
  const token = sessionTokens.get(id)
  const res = await fetch(`/api/trip-stream?id=${encodeURIComponent(id)}`, {
    headers: token ? { 'x-trip-session': token } : {},
    signal
  })
  if (!res.ok || !res.body) throw new Error('stream unavailable')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (!signal.aborted) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const parts = buf.split('\n\n')
    buf = parts.pop() ?? ''
    for (const part of parts) {
      const line = part.split('\n').find(l => l.startsWith('data: '))
      if (!line) continue
      const { data } = JSON.parse(line.slice(6)) as { data: Trip }
      onChange(data)
    }
  }
}

// Realtime via fetch() against api/trip-stream.ts so a private trip's session token
// travels in a header, not the URL. Falls back to short-polling GET /api/trip.
export function subscribeTrip(
  id: string,
  onChange: (trip: Trip) => void,
  intervalMs = 4000,
  onLocked?: () => void,
  onNotFound?: () => void
): () => void {
  let stopped = false
  let fellBack: (() => void) | null = null
  const controller = new AbortController()

  const fallback = () => {
    if (stopped || fellBack) return
    fellBack = subscribeViaPolling(id, onChange, intervalMs, onLocked, onNotFound)
  }

  readTripStream(id, onChange, controller.signal)
    .then(() => { if (!stopped) fallback() })
    .catch(() => { if (!stopped) fallback() })

  return () => { stopped = true; controller.abort(); fellBack?.() }
}
