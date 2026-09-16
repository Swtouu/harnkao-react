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
  const res = await fetch(`/api/trip?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: sessionHeaders(id) })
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

// Short polling, not a websocket — see supabase/README.md for why. `onLocked`/`onNotFound`
// fire on a tick finding the session expired or the row gone (a network error just skips the tick).
export function subscribeTrip(
  id: string,
  onChange: (trip: Trip) => void,
  intervalMs = 4000,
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
