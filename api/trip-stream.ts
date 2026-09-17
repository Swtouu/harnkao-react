import type { IncomingMessage, ServerResponse } from 'http'
import { createClient } from '@supabase/supabase-js'
import WebSocket from 'ws'
import { verifySession } from './_lib/tripSession'

// Realtime's client needs a live WebSocket, unsupported in Vercel's Edge runtime that
// every other api/*.ts here uses — this one endpoint runs on Node instead.
export const config = { runtime: 'nodejs' }

const STREAM_LIFETIME_MS = 4 * 60 * 1000
const HEARTBEAT_MS = 15000

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '', 'http://internal')
  const id = url.searchParams.get('id')
  if (!id) { res.writeHead(400); res.end('id required'); return }

  const supabaseUrl = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !key) { res.writeHead(503); res.end('Service unavailable'); return }
  const schema = process.env.SUPABASE_SCHEMA || 'public'

  // realtime-js has no default WebSocket in Node — ws supplies one; still the service-role
  // key, never sent to the browser, same trust boundary as api/trip.ts.
  const supabase = createClient(supabaseUrl, key, {
    auth: { persistSession: false },
    db: { schema },
    realtime: { transport: WebSocket as never }
  })

  const { data: row } = await supabase
    .from('trips')
    .select('id, visibility')
    .eq('id', id)
    .maybeSingle<{ id: string; visibility: 'public' | 'private' }>()
  if (!row) { res.writeHead(404); res.end('Not found'); return }

  // EventSource can't set custom headers, so the session token travels as a query param
  const sessionToken = url.searchParams.get('session')
  if (row.visibility === 'private' && !(await verifySession(supabase, id, sessionToken))) {
    res.writeHead(401); res.end('Password required'); return
  }

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive'
  })

  // a row change landing between writeHead above and subscribe() resolving below is
  // missed — accepted gap, the client's own polling fallback is the correctness backstop
  const channel = supabase
    .channel(`trip-${id}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema, table: 'trips', filter: `id=eq.${id}` },
      payload => res.write(`data: ${JSON.stringify({ data: (payload.new as { data: unknown }).data })}\n\n`)
    )
    .subscribe()

  const heartbeat = setInterval(() => res.write(': hb\n\n'), HEARTBEAT_MS)
  // bounded lifetime — EventSource reconnects on its own, simpler than running indefinitely
  // against the platform's own duration cap
  const closeTimer = setTimeout(cleanup, STREAM_LIFETIME_MS)

  function cleanup() {
    clearInterval(heartbeat)
    clearTimeout(closeTimer)
    supabase.removeChannel(channel)
    res.end()
  }
  req.on('close', cleanup)
}
