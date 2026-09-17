# Recurring expenses (repeat across days)

| Field    | Value    |
|----------|----------|
| Date     | 2026-09-17 |
| Ticket   | N/A |
| Severity | Low |
| Author   | Claude Code |

## Topic
Lets a user clone an expense onto every following day up to a chosen end date, instead of re-entering the same split (e.g. a daily breakfast) once per day.

## Issues Found
None — new feature. Previously the only way to repeat an expense across multiple days was manual re-entry or repeated use of the existing "⧉ duplicate" button plus editing each clone's date by hand.

## Impact
No impact if left unadded beyond the missing convenience for multi-day trips with daily recurring costs.

## Changes
- `src/store/tripStore.ts` — new `repeatExpense(id, untilDate)` action: clones the expense at `id` onto every day strictly after its own `date`, up to and including `untilDate`, each clone getting a new id and only its `date` changed, inserted in list order right after the original. No-op when the expense has no date, when `untilDate` is on or before it, or when `id` doesn't match any expense. Resets `settledTransfers` (balance-affecting, same invariant as `duplicateExpense`/`addExpense`).
- `src/components/ExpenseCard.tsx` — new `🔁` button (disabled when the expense has no date) opens an inline `.repeat-row`: a `DatePicker` pre-filled to the day after the expense's own date (so it opens on the right month instead of today's), plus "Repeat"/"Cancel" buttons.
- `src/index.css` — `.repeat-row` layout class.

## Features / Behaviour
- "🔁" button next to the existing "⧉" duplicate button on each expense card; disabled with a tooltip ("Set a date first to repeat") until the expense has a date.
- Clicking it opens an inline end-date picker pre-filled to the next day; confirming clones the expense for every day up to and including the chosen end date.
- Clones carry over every field unchanged except the date (amount, payer, split, category, notes).
- Canceling closes the picker with no change.

## Plan / Phases
1. Unit tests for `repeatExpense` in `tripStore.test.ts` (all scenarios — cloning range, field carry-over, distinct ids, no-op cases, `settledTransfers` reset) — written first, confirmed failing.
2. Implement `repeatExpense` in `tripStore.ts` to pass those tests.
3. Unit tests + implementation for the `ExpenseCard.tsx` UI (button disabled state, repeat flow, cancel).
4. E2e test in `e2e/expense-fields.spec.ts` covering the realistic flow end-to-end through the real `DatePicker` UI.
5. Update `CLAUDE.md` (test counts, tripStore/ExpenseCard architecture notes).

## Solution
Followed the existing `duplicateExpense` pattern in `tripStore.ts` (same shallow-clone + splice-insert shape, same `settledTransfers` reset) rather than introducing a separate "template" concept — a plain date-range clone is the simplest solution that covers the stated use case (a daily cost across a multi-day trip) without a new data model concept. The picker pre-fills to the next day (rather than opening empty) so it lands on the expense's own month instead of `DatePicker`'s default of today's month, which would otherwise force the user to navigate months manually for a past or future trip.

## Issues Found (post-implementation review)
- `repeatExpense`'s original id scheme assigned clone ids as `Date.now() + offset` — an *ascending* block of future millisecond values. Any expense added while the real clock hadn't yet advanced past the top of that block would collide (same id reused by two different expenses), silently corrupting `updateExpense`/`removeExpense` (both match by id, so one edit/delete would hit both). Caught by the advisor before commit, not by the original test suite — the tests ran under a `Date.now()` mock that increments by 1 per call, which coincidentally never revisits a used value and so couldn't expose the collision.

## Changes (addendum)
- `src/store/tripStore.ts` — `repeatExpense` now assigns clone ids by counting *down* from `Date.now()`, skipping any id already in use. Descending ids stay below every future add's `Date.now()`-based id by construction (time only moves forward), eliminating the collision class entirely rather than just shrinking its odds.
- `src/store/tripStore.test.ts` — added a deterministic regression test that mocks the exact worst case (the original add, the repeat call, and a later add all land within a few ms of each other) and asserts every id stays unique.

## Testing
- `npx vitest run src/store/tripStore.test.ts -t repeatExpense` — 7/7 passing (written first as failing tests, per this project's TDD workflow).
- `npx vitest run src/components/ExpenseCard.test.tsx` — 18/18 passing (3 new: disabled state, full repeat flow, cancel).
- `npx playwright test e2e/expense-fields.spec.ts` — 5/5 passing (2 new: full repeat flow through the real UI, disabled-until-dated).
- Full suite: `npm test -- --run` — 317/317 unit; `npx playwright test` — 39/39 e2e.
- `node_modules/.bin/tsc --noEmit`, `npm run lint`, `npm run build` — all clean.

## Summary
Added a "🔁 repeat" action to expense cards that clones an expense onto every day up to a chosen end date, reducing re-entry for daily recurring costs on multi-day trips. Built test-first per the project's TDD workflow (unit tests for all scenarios, then implementation, then an e2e test for the real flow); full suite (316 unit / 39 e2e) and typecheck/lint/build all pass.
