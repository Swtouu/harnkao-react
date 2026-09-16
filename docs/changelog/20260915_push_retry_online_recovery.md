# Resume a push on browser reconnect after retries are exhausted

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-15             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic

Closes the last of the accepted gaps from `20260914_cloud_sync_known_gaps.md`: after a push fails all 3 auto-retries, `syncStatus` stayed `'error'` with no further recovery until another local edit or a reload.

## Issues Found

- `src/store/tripStore.ts`'s `pushNow` bounds its retry chain to `MAX_PUSH_RETRIES` (3), by design — but once exhausted, nothing else ever clears the resulting `'error'` state. A trip left open, offline, with no further edits stayed unsynced indefinitely even after connectivity returned.

## Impact

Data staleness only for a narrow case (an outage longer than ~15s of retries, with no further edits made on the same device before the tab is closed or reopened). Not a data-loss bug — the pending local edit is preserved (`hk_pending_{tripId}`) and would push on the next reload or edit — but the user has no signal it's still unsynced and no way to trigger a retry short of reloading.

## Changes

- `src/store/tripStore.ts` — added a module-level `window.addEventListener('online', ...)`: when it fires, if the active trip has cloud sync on, `syncStatus` is `'error'`, and it still has a pending edit, the retry counter resets and `pushNow` runs immediately.

## Features / Behaviour

A trip stuck in `'error'` after exhausting its 3 retries now resumes syncing on its own as soon as the browser's `online` event fires (reconnecting Wi-Fi, leaving airplane mode, etc.), with no user action needed. Nothing changes for a trip that isn't in `'error'`, has no pending edit, or doesn't have cloud sync on — the listener no-ops for those.

## Plan / Phases

1. Add the `online` listener alongside the existing retry-timer module state in `tripStore.ts`.
2. Tests (resumes on `online`; no-ops when nothing pending / not in error).
3. `CLAUDE.md` + this changelog.

## Solution

The existing 3-attempt/5s-apart retry chain is correctly bounded for a *transient* blip — looping forever while genuinely offline would be pointless. The gap was specifically the case where connectivity actually returns after the chain gives up: the browser's `online` event is the standard signal for exactly that, needs no polling, and reuses the same `pushNow`/retry-counter machinery already in place rather than adding a second retry mechanism.

## Testing

- `npx tsc --noEmit`, `npm run lint`, `npm run build` — clean.
- `npm test` — 268/268 (up from 266). New: a trip exhausts all 3 retries, an `online` event fires, and the push resumes and succeeds; a control test confirms `online` is a no-op when sync isn't in `'error'` or there's nothing pending.
- `npx playwright test` — 14/14, unaffected (no e2e spec drives browser connectivity events).

## Summary

A push that exhausted its 3 auto-retries no longer stays stuck in `syncStatus: 'error'` indefinitely — a `window` `online` event now resumes it automatically, closing the last of the three accepted v2 cloud sync gaps from `20260914_cloud_sync_known_gaps.md`. 268/268 unit tests and 14/14 e2e pass; nothing committed.
