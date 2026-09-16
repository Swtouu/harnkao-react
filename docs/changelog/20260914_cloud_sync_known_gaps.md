# v2 Cloud Sync — Close the Three Known Gaps

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-14             |
| Ticket         | N/A                    |
| Severity       | Medium                 |
| Author         | Claude Code            |

## Topic
Closes the three gaps left open at the end of the v2 cloud sync Phase 1 session (`docs/handoff/20260914_V3_detail.md`): no UI for `setVisibility`, no auto-retry on a permanent sync error, and a locally-deleted cloud-synced trip left its Supabase row orphaned.

## Issues Found
- `src/store/tripStore.ts` — `setVisibility` existed but nothing called it; no UI ever offered the public/private toggle.
- `src/store/tripStore.ts:377` (`pushNow`) — a push failure set `syncStatus: 'error'` with no path back to `'idle'` short of another local edit or a reload; a tab left open after a transient network blip stayed stuck.
- `src/store/tripStore.ts:95` (`deleteTrip`) — removed the local `hk_trip_{id}` entry but never called the Supabase API, so a cloud-synced trip's row (and any private-trip password hash) outlived its local deletion.
- (Found while implementing gap 1) `setVisibility`'s original body pushed `current` — with its *old* `visibility` field — while passing the *new* value only via the API's `opts.visibility`. The Postgres `visibility` column and the `data` jsonb blob would disagree; another device pulling `data` would render the stale value.
- (Found while implementing gap 1) `setVisibility`'s final `set(...)` wrote to `current` without the module's `skipDirtyTracking` guard, so the dirty-tracking subscriber (`tripStore.ts:454`) immediately re-marked the trip pending and rescheduled a push — `syncStatus` never actually settled at `'idle'`.
- (Found in review, gap 2) The first retry implementation had two bugs: (a) `switchTrip` cleared everything else (`unsubscribePoll`, `flushPendingPush`) but not the armed retry timer — switching away from a failed trip and back within 5s could apply a retry meant for stale state; (b) the retry had no cap, so a genuinely offline session would retry every 5s forever, which is exactly the "fire needlessly while offline" failure mode the design was supposed to avoid.
- (Found via `/scrutinize`, blocker) `setVisibility` awaited `pushTrip` then unconditionally wrote the result to `current` — with no check that the user hadn't switched to a different trip while the request was in flight (`TripsModal`'s backdrop-click-to-close doesn't cancel the pending call). A slow "make private"/"make public" request completing after the user switched trips would silently snap `current` back to the old trip's data, and the `requiresPassword` branch would set `pendingPassword` to the old trip's id, misdirecting `PasswordPromptModal`'s unlock call.
- (Found via `/scrutinize`, major) `pushNow`'s `.catch` set `syncStatus: 'error'` (and armed a retry) unconditionally, with no check that the failed push belonged to the still-active trip. `switchTrip`'s `flushPendingPush()` fires a push for the trip being left *before* the trip switch completes; if that flushed push later fails, the `.catch` would stamp `'error'` onto the newly-active (and otherwise healthy) trip, showing "ran into a problem" for a trip that never had one and silently halting its polling (`startPolling`'s gate drops updates whenever `syncStatus !== 'idle'`).

## Impact
- **UX**: a trip could be cloud-synced but never made private, or stuck showing a sync error indefinitely with no user-visible recovery path.
- **Data integrity**: the visibility double-write bug (caught before shipping) would have let a trip's server-side access control and its synced content disagree — a real security-adjacent correctness bug, not just cosmetic.
- **Storage/privacy**: deleted trips' rows (including password hashes for ever-private trips) would persist in Supabase indefinitely with no local record to prompt cleanup.

**Known gap carried forward (accepted, not fixed here):** a private trip deleted locally with no live session (`deleteCloudTrip` returns `requiresPassword`) still leaves its row orphaned, and `deleteTrip` ignores that result — the trip vanishes locally with no indication to the user that the cloud row survived. Narrower than the original gap, but not eliminated; would need its own UX (e.g. a confirmation/retry prompt) to close.

## Changes

**`src/store/tripStore.ts`**
- `setVisibility(visibility, password?)`: builds `next = { ...current, visibility }`, pushes `next` (not `current`) so the blob and the column agree; on success, applies `next` to `current` under `skipDirtyTracking = true` so the confirmed-pushed state doesn't get treated as a fresh local edit. Wrapped in `try/catch`, sets `syncStatus: 'error'` on failure. Return type changed `Promise<void>` → `Promise<boolean>`, matching `unlockCurrentTrip`'s existing success/failure convention. Captures `tripId` before the `await` and re-checks `get().current.id === tripId` after it resolves/rejects before writing any state, so a trip switch mid-request can't clobber whatever trip is active by completion time.
- `pushNow`'s `.catch` now schedules a retry via a new module-level `retryTimer`/`retryCount`, firing `pushNow(tripId)` again after `PUSH_RETRY_MS` (5000ms), capped at `MAX_PUSH_RETRIES` (3) so a genuinely offline session doesn't retry forever. The counter resets to 0 on a successful push and on any fresh local edit (a new edit gets a fresh retry budget). `switchTrip` and `cancelPendingPush()` (used by `deleteTrip`/`clearAllData`) both call `cancelRetry()`, which clears the timer *and* the counter, so an already-armed retry timer for a trip that's no longer active can never fire against whatever trip is current by the time it would. The `.catch` itself also re-checks `current.id === tripId` before touching `syncStatus` or arming a retry, covering the case where the failing push is a `flushPendingPush()` call still in flight at the moment of the switch (the armed-timer guard alone doesn't cover this, since there's no timer to cancel yet).
- `deleteTrip(id)`: reads the trip's `cloudSync` flag from `hk_trip_{id}` *before* removing it, then calls `deleteCloudTrip(id)` (fire-and-forget, `.catch`-swallowed) when it was true and `cloudEnabled`. Scoped to `deleteTrip` only — `clearAllData`'s bulk local reset does not attempt bulk cloud deletion (out of scope, would need its own confirmation UX).

**`src/services/cloudSyncService.ts`**
- New `deleteCloudTrip(id)`: `DELETE /api/trip?id=`, mirrors `pushTrip`/`pullTrip`'s `requiresPassword`-instead-of-throw convention on 401; treats 404 (row already gone) as success rather than an error.

**`api/trip.ts`**
- Added `DELETE` to the allowed methods. `DELETE ?id=` 400s with no id, 404s for an unknown trip, requires `x-trip-session` for a private trip (401 without one, same check as GET/POST), otherwise deletes the row and calls `revokeSessions` so any outstanding session tokens for that trip stop working, then returns 204.

**`src/components/TripsModal.tsx`**
- Cloud-sync section now shows, for a trip with `cloudSync` on: "🔒 Private — make public" (calls `setVisibility('public')` directly) or "🌐 Public — make private" (reveals an inline password field, submits via `setVisibility('private', password)`). Failures show a toast (`useToastStore`) rather than throwing into the void.

## Features / Behaviour
- Users can now toggle a cloud-synced trip between public and private from the "My Trips" modal.
- A push that fails due to a transient issue now retries automatically, up to 3 times 5s apart; the tab no longer needs a reload or another edit to recover from a brief blip. If all 3 fail, `syncStatus` stays `'error'` (existing reload/next-edit recovery still applies).
- Deleting a cloud-synced trip locally now also deletes its Supabase row (best-effort, silent on failure — see the known gap below).

## Plan / Phases
1. Store-layer fixes (`setVisibility` correctness + `Promise<boolean>`, push retry, `deleteTrip` cloud call).
2. New `deleteCloudTrip` in `cloudSyncService.ts`.
3. New `DELETE` handler in `api/trip.ts`.
4. `TripsModal.tsx` UI for the visibility toggle.
5. Regression tests at each layer (store, service, API, e2e).
6. Docs: this changelog, `CLAUDE.md` refresh (test count, `v2 cloud sync` section, localStorage key table, "Remaining work").

## Solution
Kept each fix as close as possible to the existing Phase 1 patterns rather than introducing new ones: the retry reuses the same module-level-timer idiom as `pushTimer`/`unsubscribePoll`; `deleteCloudTrip` mirrors `pushTrip`/`pullTrip`'s result-shape convention instead of throwing; the visibility UI reuses `TripsModal`'s existing modal-row markup and `unlockCurrentTrip`'s boolean-return pattern rather than inventing a new one. The `setVisibility` blob/column mismatch was caught by review before writing any tests against it, avoiding tests that would have encoded the bug as correct behavior.

Considered and rejected: an *unbounded* fixed-interval retry (the first implementation — caught in review: it would retry every 5s forever while genuinely offline, the exact failure mode the design was meant to avoid; fixed by capping at 3 attempts with a counter that resets on success or a fresh edit); a poll-tick-gated retry (discarded because a poll tick never fires for a trip whose row doesn't exist yet — e.g. the very first push failing, the most common failure shape); making `clearAllData` also bulk-delete cloud rows (out of scope — no confirmation UX exists for "delete N trips from the cloud" and the existing gap was scoped to single-trip deletion only).

## Testing
- `src/store/tripStore.test.ts` — new tests: retry fires and succeeds after a failed push (fake timers); retry gives up after 3 attempts instead of looping forever offline; a retry armed for a trip is cancelled once the user switches away from it; a flushed-but-still-in-flight push that later fails does not stamp `'error'` onto a trip switched to in the meantime; `setVisibility` pushes the trip blob with the new visibility and applies it only on success; `setVisibility` sets `locked`/returns `false` on `requiresPassword`; `setVisibility` sets `error`/returns `false` and leaves `current.visibility` untouched on a throw; `setVisibility` does not clobber a trip switched to while its push was still in flight (deferred-promise test); `deleteTrip` calls `deleteCloudTrip` only for a trip that had `cloudSync` on.
- `src/services/cloudSyncService.test.ts` — new tests for `deleteCloudTrip`: success clears the session token, 404 is treated as success, 401 returns `requiresPassword`, any other failure throws.
- `api/trip.test.ts` — method-guard test updated (`DELETE` is now allowed; guard test now checks `PUT`); new `describe('api/trip — DELETE', ...)`: requires id, 404 unknown trip, deletes a public trip with no session, 401s a private trip with no session, deletes a private trip with a valid session and revokes its sessions.
- `e2e/cloud-sync.spec.ts` — new spec: enable cloud sync, make the trip private (fills the inline password field), verify the button flips to "make public", toggle back, verify it flips again.
- The two `/scrutinize`-found regression tests were verified against the pre-fix code by temporarily reverting both guards and re-running: both failed as expected (`syncStatus` was `'error'` instead of `'idle'`; `current.id` was the old trip instead of the switched-to one), confirming they actually exercise the bug rather than passing regardless.
- Full gate run and green: `tsc --noEmit`, `npm run lint`, `npm test` (252/252, up from 233), `npx playwright test` (14/14, up from 13), `npm run build`.

## Summary
Closed all three known gaps from the prior session's v2 cloud sync Phase 1 handoff: a public/private toggle UI, bounded auto-retry on a failed push, and Supabase row cleanup on local trip deletion. Along the way, caught and fixed four real correctness bugs before they shipped: `setVisibility` would have written mismatched visibility to the Postgres column vs. the synced data blob (caught pre-test); the first retry implementation could both retry forever while offline and apply a stale retry after a fast trip-switch-and-back (caught in review); and a `/scrutinize` pass then found that both `setVisibility` and `pushNow`'s failure path could clobber/mis-stamp state on whichever trip is active if the user switches trips while a request is still in flight — fixed with a staleness guard on both, verified against the pre-fix code. All layers (store, service, API, UI, e2e) have regression coverage; full test/build gate is green. Nothing is committed — that remains the user's step per this repo's git rules.
