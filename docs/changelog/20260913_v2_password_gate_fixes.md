# V2 Cloud Sync — Password-Gate Hardening

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-13             |
| Ticket         | N/A                    |
| Severity       | High (one finding undermined the feature's core purpose) |
| Author         | Claude Code            |

## Topic
Fixes five findings from a scrutinize pass on `20260913_v2_private_trips_password_gate.md`'s password-gated private trips. Still Phase 0 — nothing is wired into `tripStore.ts`.

## Issues Found
- **Blocker**: changing a private trip's password did not revoke sessions minted under the old one — anyone who'd unlocked with the old password kept access for up to 24h after rotation, defeating the point of changing it (`api/trip.ts`, `api/_lib/tripSession.ts`).
- **Major**: `/api/trip-access` had no rate limiting — the password could be brute-forced with unlimited scripted attempts (`api/trip-access.ts`).
- **Major**: PBKDF2 was at 100k iterations, below OWASP's current guidance (~600k) for PBKDF2-SHA256 (`api/_lib/passwordHash.ts`).
- **Minor**: `trip_sessions` rows were never cleaned up — unbounded growth over the feature's lifetime.
- **Nit**: `subscribeTrip()` silently dropped a `requiresPassword` result from a poll tick with no way for a caller to know a re-prompt was needed.
- **Found while fixing the blocker**: `api/trip.ts` was minting (and returning) a brand-new session token on *every* edit to an already-private trip, not just when the password changed — needless session churn and part of the same unbounded-growth problem.

## Impact
None on the running app (still nothing wired in). All fixes are in the Phase 0 scaffolding layer, ahead of any real usage.

## Changes
- `api/_lib/tripSession.ts`: added `revokeSessions(supabase, tripId)` (deletes all sessions for a trip); `mintSession` now also prunes that trip's already-expired sessions before inserting.
- `api/trip.ts`: computes `hashChanged` (new effective `password_hash` vs. the stored one) and calls `revokeSessions` whenever it's true; only mints (and returns) a fresh token in that case — an edit that doesn't touch the password now returns `{}`, same as a public trip.
- `api/trip-access.ts` + `supabase/schema.sql`: new `trips.failed_attempts`/`locked_until` columns; 5 wrong passwords within the lockout window return 429 for 5 minutes, reset to 0 on a correct one.
- `api/_lib/passwordHash.ts`: `ITERATIONS` 100k → 600k (benchmarked ~70ms/call on Node's Web Crypto — acceptable for an Edge function).
- `src/services/cloudSyncService.ts`: `subscribeTrip` gained an optional 4th param, `onLocked?: () => void`, called instead of `onChange` when a tick's pull comes back `requiresPassword`.
- `api/_lib/fakeSupabase.ts` (test-only): added `delete()` (already existed) and `update()` (new — partial-merge semantics matching real Postgrest, unlike the existing full-replace `upsert()`), plus a `lt()` filter for the expiry-pruning query.

## Features / Behaviour
No observable change to the running app yet — same as the original Phase 0 doc, this is all inert until `tripStore.ts` calls into it.

## Plan / Phases
Unchanged from `20260913_v2_private_trips_password_gate.md`: Phase 1 (wire `tripStore.ts`, password-prompt UI using `pushTrip`/`pullTrip`'s `requiresPassword` and `subscribeTrip`'s new `onLocked`, migrate existing localStorage trips) is still not started.

## Solution
Each fix stayed inside the existing shape rather than introducing new infrastructure: session revocation reuses the `trip_sessions` table already in place (delete-by-`trip_id` instead of a new mechanism), rate limiting reuses the `trips` row itself (two columns) instead of a new attempts table, and the iteration bump is a one-line constant change validated with a quick benchmark rather than guessed. The `fakeSupabase` test double's `update()` deliberately models Postgrest's real partial-merge semantics (not full-row replace like the existing `upsert()`) — using `upsert()` for the rate-limit counter update would have silently modeled the wrong thing and let a bug slip past tests that looked green.

## Testing
- `api/_lib/tripSession.test.ts` — added `revokeSessions` (scoped to its trip, doesn't touch others) and `mintSession`'s expired-session pruning.
- `api/trip.test.ts` — added: an edit that doesn't change the password returns no new token; changing the password revokes the old session (confirmed via a follow-up `GET` 401ing with the old token); going back to public also revokes.
- `api/trip-access.test.ts` — added: failed-attempt counter resets on success; 5 wrong attempts lock out and 429 a 6th (even with the *correct* password); 4 wrong attempts don't yet lock out.
- `src/services/cloudSyncService.test.ts` — added: `subscribeTrip` calls `onLocked` (not `onChange`) on a 401 tick.
- Full suite: `npm test` — 225 passed (28 files, up from 216). `tsc --noEmit` clean. `npm run build` succeeds, bundle size unchanged.

## Summary
Closed a real security gap (password rotation not revoking access) and hardened the password-gate endpoint against brute force, ahead of any UI or real trip data depending on this layer. All fixes stayed within the existing table/module shape rather than adding new infrastructure; the session-minting cleanup found along the way (only issue a new token when the password actually changed) reduces the same unbounded-growth pressure the cleanup fix targets.
