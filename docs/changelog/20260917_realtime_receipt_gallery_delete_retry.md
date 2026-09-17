# Realtime sync, receipt gallery, and cloud-delete retry

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-17             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic
Three independent feature additions to v2 cloud sync: real-time trip updates over Server-Sent
Events instead of pure polling, a gallery to browse every receipt attached to a trip, and
automatic retry of a cloud row that failed to delete.

## Issues Found
- Multi-device sync latency was bounded by the 4s poll interval — no faster path existed.
- Receipts were only reachable one at a time, from each expense's own "📎 Receipt" button —
  no way to see every receipt in a trip at a glance.
- `deleteTrip`/`clearAllData`'s cloud-row failures were reported via a toast and then
  forgotten — `CLAUDE.md` documented this as an accepted, permanent gap.
- Caught in review before landing: `retryPendingCloudDeletes()`'s final write overwrote the
  whole queue from a stale pre-await snapshot, silently dropping a delete that failed and
  queued while a retry was still in flight (network round trip) — fixed, see Changes.
- Caught in a follow-up recheck: `supabase/schema.sql`'s first draft of the Realtime
  publication block ran `alter publication supabase_realtime add table ...` unconditionally.
  `supabase_realtime` is a Supabase-platform object, absent on CI's plain `postgres:17`
  container — this would have thrown `publication "supabase_realtime" does not exist` and
  broken the `schema-check` job on every push/PR. Reproduced the failure and verified the
  fix by actually running `schema.sql` (via a local Docker `postgres:17` container, applied
  twice) against both a bare container and one with an empty `supabase_realtime` publication.

## Impact
UX/reliability only — no change to access control, tenant/trip isolation, or the settlement
math. The realtime path adds one new server-side trust boundary (below); everything else is
additive.

## Changes
- **Realtime** (`api/trip-stream.ts`, new): a Node.js Vercel Function (not Edge — Vercel's
  Edge runtime has no outbound `WebSocket`, which Supabase Realtime's client requires; every
  other `api/*.ts` here stays on Edge). Verifies access identically to `api/trip.ts`'s GET,
  then subscribes server-side (service-role key, via the new `ws` dependency as the
  Realtime transport) to `postgres_changes` on the `trips` row and streams each update as an
  SSE `data:` event. 15s heartbeat, 4-minute bounded lifetime (the client's `EventSource`
  reconnects on its own).
  - `supabase/schema.sql` — idempotent `alter publication supabase_realtime add table trips`,
    guarded to no-op when the `supabase_realtime` publication itself doesn't exist (a vanilla
    Postgres container, as CI uses) rather than erroring.
  - `src/services/cloudSyncService.ts` — `subscribeTrip` now opens an `EventSource` against
    `/api/trip-stream` when the browser supports it; any error (auth, not-found, network)
    permanently falls back to the existing `subscribeViaPolling` for that subscription,
    which already re-derives auth/locked/notfound correctly per tick.
  - `vercel.json` — `api/trip-stream.ts` given `maxDuration: 270`.
  - `api/_lib/fakeSupabase.ts` — added a minimal `channel()`/`removeChannel()`/`_emitChange()`
    stand-in for testing the new endpoint.
- **Receipt gallery** (`src/components/ReceiptGalleryModal.tsx`, new): lists every expense
  with a `receiptPath`, fetching a fresh signed url per click (same as `ExpenseCard`'s
  existing "📎 Receipt" button — no caching). Entry point: a "🖼 Receipts (n)" button in
  `TripScreen.tsx`, shown only when at least one expense has a receipt.
- **Cloud-delete retry** (`src/store/tripStore.ts`): a failed `deleteCloudTrip` call from
  `deleteTrip` or `clearAllData` now queues the trip id in `localStorage` (`hk_cloud_delete_queue`
  — deliberately not the `hk_pending_*` prefix, which `clearAllData` sweeps wholesale).
  `retryPendingCloudDeletes()` retries every queued id, called on `initCloudSync()` and on
  the browser's `online` event; `TripsModal` also exposes a manual "Retry now" button when
  the queue is non-empty. Guarded against a concurrent call (`retryInFlight` module flag) and
  merges its result back into the queue rather than overwriting it, so a delete that fails and
  queues *while* a retry's network round trip is in flight is never silently dropped — caught
  in review, fixed with a regression test before this landed (see Testing).
  `retryingCloudDeletes` is store state, not component `useState`, so the busy button survives
  closing and reopening "My Trips" mid-request, same pattern as the existing `visBusy`.

## Features / Behaviour
- A trip update from another device now typically appears within ~4 minutes' worth of a
  single SSE connection, not just on the next 4s poll tick — though the 4s poll remains the
  correctness backstop whenever the stream isn't available or errors.
