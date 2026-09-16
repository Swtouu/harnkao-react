# Bulk-delete cloud rows on "Reset all data"

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-15             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic

Closes the second-to-last accepted gap from `20260914_cloud_sync_known_gaps.md`: `clearAllData`'s bulk local reset didn't attempt bulk cloud deletion, leaving every cloud-synced trip's Supabase row behind.

## Issues Found

- `src/store/tripStore.ts`'s `clearAllData()` only removed `hk_trip_*`/`hk_pending_*` localStorage keys and reset the store — any trip that had `cloudSync` on kept its row on the server indefinitely, with no confirmation-time warning and no way to tell afterward.

## Impact

Same class as the single-trip orphaned-row gap fixed earlier this session, but worse in scope: "Reset all data" reads as a full wipe, and a user relying on that to remove their cloud footprint (e.g. before stopping use of the app) would have no indication that synced trips' data was left on Supabase.

## Changes

- `src/store/tripStore.ts` — `clearAllData()` is now `async`, returns `Promise<number>` (the count of cloud rows that failed to delete). Reads every `hk_trip_{id}` entry's `cloudSync` flag *before* wiping localStorage, performs the synchronous local reset exactly as before (unconditional, unchanged order/timing), then — only if `cloudEnabled` and at least one trip was synced — deletes each row via `deleteCloudTrip` (`Promise.all`, same `requiresPassword`/throw handling `deleteTrip` already uses).
- `src/components/TripsModal.tsx` — `handleClearAll`'s confirm prompt mentions cloud deletion whenever `cloudEnabled` is true; closes the modal immediately (not gated on the cloud round-trip) and toasts a count ("All trips cleared, but N cloud cop{y/ies} could not be deleted.") if any row failed.

## Features / Behaviour

"Reset all data" now deletes the Supabase row for every trip that had cloud sync on, not just clearing local state. The modal still closes instantly; a failure toast (if any) arrives once the cloud round-trip resolves, after the fact. Non-synced trips are unaffected and never call the cloud API.

## Plan / Phases

1. `tripStore.ts`: capture cloud-synced trip ids before the wipe, delete them after, return a failure count.
2. `TripsModal.tsx`: confirm-prompt wording + toast on failures, without blocking modal close.
3. Tests (`tripStore.test.ts`'s `clearAllData cloud deletion` describe, `TripsModal.test.tsx`'s toast test).
4. `CLAUDE.md` + this changelog.

## Solution

Mirrors `deleteTrip`'s already-established shape (`Promise<boolean>` → here `Promise<number>`, since it's a batch) rather than inventing a new pattern. The synchronous local wipe stays first and unconditional — a user's local data is never held hostage by a slow or failed network call — and the cloud deletion is a `Promise.all` best-effort pass afterward, same as before, just no longer discarded outcome-wise.

## Testing

- `npx tsc --noEmit`, `npm run lint`, `npm run build` — clean.
- `npm test` — 273/273 (up from 268). New: `tripStore.test.ts`'s `clearAllData cloud deletion` describe (deletes only synced trips' rows, resolves the correct failure count across mixed outcomes, resolves 0/no API call when nothing was synced, clears local state synchronously before the cloud call resolves); `TripsModal.test.tsx` gained the failure-count toast test.
- `npx playwright test` — 14/14, unaffected (the existing "Reset all data" e2e spec has no cloud-synced trips, so the new code path is a no-op there).

## Summary

`clearAllData` now deletes every cloud-synced trip's Supabase row (best-effort, `Promise.all`) after its unconditional, unchanged synchronous local wipe, and surfaces a toast if any row survives — closing the last data-integrity gap in the three originally deferred v2 cloud sync items (orphaned single-trip delete, stuck push retries, and this one). Only the `setVisibility` in-flight UI polish item remains open. 273/273 unit tests and 14/14 e2e pass; nothing committed.
