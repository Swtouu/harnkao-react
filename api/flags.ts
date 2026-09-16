import { get } from '@vercel/edge-config'

export const config = { runtime: 'edge' }

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })

  // preview/development share prod's Edge Config store under a separate key,
  // so the kill switch works the same way in both without a second store
  const key = process.env.VERCEL_ENV === 'production' ? 'cloud_sync_enabled' : 'cloud_sync_enabled_dev'
  let cloudSyncEnabled = false
  try {
    cloudSyncEnabled = (await get(key)) === true
  } catch {
    // no Edge Config store linked (e.g. local dev) — flag stays off
  }

  return new Response(JSON.stringify({ cloudSyncEnabled }), {
    // the whole point is an instant kill switch — never let this get cached
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  })
}
