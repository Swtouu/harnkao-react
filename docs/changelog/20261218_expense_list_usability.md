# Expense list usability: sidebar, search/filter/sort, collapse, undo delete

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-12-18             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic
Adds a persistent expense list (sidebar on desktop, dialog on mobile) with search/filter/sort and running totals, collapsible expense cards, and an Undo action on delete — addressing the usability pain of scrolling through many transactions.

## Issues Found
- With many expenses, `TripScreen` (`src/screens/TripScreen.tsx`) rendered every `ExpenseCard` as a tall, fully-expanded form with no way to jump to a specific one or see totals/dates at a glance.
- Deleting an expense (`ExpenseCard`'s `✕` button) was irreversible in the UI — no undo.
- The mobile viewport (<1000px) had no equivalent list view at all.

## Impact
UX only — no data integrity, security, or performance impact. The fix reduces scrolling and the risk of an unrecoverable accidental delete on trips with many expenses.

## Changes
- **New** `src/services/expenseListService.ts` — pure helpers: `expenseTHB`, `filterExpenses`, `sortExpenses`, `groupByDate`, `sumTHB`, `formatDayLabel`.
- **New** `src/components/ExpenseList.tsx` — the shared list body (header, total, search/payer/category filters, sort select, grouped-by-date or flat rows), used both in the sidebar and the mobile dialog.
- **Changed** `src/store/tripStore.ts` — added `restoreExpense(expense, index)`, splicing a removed expense back at its original index; no-ops if that id is already present.
- **Changed** `src/store/toastStore.ts` / `src/components/Toast.tsx` — `show(msg, action?)` now accepts an optional `{ label, onClick }`, rendering a clickable action button and extending the auto-dismiss to 5s.
- **Changed** `src/components/ExpenseCard.tsx` — delete now shows an Undo toast; added an optional `collapsed`/`onToggleCollapsed` prop pair rendering a one-line summary view.
- **Changed** `src/screens/TripScreen.tsx` — renders the sidebar (desktop) and a "📋 List" dialog (mobile), owns collapse state and the "Collapse all"/"Expand all" toolbar button.
- **Changed** `src/index.css` — sidebar/list/collapsed-card/toast-action styles; also compressed every decorative `/* ═══ … ═══ */` section-header comment in this file to one line.
- **Fixed** `e2e/expense-fields.spec.ts`, `e2e/currency.spec.ts` — two pre-existing tests used an unscoped `getByRole('button', { name: '<digits>' })`/`getByText('$9.00')` that became ambiguous once sidebar rows (now visible by default in e2e's desktop viewport) could contain matching text; scoped both to their intended container.

## Features / Behaviour
- A sticky sidebar (desktop, ≥1000px) lists every expense with description, date, payer, category emoji, and amount; shows an item count and a running THB total (plus display-currency equivalent) that narrows to match any active filter.
- Search (desc/notes), payer filter, category filter (AND'd together), and sort (oldest/newest/highest amount/as-entered) — sorting by date groups rows under a day heading with its own subtotal.
- Clicking a row expands that card if collapsed, highlights it, and scrolls it into view.
- Below 1000px the sidebar is hidden; a "📋 List" button opens the identical list in a dialog that closes itself on picking a row.
- "Collapse all"/"Expand all" (shown once there are 2+ expenses) folds every card to a one-line summary; any single card can also be collapsed/expanded on its own via a new `⌃` button.
- Deleting an expense shows "Expense deleted" with an "Undo" action that restores it at its original position.

## Plan / Phases
1. Write failing unit tests for the new service, store action, toast action, card collapse/undo, and the list component/`TripScreen` wiring (TDD).
2. Implement `expenseListService.ts`, `tripStore.restoreExpense`, `toastStore`/`Toast` action support.
3. Implement `ExpenseList.tsx`, extend `ExpenseCard.tsx` and `TripScreen.tsx`.
4. Add CSS.
5. Add e2e coverage; fix the two pre-existing specs it broke by introducing ambiguous locators.
6. Update `CLAUDE.md`.

## Solution
Kept the list's logic (filter/sort/group/total) as pure, independently-tested functions in a service module rather than inline in the component, so the sidebar and the mobile dialog can share one `ExpenseList` component with zero duplication. Collapse state lives in `TripScreen`, not `ExpenseCard`, since only the screen knows about "collapse all" and which cards are currently visible; `ExpenseCard` just renders whatever `collapsed` prop it's given. Undo reuses the existing toast rather than a separate confirmation dialog, matching the app's existing lightweight-feedback pattern (e.g. the cloud-sync toasts already documented in `CLAUDE.md`).

## Testing
- `node_modules/.bin/tsc --noEmit` — clean.
- `npm run lint` — clean.
- `npx vitest run` — 448/448 passing across 36 files (up from 381/34).
- `CI=true npx playwright test` — 50/50 passing (up from 48 pre-existing + 2 fixed).
- Manually verified via `npm run dev` is still pending on the user's machine; not run in this environment.

## Summary
Added a searchable, filterable, sortable expense list — shown as a sticky sidebar on desktop and a dialog on mobile — plus collapsible expense cards and an Undo action on delete, to cut down on scrolling through long trips. All changes are additive and covered by new unit and e2e tests; two pre-existing e2e tests needed their locators scoped more precisely after the new sidebar introduced text-matching ambiguity. Full suite (unit + e2e + typecheck + lint) is green.
