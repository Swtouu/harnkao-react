# Trip visibility badge in header

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-17             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic
Shows the current trip's cloud-sync visibility ("🌐 Public" / "🔒 Private") as a small pill in the header's top-right, so the state from `docs/changelog/20260917_public_trip_confirm.md`'s confirmation dialog stays visible at a glance, not just inside the "My Trips" modal.

## Issues Found
- Before this change, a trip's public/private state was only visible by opening the "My Trips" modal — no persistent on-screen indicator.

## Impact
UX only: no access-control or data change. Lets a user notice at a glance that a trip is public (and therefore link-accessible with no password, per `CLAUDE.md`'s "Receipt attachments" section) without opening a modal.

## Changes
- `src/components/AppHeader.tsx` — reads `cloudEnabled`, `current.cloudSync`, `current.visibility` from `tripStore`; renders a `.visibility-pill` span ("🌐 Public" / "🔒 Private") in `header-actions`, shown only when the trip has cloud sync on.
- `src/index.css` — `.visibility-pill` styled to match the existing `.currency-pill`/`.theme-toggle` header controls; `@media (max-width: 560px)` now wraps `.header-top` and gives `.header-actions` its own line — a 4th action item pushed the row past 375px width with no wrap, confirmed by a failing e2e assertion before this was added.

## Features / Behaviour
The header's top-right now shows the trip's visibility whenever cloud sync is on for it; hidden entirely for a non-cloud-synced trip, where visibility is meaningless.

## Plan / Phases
1. Unit tests in `AppHeader.test.tsx` for hidden/public/private states (red).
2. Implement the pill + CSS (green).
3. Extend `e2e/cloud-sync.spec.ts`'s existing public↔private round trip to assert the pill's text at each step.

## Solution
Read the same three store fields `TripsModal` already uses for its own visibility controls, rendered as a plain `<span>` pill matching the header's existing pill/badge styling — no new component, no new state.

## Testing
- `npm test -- --run` — 353/353 unit passing (3 new cases in `AppHeader.test.tsx`).
- `npx playwright test` — 43/43 e2e passing (`cloud-sync.spec.ts`'s round-trip test extended with 3 pill assertions, plus a new 375px-viewport test asserting no horizontal overflow — verified it fails without the media-query fix).
- `tsc --noEmit`, `npm run lint` — clean.

## Summary
Added a small "🌐 Public"/"🔒 Private" pill to the header's top-right, visible whenever a trip has cloud sync on, so its visibility state doesn't require opening "My Trips" to check. A follow-up fixed a mobile-width overflow the pill introduced (`.header-top` now wraps below 560px) once caught by a new e2e viewport test.