- "🖼 Receipts (n)" appears next to "📷 Scan receipt"/"+ Add expense" whenever the trip has
  at least one attached receipt; clicking a row opens it the same way the per-expense button
  does.
- A trip whose cloud row survived a delete now retries automatically (app load, reconnect)
  instead of being silently abandoned; `TripsModal` surfaces a count and a manual retry.

## Plan / Phases
1. Verify Vercel Edge Runtime's WebSocket support before committing to the SSE-relay design
   (it has none — confirmed via Vercel's docs) — user approved the resulting Node.js-function
   deviation from the edge-only convention.
2. `supabase/schema.sql` — Realtime publication.
3. `api/trip-stream.ts` + `api/_lib/fakeSupabase.ts` channel stand-in + `api/trip-stream.test.ts`.
4. `cloudSyncService.ts`'s `subscribeTrip` SSE/polling split + unit tests.
5. e2e test proving an update arrives via the stream, under the poll interval.
6. `ReceiptGalleryModal.tsx` + `TripScreen.tsx` wiring + unit/e2e tests.
7. `tripStore.ts`'s pending-delete queue + `TripsModal.tsx` UI + unit/e2e tests.

## Solution
Realtime: rather than relaying Supabase Realtime through the edge runtime (infeasible — no
WebSocket), one endpoint moves to the Node.js runtime, which does support it; the browser
still never talks to Supabase directly, same trust boundary as every other endpoint, just a
different Vercel runtime for this one function. The client treats SSE purely as a latency
optimization layered in front of the already-correct, already-tested polling path — any
failure at any point falls all the way back to polling rather than trying to distinguish
auth/not-found over a channel (`EventSource`) that can't reliably carry HTTP status codes.

Receipt gallery: reuses `getReceiptUrl` and the no-caching-signed-url pattern `ExpenseCard`
already established, rather than inventing a new fetch/caching strategy.

Delete retry: a small localStorage-backed queue plus reusing the exact `deleteCloudTrip`/
`requiresPassword` handling `deleteTrip`/`clearAllData` already had, so a retry is
indistinguishable from a first attempt to the server.

## Testing
- `npm test -- --run` — 381/381 unit passing. `npm run test:coverage` run and its uncovered-
  line report checked by hand against every new/changed file (not just trusted by test count):
  closed a genuine gap in each of `api/trip-stream.ts` (the 503 "Supabase not configured"
  path), `tripStore.ts` (`retryPendingCloudDeletes`'s catch branch when `deleteCloudTrip`
  itself throws), `ReceiptGalleryModal.tsx` (an expense with both a date and an amount; the
  blank-description fallback), and a pre-existing gap in `cloudSyncService.ts`'s `pullTrip`
  (a non-401/404 failure throwing) noticed along the way.
  `tripStore.test.ts`'s retry-queue block (now 7 tests) includes a regression test that
  queues a second trip's failure while the first trip's retry is still awaiting
  `deleteCloudTrip`, asserting it survives the retry's final write, plus a test that a
  concurrent `retryPendingCloudDeletes()` call is a no-op.
- `npx playwright test` — 45/45 e2e passing, including a new realtime-stream test (asserts
  the update lands under the 4s poll interval, mocking `/api/trip-stream` via `page.route()`),
  a gallery round-trip in `receipt-attachment.spec.ts`, and a retry round-trip in
  `trip-management.spec.ts`.
- `tsc --noEmit`, `npm run lint`, `npm run build` — clean; confirmed the new `ws` dependency
  (server-only, used by `api/trip-stream.ts`) doesn't leak into the client bundle.
- `supabase/schema.sql` actually run (local Docker `postgres:17`, applied twice — the exact
  shape of CI's `schema-check` job) against both a bare container (reproduced the bug, then
  confirmed the fix no-ops cleanly) and one with an empty `supabase_realtime` publication
  (confirmed `trips` is added on the first apply and the second apply doesn't error on
  "already a member").

## Summary
Added real-time trip sync via a Node.js SSE-relay endpoint (Vercel's Edge runtime has no
WebSocket, so this one function runs on Node while the rest of the API stays on Edge),
falling back to the existing polling path on any failure; a receipt gallery modal listing
every attached receipt in a trip; and automatic retry of a cloud trip row that failed to
delete, surfaced in "My Trips". All three are additive — no change to existing access
control or settlement behavior. Two review passes caught and fixed real bugs before this
landed: a queue-clobbering race in the delete-retry logic, and a Realtime-publication SQL
statement that would have broken CI's `schema-check` job — the fix for the latter was
verified by actually running `schema.sql` against Docker Postgres, not just read.
