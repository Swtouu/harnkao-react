# Toggle: auto-apply a friend's changes, or confirm first

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-16             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic

Cloud sync previously always applied another device's changes the moment a poll picked them up, with no way to review them first. A new toggle lets a user hold incoming changes for manual confirmation instead.

## Issues Found

- `tripStore.ts`'s `startPolling` always called `applyRemoteTrip(remote)` directly on any non-echoed poll update — a collaborator's edit replaced the local view instantly, mid-session, with no way to see what changed or decline it.
- No setting existed to change this behavior; it was hardcoded.

## Impact

- **UX**: a user actively editing a trip (e.g. mid-way through entering an expense) could have their screen change under them the moment a friend on another device pushed an edit, with no warning.

## Changes

`src/store/tripStore.ts`:
```diff
  interface TripStore {
    ...
    pendingPassword: string | null
+   // when false, an incoming poll update is held in pendingRemoteTrip instead of applied
+   autoApplyRemote: boolean
+   pendingRemoteTrip: Trip | null
    ...
    applyRemoteTrip: (trip: Trip) => void
+   setAutoApplyRemote: (enabled: boolean) => void
+   applyPendingRemoteTrip: () => void
+   dismissPendingRemoteTrip: () => void
  }
```
Initial state reads the previously-saved choice: `autoApplyRemote: localStorage.getItem('hk_autoapply') !== '0'` (defaults to `true`, matching prior behavior for anyone who never touches the new setting). `setAutoApplyRemote` writes to the same key.

`startPolling`'s `onChange` callback now branches:
```diff
  remote => {
    const s = useTripStore.getState()
    if (s.syncStatus !== 'idle' || isPending(tripId) || s.current.id !== tripId) return
-   s.applyRemoteTrip(remote)
+   if (s.autoApplyRemote) { s.applyRemoteTrip(remote); return }
+   if (stableStringify(remote) !== stableStringify(s.current)) useTripStore.setState({ pendingRemoteTrip: remote })
  },
```
The toggle deliberately only gates the ongoing poll-tick path — `unlockCurrentTrip`'s post-unlock pull and `loadCloudTrip`'s initial pull on switching to/opening a trip still apply immediately (there's nothing "in progress" to interrupt when a trip is first opened or unlocked, and always showing the freshest data at that point is unambiguously correct).

New UI: `src/components/RemoteChangeBanner.tsx` — renders nothing when `pendingRemoteTrip` is null; otherwise shows "👥 A friend made changes to this trip." with **Apply** (`applyPendingRemoteTrip`) / **Dismiss** (`dismissPendingRemoteTrip`) buttons. Mounted in `App.tsx`'s `<main>`, above the active tab's screen.

`src/components/TripsModal.tsx` — new checkbox in the cloud-sync section: "Auto-apply a friend's changes when they sync", bound to `autoApplyRemote`/`setAutoApplyRemote`. Shown whenever `cloudEnabled` is true (it's a global preference, not tied to whichever trip happens to be open).

`pendingRemoteTrip` is reset to `null` alongside every existing `pendingPassword: null` reset (`switchTrip`, `deleteTrip`, `clearAllData`) so a stale banner from a trip the user has since left can't linger.

## Features / Behaviour

- **Default** (toggle on, unchanged from before): a friend's synced change applies immediately on the next poll tick (≤4s).
- **Toggle off**: a friend's change is held; the `RemoteChangeBanner` appears until the user taps Apply (adopts it) or Dismiss (keeps the local view, drops the held copy — the *next* poll tick, if still different, re-surfaces the banner with fresh data).
- The setting is **local to the device**, not synced through the trip's cloud data — two collaborators can each choose independently how they want incoming changes handled on their own screen.

## Plan / Phases

1. Confirm the toggle's exact semantics with the user (auto-apply-vs-confirm on *incoming* changes, rather than auto-push-vs-manual for *outgoing* edits, or a combined single switch) — resolved via `AskUserQuestion` before writing any code.
2. Add `autoApplyRemote`/`pendingRemoteTrip` state and the three new actions to `tripStore.ts`.
3. Branch `startPolling`'s poll-tick handler.
4. Build `RemoteChangeBanner.tsx`, mount it in `App.tsx`.
5. Add the checkbox to `TripsModal.tsx`, plus matching CSS (`.checkbox-row`, `.remote-change-banner`).
6. Tests + full verification.

## Solution

Made this a **global, local-only** setting rather than a per-trip, synced one — matching the "three similar lines over premature abstraction" preference already established for this codebase, and avoiding the question of what it should mean for a setting to sync across devices when its entire purpose is to control what *this* device does with incoming changes. The poll-tick-only gating (not initial load/unlock) mirrors an invariant `tripStore.ts` already leans on elsewhere: there's a meaningful difference between "the user is actively looking at this trip and an update just arrived" (worth a confirmation) versus "the user just opened this trip" (nothing to interrupt, show the latest data).

## Testing

- `src/store/tripStore.test.ts` — new `describe('autoApplyRemote toggle', ...)` block: applies immediately when on (default), holds in `pendingRemoteTrip` when off, ignores an echoed no-op poll even when off, `applyPendingRemoteTrip`/`dismissPendingRemoteTrip` behavior, and `setAutoApplyRemote` persisting to `localStorage`.
- `src/components/RemoteChangeBanner.test.tsx` (new) — renders nothing with no pending trip; Apply switches `current` and hides the banner; Dismiss drops the pending trip without applying it.
- `src/components/TripsModal.test.tsx` — new tests: the checkbox reflects the store value and toggling it persists to `localStorage`; it's absent entirely when cloud sync is disabled.
- Full suite: `tsc --noEmit` (both configs), `npm run lint`, `npm test` (294/294), `npm run build`, `npx playwright test` (14/14) — all pass.

## Summary

Cloud sync previously always applied a collaborator's changes the instant a poll noticed them, with no way to review first. A new local, per-device toggle ("Auto-apply a friend's changes when they sync", on by default — no behavior change for anyone who doesn't touch it) lets a user instead hold incoming changes behind a confirmation banner, gated only on the ongoing poll path so opening or unlocking a trip still always shows the latest data immediately.
