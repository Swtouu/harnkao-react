# CSV export

| Field    | Value    |
|----------|----------|
| Date     | 2026-09-17 |
| Ticket   | N/A |
| Severity | Low |
| Author   | Claude Code |

## Topic
Adds a CSV export option for a trip's expense list, alongside the existing PDF/PNG exports on the Summary tab.

## Issues Found
None — this is a new feature, not a bug fix. The app previously offered no way to get expense data into a spreadsheet; PDF/PNG are both visual/print-oriented and not machine-readable.

## Impact
No impact if left unadded beyond the missing convenience — users wanting to analyze or archive expenses in Sheets/Excel had no supported path.

## Changes
- `src/services/exportService.ts` — new `exportCSV(trip)`: builds a comma-escaped CSV (header row + one row per expense: date, description, category, amount, currency, THB equivalent, payer, split description), prefixes a UTF-8 BOM (`﻿`) for Excel compatibility, and triggers a download named `{trip_slug}_expenses.csv` via an object URL, following the same `URL.createObjectURL` + delayed `revokeObjectURL` pattern as `exportPDF`.
- `src/screens/SummaryScreen.tsx` — imports `exportCSV`, adds a `handleExportCSV` handler and a "📄 CSV" button next to the existing "🖨 PDF"/"🖼 PNG" buttons in `.export-bar`.

## Features / Behaviour
- New "📄 CSV" button on the Summary tab's export bar.
- Each row: `Date, Description, Category, Amount, Currency, Amount (THB), Paid by, Split with`. Cells containing a comma, quote, or newline are quoted per standard CSV escaping.
- `Amount (THB)` is left blank when the expense's `currencyRate` is unavailable (matches the existing rate-unavailable handling elsewhere, e.g. `SummaryScreen`'s settlement exclusion).
- Custom splits render as `Person amount; Person amount`; equal splits render as a semicolon-joined name list (both reuse the same formatting logic as the PDF export's expense table).

## Plan / Phases
1. Add `exportCSV` to `exportService.ts`.
2. Wire the button into `SummaryScreen.tsx`.
3. Unit tests (`exportService.test.ts`) covering filename, row shape/THB conversion, comma-quoting, and the missing-rate blank case.
4. E2e test (`e2e/export.spec.ts`) covering the real download and file contents.
5. Update `CLAUDE.md` (test counts, Export section, e2e test list).

## Solution
Followed the existing `exportPDF`/`exportPNG` pattern in `exportService.ts` rather than introducing a CSV library — the format is simple enough (one flat table, no nested structures) that a small hand-rolled escaper is less code and no new dependency. Reused `fmtCur` (already in the file) for the custom-split cell text so formatting stays consistent with the PDF export.

## Testing
- `npx vitest run src/services/exportService.test.ts` — 4/4 passing (filename slug, header/row shape with THB conversion, comma-quoting, blank-rate case).
- `npx playwright test e2e/export.spec.ts` — 3/3 passing (PDF, PNG, new CSV test).
- Full suite: `npm test -- --run` — 306/306 unit tests passing; `npx playwright test` — 37/37 e2e passing.
- `node_modules/.bin/tsc --noEmit`, `npm run lint`, `npm run build` — all clean.

## Summary
Added a CSV export button to the Summary tab, letting users download their trip's expenses as a spreadsheet-ready file (date, description, category, amount, THB equivalent, payer, split) alongside the existing PDF/PNG options. Implemented as a small addition to `exportService.ts` with no new dependencies; full test suite (306 unit / 37 e2e) and typecheck/lint/build all pass.
