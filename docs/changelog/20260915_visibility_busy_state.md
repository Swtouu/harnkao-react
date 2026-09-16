# Persist the visibility-toggle busy state across a modal remount

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-15             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic

Closes the last of the accepted v2 cloud sync gaps: `setVisibility`'s UI had no loading/cancel affordance if the `TripsModal` reopened while a prior visibility request was still in flight.

## Issues Found

- `src/components/TripsModal.tsx` tracked whether a `setVisibility` request was in flight in a local `useState` (`visBusy`). Closing the modal while a request was pending and reopening it created a fresh component instance with `visBusy` back to `false` — the disabled state and "Saving…" label were lost even though the request was still running, letting the user re-click and potentially fire a second concurrent visibility change.

## Impact

UX only, not data corruption — `setVisibility`'s own trip-id staleness guard (added earlier this session) already prevents a stale result from clobbering a switched-to trip. But nothing stopped a *second* request for the *same* trip from firing while the first was still in flight, and the user had no visual indication one was already running.

## Changes

- `src/components/TripsModal.tsx` — `visBusy` is now derived (`syncStatus === 'syncing'`) from the store's global `syncStatus`, not local `useState`. `syncStatus` is already set to `'syncing'` for the whole duration of a `setVisibility` (or any) push, and it's global Zustand state, not tied to any component's mount lifecycle, so it correctly reports "busy" on a freshly mounted instance too. Also added a `disabled` on the password input while busy, and changed the "make private"/"make public" toggle buttons (not just the "Save" button) to show "Saving…" while busy.

## Features / Behaviour

Reopening "My Trips" while a visibility change is still in flight now shows the relevant button/input disabled and labeled "Saving…" (and the section's description reads "is saving…"), instead of reverting to a clickable state that could double-submit.

## Plan / Phases

1. Replace `TripsModal`'s local `visBusy` state with a value derived from the store's `syncStatus`.
2. Extend the "Saving…" label to the two toggle buttons, not just "Save"; disable the password input too.
3. Test (remount mid-request shows busy).
4. `CLAUDE.md` + this changelog.

## Solution

No new state was needed — `syncStatus: 'syncing'` already exists for exactly this window and is already global. The bug was purely that the component shadowed it with a second, component-local copy that couldn't survive a remount. Deriving instead of duplicating is both the smaller change and the correct fix.

## Testing

- `npx tsc --noEmit`, `npm run lint`, `npm run build` — clean.
- `npm test` — 274/274 (up from 273). New: `TripsModal.test.tsx` renders a fresh instance with `syncStatus: 'syncing'` pre-set in the store (simulating a reopen mid-request) and asserts the button is disabled and reads "Saving…".
- `npx playwright test` — 14/14, unaffected (the existing visibility e2e spec doesn't close/reopen the modal mid-request).

## Summary

`TripsModal`'s visibility-toggle busy state now comes from the store's `syncStatus` instead of a local flag that forgot an in-flight request on remount, closing the last accepted v2 cloud sync gap. All items from `20260914_cloud_sync_known_gaps.md` and this session's `/code-review` are now resolved. 274/274 unit tests and 14/14 e2e pass; nothing committed.
