# V2 Cloud Sync — Password-Gated Private Trips

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-13             |
| Ticket         | N/A                    |
| Severity       | N/A (new feature, not a fix) |
| Author         | Claude Code            |

## Topic
Adds public/private visibility to the v2 cloud-sync trips table, with password-gated access for private trips — and, as a consequence, moves *all* Supabase access (public and private) server-side behind two edge functions, superseding the direct anon-key client design from `20260912_v2_cloud_sync_scaffolding.md`. Still Phase 0 — nothing is wired into `tripStore.ts`.

## Issues Found
The prior design (`cloudSyncService.ts` talking to Supabase directly with the anon key) couldn't support password-gating at all — RLS policies can't run a hash comparison — and its `supabase/README.md` had already flagged an open question about anon-key table enumeration for the public case. Both are resolved by the same change.

## Impact
None on the running app (still nothing wired in). Client bundle size is unchanged (223KB/73KB gzip) — `@supabase/supabase-js` moved from a client-side dependency to a server-only (edge function) one, so it no longer ships to the browser at all.

## Changes
- **Removed**: `cloudSyncService.ts`'s direct `createClient()` usage, and the `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` client env vars (`src/vite-env.d.ts` reverted to just `/// <reference types="vite/client" />`).
- **Added** `api/_lib/`: `passwordHash.ts` (PBKDF2/Web Crypto), `tripSession.ts` (mint/verify session tokens, stored hashed), `supabaseAdmin.ts` (service-role client factory), `base64url.ts`, `fakeSupabase.ts` (test-only).
- **Added** `api/trip.ts` (`GET`/`POST`, replaces direct table access) and `api/trip-access.ts` (`POST`, password → session token exchange).
- **Rewrote** `src/services/cloudSyncService.ts` as a `fetch` wrapper around those two endpoints: `unlockTrip`, `pushTrip`, `pullTrip` (each return a `requiresPassword`/`notFound` result instead of throwing on those specific cases), `subscribeTrip` (polling, unchanged in shape from Phase 0).
- **Schema**: `trips` gained `visibility` (`'public'|'private'`, default `public`) and `password_hash`; new `trip_sessions` table (`token_hash` primary key, `trip_id`, `expires_at`). RLS stays enabled with no policies — now permanently correct, not a placeholder, since the anon key is never used.
- **Env vars**: client-side `VITE_SUPABASE_*` replaced with server-only `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` (not `VITE_`-prefixed — must never reach the client bundle).

## Features / Behaviour
No observable change to the running app yet. The new surface (once wired in Phase 1): a trip can be marked private with a password; viewing or editing it from then on requires that password once per tab (session token held in memory, not persisted — re-prompts on a fresh visit); a public trip behaves exactly like today's share links (open to anyone with the id).

## Plan / Phases
1. ~~Phase 0 (`20260912`): flag infra, initial Supabase scaffolding.~~
2. ~~Phase 0.1 (this doc): password gating + move all access server-side.~~ Done.
3. Phase 1 (not started): wire `tripStore.ts` to `pushTrip`/`pullTrip`/`subscribeTrip` behind `useCloudSyncEnabled()`; a password-prompt UI for 401s; migrating existing localStorage-only trips; a visibility/password UI in `ShareModal`.
4. Phase 2 (later): retire `api/save-trip.ts` (JSONBin, confirmed dead code).

## Solution
Password verification requires real hashing logic that Postgres RLS can't express declaratively, so the check has to live in server code holding the hash — which meant the browser could no longer use a client-side anon key for *any* trip access, public or private, without either exposing the hash-comparison logic or building custom-JWT RLS claims (considered, rejected: more moving parts than this session's scope, and the user's own call on realtime approach — short polling over an SSE relay — pointed toward "keep the server the single gatekeeper" anyway). Routing everything through `api/trip.ts`/`api/trip-access.ts` with a service-role key also matches the codebase's existing convention (`shorten.ts`, `ocr.ts`, `save-trip.ts` all hold their secrets server-side) rather than introducing a new pattern, and it closes the table-enumeration gap the previous design's README had flagged as unresolved.

PBKDF2 (Web Crypto `SubtleCrypto.deriveBits`) was chosen for password hashing over bcrypt/argon2 specifically because it's natively available on Vercel's Edge runtime with no dependency — bcrypt needs native bindings (Node runtime only) and argon2 needs a WASM build; sticking with the Edge runtime keeps this consistent with every other `api/*.ts` file.

## Testing
- `api/_lib/passwordHash.test.ts` — hash/verify round trip, wrong password, per-call salting (same password → different hash), malformed stored hash.
- `api/_lib/tripSession.test.ts` — mint/verify round trip, wrong trip id, missing/unknown token, expired session.
- `api/trip.test.ts` — method guard, 503 unconfigured, GET (missing id, 404, public open, private needs session, private with valid session), POST (invalid JSON, missing fields, new public trip, reject going-private-without-password, going-private-for-first-time needs no prior session and returns one, editing an already-private trip without a session 401s, editing with a valid session succeeds, going back to public clears the hash).
- `api/trip-access.test.ts` — method guard, 503 unconfigured, invalid JSON, missing fields, unknown trip 404, non-private trip 400, wrong password 401, correct password returns a session token.
- `src/services/cloudSyncService.test.ts` — all four exported functions' success/failure branches, session-token capture-and-reuse across calls, `subscribeTrip`'s poll/stop/skip-on-error behavior under fake timers.
- Full suite: `npm test` — 216 passed (28 files, up from 182/24). `tsc --noEmit` clean. `npm run build` succeeds, bundle size unchanged.

## Summary
Reworked the v2 cloud-sync scaffolding to support password-protected private trips, which required moving all Supabase access (not just private trips) behind two new edge functions using a service-role key instead of a client-side anon key — closing an enumeration gap the prior design had left open, and keeping the app's existing "server holds the secrets" convention intact. Still inert: nothing is wired into `tripStore.ts` yet, and that plus a password-prompt UI is Phase 1.
