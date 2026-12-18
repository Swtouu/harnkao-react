# Public cloud share links join live sync

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-12-18             |
| Ticket         | N/A                    |
| Severity       | High                   |
| Author         | Claude Code            |

## Topic
Public cloud-synced trips shared via Copy/Shorten now use live `?t=` links, and opening a shared cloud trip starts pull/subscribe so friends' edits sync back to an already-open owner tab.

## Issues Found
- `ShareModal.buildUrl` only emitted `?t=<id>` when `cloudSync && visibility === 'private'`; a public cloud trip still used `encodeTrip` → `?d=` snapshot.
- `shareService.encodeTrip` omits `cloudSync`/`visibility`, so a `?d=` opener never joined push/subscribe.
- `tripStore.loadSharedTrip` only `set({ current })` and never called `loadCloudTrip`/`startPolling`, so even a `?t=` pull that restored `cloudSync` did not reliably subscribe.
- Shortened links are TinyURL of `buildUrl()` — same failure for full and short public-cloud shares.

## Impact
UX / multi-device sync: owner enables cloud sync, shares the trip, friend adds expenses; owner's open page stays stale because the friend never `pushTrip`s. Private password gating was not broken for true private trips, but public cloud share defeated the point of sync.

## Changes
- `src/components/ShareModal.tsx` — `buildUrl` returns `?t=<id>` whenever `cloudSync` is on; UI copy distinguishes private / live cloud / offline `?d=`.
- `src/store/tripStore.ts` — `loadSharedTrip` mirrors `switchTrip` leave-trip hygiene (`flushPendingPush`, cancel retry, drop prior poll), sets current under `skipDirtyTracking`, then calls `loadCloudTrip(t)`.
- Tests: `ShareModal.test.tsx`, `tripStore.test.ts`, new `e2e/public-cloud-share-link.spec.ts`.

## Features / Behaviour
- Cloud-synced **public** trip: Copy/Shorten produce `?t=<id>`; opener pulls without a password dialog and joins SSE/poll.
- Cloud-synced **private** trip: still `?t=<id>` with password prompt via `PullSharedTripModal` (unchanged auth).
- Local-only trip: still `?d=` embedded snapshot (unchanged).

## Plan / Phases
1. Fail unit tests for public-cloud `?t=` share and `loadSharedTrip` → `subscribeTrip`.
2. Implement ShareModal + `loadSharedTrip` fixes.
3. Add Playwright coverage for share URL shape, shorten payload, and remote poll apply after `?t=` open.
4. Changelog + PR.

## Solution
Prefer live cloud id links for every cloud-synced trip (not only private), and always enter `loadCloudTrip` after loading a shared trip so pull + `subscribeTrip` run. Avoided stuffing `cloudSync` into `?d=` payloads: a snapshot URL would still start stale until pull, and public cloud already trusts trip id as bearer secret — same as `?t=`.

## Testing
- `npx vitest run src/components/ShareModal.test.tsx src/store/tripStore.test.ts`
- `npx playwright test e2e/public-cloud-share-link.spec.ts e2e/private-share-link.spec.ts e2e/share.spec.ts`

## Summary
Public cloud shares no longer embed a dead `?d=` fork. They share `?t=<id>` like private trips (password still only when private), and `loadSharedTrip` joins cloud pull/subscribe so remote edits reach an open owner tab.
