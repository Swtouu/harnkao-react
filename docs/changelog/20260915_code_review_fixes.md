# Code review fixes — trip takeover, race conditions, stale state

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-15             |
| Ticket         | N/A                    |
| Severity       | Critical               |
| Author         | Claude Code            |

## Topic

`/code-review` ran against the accumulated v2 cloud sync diff and found eight issues, from a critical unauthenticated trip-takeover to stale comments. All eight are fixed.

## Issues Found

- **`api/trip.ts:79`** — the auth check only fired when the *existing* trip was already private, so a POST could flip a currently-public trip to `private` with a new password and no prior session, seizing it and locking the real users out (`revokeSessions` wipes any live sessions).
- **`src/store/tripStore.ts:7`** — `genId()` used `Math.random().toString(36)`, non-cryptographic and sometimes under 7 characters, but that id also doubles as the bearer secret for a public cloud trip.
- **`api/trip-access.ts:44`** — the 5-attempt password lockout was a JS read-then-increment-then-write on `failed_attempts`, so concurrent wrong guesses raced and undercounted, weakening the lockout.
- **`src/store/tripStore.ts:309`** (`unlockCurrentTrip`) — always scheduled a push of the local trip after unlock instead of choosing push-vs-pull like `loadCloudTrip` does, so unlocking after a newer remote edit silently overwrote server data; also never re-checked the active trip id after its `await`, unlike `setVisibility`/`pushNow`, so switching trips mid-unlock could mis-stamp `syncStatus` onto the newly active trip.
- **`src/store/tripStore.ts:499`** (`loadCloudTrip`, and the poll tick) — didn't handle `pullTrip`'s `{notFound:true}` result, so a server-deleted row was silently resurrected by the next local edit.
- **`src/services/cloudSyncService.ts:3`**, **`supabase/schema.sql:2`** — stale "not wired in / Phase 0" comments, though cloud sync is fully wired and live per `CLAUDE.md`.
- **`src/services/receiptService.ts:182`** — the client's OCR fetch aborted at 10s while `api/ocr.ts`'s edge function waits up to 20s on the upstream call, wasting a paid OCR call on any 10–20s response the client had already abandoned.

## Impact

The trip-takeover bug (combined with the low-entropy id) let anyone who knew or guessed a public trip's id seize exclusive control of it and permanently lock out its real users, with no recovery path — the most severe finding, fixed first. The remaining issues are data-integrity (silent overwrite/resurrection), a weakened rate limit, and one efficiency/cost issue; none were exploitable for takeover on their own.

## Changes

- **`api/trip.ts`** — added a `creator_token_hash` gate: privatizing an already-public trip now requires a matching `creatorToken` when the trip has one on record (set once, on its first push, never overwritten). Trips with no token on record (created before this change) are unaffected.
- **`api/_lib/creatorToken.ts`** (new) — `hashCreatorToken`/`verifyCreatorToken`, SHA-256.
- **`src/services/cloudSyncService.ts`** — `pushTrip` now mints (once, persisted to `hk_creator_{tripId}`) and sends a `creatorToken` on every push; `subscribeTrip` gained an `onNotFound` callback fired on a 404 tick; stale "Phase 1 not wired in" comment removed.
- **`src/store/tripStore.ts`** — `genId()` switched to `crypto.randomUUID()`; `unlockCurrentTrip` now chooses push-vs-pull via `isPending` (matching `loadCloudTrip`) and captures/re-checks the trip id around its `await`; `loadCloudTrip` and `startPolling`'s poll callback both handle a `notFound` result by turning `cloudSync` off locally.
- **`api/trip-access.ts`** — the failed-attempt increment now goes through `supabase.rpc('bump_failed_attempts', ...)`, a single atomic `UPDATE`, instead of a JS read-then-write.
- **`supabase/schema.sql`** — added `trips.creator_token_hash`, the `bump_failed_attempts(p_id, p_max_attempts, p_lock_ms)` function, and a migration comment for existing deployments; removed the stale "Phase 0" comment.
- **`api/_lib/fakeSupabase.ts`** — added `.rpc('bump_failed_attempts', ...).single()` support to the in-memory test double.
- **`src/services/receiptService.ts`** — client OCR abort raised from 10s to 21s, just above the edge function's own 20s upstream timeout.

