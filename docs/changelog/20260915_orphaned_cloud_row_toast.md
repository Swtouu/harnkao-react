# Surface an orphaned cloud row on trip delete

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-15             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic

Closes one of the accepted gaps from `20260914_cloud_sync_known_gaps.md`: deleting a private cloud trip with no live session left its Supabase row behind silently, with no indication to the user.

## Issues Found

- `src/store/tripStore.ts`'s `deleteTrip(id)` called `deleteCloudTrip(id).catch(() => {})`, discarding both the `requiresPassword` result (a locked private trip's row survives) and any thrown error (network/server failure) — the user had no way to know the cloud copy wasn't actually gone.

## Impact

UX/data-visibility only, not a correctness bug: the local trip was always removed correctly. But a user could believe a private trip was fully deleted while its data (and, if it still has a password, continued accessibility to anyone who knows it) persisted on the server indefinitely.

## Changes

- `src/store/tripStore.ts` — `deleteTrip` is now `async`, returns `Promise<boolean>`. All local work (index removal, `hk_trip_{id}`, switching away if active) stays synchronous and unconditional, exactly as before; only the cloud-delete outcome is now awaited and reported back, resolving `false` when the trip had cloud sync on but the row wasn't actually removed (`requiresPassword` or a thrown error), `true` otherwise (no cloud sync, or a successful/already-gone delete).
- `src/components/TripsModal.tsx` — `handleDelete` awaits `deleteTrip` and shows a toast ("Trip removed here, but its cloud copy could not be deleted.") when it resolves `false`.

## Features / Behaviour

Deleting a trip is otherwise identical — instant locally, no new confirmation step. The only observable change is the new toast on the narrow case where the cloud row survives.

## Plan / Phases

1. `tripStore.ts`: make `deleteTrip` async, return a boolean instead of swallowing the result.
2. `TripsModal.tsx`: await it, toast on `false`.
3. Tests + `CLAUDE.md`.

## Solution

Followed the existing `setVisibility` pattern already in this file: the store action returns a plain boolean the calling component decides how to surface, rather than coupling `tripStore.ts` to `toastStore`. The orphaned row itself is still not retried — that remains a deliberate, now-documented gap; this change is only about not doing it silently.

## Testing

- `npx tsc --noEmit`, `npm run lint`, `npm run build` — clean.
- `npm test` — 266/266 (up from 261). New: `tripStore.test.ts`'s `deleteTrip` describe gained the four-outcome boolean coverage (no cloud sync → `true`, deleted → `true`, `requiresPassword` → `false`, throws → `false`); `TripsModal.test.tsx` gained a toast-on-`false` test.
- `npx playwright test` — 14/14, unaffected (no e2e spec exercises the failure path).

## Summary

`deleteTrip` now reports whether a cloud-synced trip's Supabase row actually got deleted, and `TripsModal` toasts when it didn't, instead of a silent orphaned row. Local deletion behavior is unchanged; the row still isn't retried, only surfaced. 266/266 unit tests and 14/14 e2e pass; nothing committed.
