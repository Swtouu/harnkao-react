import { supabaseAdmin } from './_lib/supabaseAdmin'
import { verifySession } from './_lib/tripSession'
import { deleteReceiptObject, deleteTripReceipts } from './_lib/receiptStorage'

export const config = { runtime: 'edge' }

const MAX_FILE_BYTES = 8 * 1024 * 1024
const SIGNED_URL_TTL_S = 300

function bucketName(): string {
  return process.env.SUPABASE_RECEIPTS_BUCKET || 'receipts'
}

interface TripRow {
  id: string
  visibility: 'public' | 'private'
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
    return new Response('Method not allowed', { status: 405 })
  }

  const supabase = supabaseAdmin()
  if (!supabase) return new Response('Service unavailable', { status: 503 })

  const sessionToken = req.headers.get('x-trip-session')

  if (req.method === 'DELETE') {
    const url = new URL(req.url)
    const tripId = url.searchParams.get('tripId')
    const path = url.searchParams.get('path')
    if (!tripId) return new Response('tripId required', { status: 400 })
    if (path && (path.split('/').includes('..') || !path.startsWith(`${tripId}/`))) {
      return new Response('path does not belong to tripId', { status: 400 })
    }

    const { data: row } = await supabase.from('trips').select('id, visibility').eq('id', tripId).maybeSingle<TripRow>()
    if (!row) return new Response('Not found', { status: 404 })
    if (row.visibility === 'private' && !(await verifySession(supabase, tripId, sessionToken))) {
      return new Response('Password required', { status: 401 })
    }

    if (path) {
      const ok = await deleteReceiptObject(supabase, path)
      if (!ok) return new Response('Could not delete receipt', { status: 502 })
    } else {
      await deleteTripReceipts(supabase, tripId)
    }
    return new Response(null, { status: 204 })
  }

  if (req.method === 'GET') {
    const url = new URL(req.url)
    const tripId = url.searchParams.get('tripId')
    const path = url.searchParams.get('path')
    if (!tripId || !path) return new Response('tripId and path required', { status: 400 })
    // must live under this trip's own prefix (not just via a ".." traversal), or a caller
    // authenticated against one trip could sign another trip's receipt
    if (path.split('/').includes('..') || !path.startsWith(`${tripId}/`)) {
      return new Response('path does not belong to tripId', { status: 400 })
    }

    const { data: row } = await supabase.from('trips').select('id, visibility').eq('id', tripId).maybeSingle<TripRow>()
    if (!row) return new Response('Not found', { status: 404 })
    if (row.visibility === 'private' && !(await verifySession(supabase, tripId, sessionToken))) {
      return new Response('Password required', { status: 401 })
    }

    const { data, error } = await supabase.storage.from(bucketName()).createSignedUrl(path, SIGNED_URL_TTL_S)
    if (error || !data) return new Response('Could not sign receipt url', { status: 502 })
    return new Response(JSON.stringify({ url: data.signedUrl }), { headers: { 'content-type': 'application/json' } })
  }

  // POST — upload
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return new Response('Invalid form data', { status: 400 })
  }
  const tripId = form.get('tripId')
  const file = form.get('file')
  if (typeof tripId !== 'string' || !tripId) return new Response('tripId required', { status: 400 })
  if (!(file instanceof File)) return new Response('file required', { status: 400 })
  if (!file.type.startsWith('image/')) return new Response('file must be an image', { status: 400 })
  if (file.size > MAX_FILE_BYTES) return new Response('file too large', { status: 413 })

  const { data: row } = await supabase.from('trips').select('id, visibility').eq('id', tripId).maybeSingle<TripRow>()
  if (!row) return new Response('Not found', { status: 404 })
  if (row.visibility === 'private' && !(await verifySession(supabase, tripId, sessionToken))) {
    return new Response('Password required', { status: 401 })
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${tripId}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(bucketName()).upload(path, await file.arrayBuffer(), { contentType: file.type })
  if (error) return new Response('Could not store receipt', { status: 502 })

  return new Response(JSON.stringify({ path }), { headers: { 'content-type': 'application/json' } })
}