## Features / Behaviour

- Privatizing a public trip for the first time now needs the device's creator token once one has been recorded for that trip; editing/deleting a public trip's data is unchanged (still open to anyone with the link, by design — see the "creator token vs. open editing" discussion below).
- Unlocking a private trip whose remote copy is newer now pulls that copy instead of overwriting it with the stale local one.
- A cloud trip whose row was deleted server-side now stops trying to sync it (and won't resurrect it) instead of polling a 404 forever.

## Plan / Phases

1. Confirm the trip-takeover fix's shape with the user (creator-token gate, scoped to privatizing a public trip only — not to editing/deleting, which stays open by design since the app has no accounts).
2. `api/trip.ts` + `api/_lib/creatorToken.ts` + `supabase/schema.sql` (server-side gate and schema).
3. `src/services/cloudSyncService.ts` (mint/send the token) + `src/store/tripStore.ts` (`genId()`, `unlockCurrentTrip`, `notFound` handling).
4. `api/trip-access.ts` + `supabase/schema.sql`'s `bump_failed_attempts` + `fakeSupabase.ts` (atomic rate limit).
5. `receiptService.ts` timeout alignment; stale-comment cleanup.
6. Tests, `CLAUDE.md`, this changelog.

## Solution

The app has no accounts, so "who may edit a trip" is inherently "whoever has the id" — that's the existing, intended model for a shared link, and this session deliberately left it alone. The one action that doesn't fit that model is *privatizing* a public trip: it doesn't just edit data, it seizes exclusive control and revokes everyone else's access. A creator token — minted client-side on first sync, never transmitted except as a bearer credential, bound server-side to whichever token arrives first — restricts that one action to the device that started syncing, without requiring accounts or restricting ordinary collaborative editing. This was chosen over (a) accepting the takeover as inherent to link-sharing, which leaves a real lockout vector, and (b) requiring a session for every visibility change, which would remove the documented "privatize for the first time" UX entirely.

The failed-attempts race is fixed with a Postgres function rather than an application-level compare-and-swap, since a single `UPDATE ... SET x = x + 1 ... WHERE id = ...` is row-locked for its duration by Postgres itself — the correct primitive for a counter multiple requests can hit concurrently, and it needed no new dependency.

## Testing

- `npx tsc --noEmit`, `npm run lint`, `npm run build` — all clean.
- `npm test` — 261/261 (up from 252). New/changed coverage: `api/trip.test.ts` (creator-token gate: rejected, allowed with the right token, allowed with none on record), `src/store/tripStore.test.ts` (`unlockCurrentTrip` push-vs-pull and its trip-switch staleness guard, `notFound` turning off `cloudSync` from both the initial pull and the poll tick), `src/services/cloudSyncService.test.ts` (creator-token persistence across pushes, `subscribeTrip`'s `onNotFound`).
- `npx playwright test` — 14/14, unaffected (no e2e spec exercises these server-side paths).
- The `bump_failed_attempts` RPC's atomicity itself isn't testable against the in-memory fake (single-threaded, no real concurrency) — its correctness rests on it being one Postgres `UPDATE` statement, not on a test asserting interleaving.

## Summary

`/code-review` found a critical trip-takeover bug (anyone with a public trip's id could seize it) plus a low-entropy id, a racy rate-limit counter, two data-integrity bugs in `tripStore.ts`'s unlock/reconciliation paths, a stale comment, and an OCR timeout mismatch. All eight are fixed: a per-device creator token now gates privatizing a public trip, trip ids are cryptographically random, the failed-attempt counter is incremented atomically in Postgres, `unlockCurrentTrip` reconciles the same way the rest of the sync code does and guards against a mid-request trip switch, a deleted-server-side trip stops resyncing instead of resurrecting itself, and the client OCR timeout no longer cuts off before the edge function's own. 261/261 unit tests and 14/14 e2e pass; nothing is committed yet.
