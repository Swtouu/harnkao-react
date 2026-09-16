# v2 cloud sync — Supabase setup

Phase 0 scaffolding for real-time multi-device sync, with optional password-protected
private trips. Not wired into the app yet — see `src/services/cloudSyncService.ts` and
`src/services/featureFlags.ts`. Phase 1 wires them into `tripStore.ts`.

## One-time setup

1. Create a Supabase project (free tier).
2. Run `schema.sql` against it (SQL Editor, or `supabase db push`).
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as **server-only** env vars in
   Vercel (and `.env.local` for local dev). Unlike the OCR/JSONBin keys these are not
   `VITE_`-prefixed and must never reach the client bundle — the service-role key
   bypasses Row Level Security entirely.
4. Create a Vercel Edge Config store, link it, and set `cloud_sync_enabled` to `true`
   when you want v2 live. `/api/flags` reads it with `cache-control: no-store`, so
   flipping it takes effect on the next page load — no redeploy needed.

## Access model

The browser **never** talks to Supabase directly — no anon key is used anywhere in the
client. Every read/write goes through `api/trip.ts` (`GET`/`POST`) and
`api/trip-access.ts` (`POST`, exchanges a password for a session token), both using the
service-role key. This closes the enumeration gap an open RLS policy would have had —
since the client can't query the table at all, there's nothing to `select *` from.

- **Public trips** (default): anyone with the id can read/write, same trust model as
  today's share links. No password, no session token.
- **Private trips**: `trips.password_hash` holds a PBKDF2 hash (`api/_lib/passwordHash.ts`
  — Web Crypto, no native deps, so it runs on the Edge runtime). Reading or writing a
  private trip requires an `x-trip-session` header; a client gets one by POSTing the
  correct password to `/api/trip-access`, or automatically as part of a `POST /api/trip`
  call that sets the password in the first place. Sessions live 24h
  (`api/_lib/tripSession.ts`) and are stored as a hash, not the raw token, in
  `trip_sessions`.
- Making a currently-*public* trip private for the first time needs no session token
  (same as any other edit to a public trip) — it's the edit *after* that which starts
  requiring one.
- **Changing or clearing a private trip's password revokes every session minted under
  the old one** (`revokeSessions` in `api/trip.ts`) — a fresh token is only minted when
  the password actually changed, so an unrelated edit to an already-private trip doesn't
  churn out a new token for no reason.
- **`/api/trip-access` rate-limits password attempts**: 5 wrong tries locks the trip out
  for 5 minutes (`trips.failed_attempts`/`locked_until`), reset on a correct password.
- Expired `trip_sessions` rows for a trip are pruned lazily whenever a new session is
  minted for it — there's no separate cleanup job, so a trip that's never re-unlocked
  keeps its old expired rows until the next time someone does.

## Realtime

No websockets — `cloudSyncService.ts`'s `subscribeTrip()` short-polls `GET /api/trip`
every few seconds. Simpler than relaying Supabase Realtime through an SSE-streaming edge
function, at the cost of a few seconds of latency, which is fine for a trip-expense app.
