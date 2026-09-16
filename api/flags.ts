import { get } from '@vercel/edge-config'

export const config = { runtime: 'edge' }

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })

  let cloudSyncEnabled = false
  try {
    cloudSyncEnabled = (await get('cloud_sync_enabled')) === true
  } catch {
    // no Edge Config store linked (e.g. local dev) — flag stays off
  }

  return new Response(JSON.stringify({ cloudSyncEnabled }), {
    // the whole point is an instant kill switch — never let this get cached
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  })
}
