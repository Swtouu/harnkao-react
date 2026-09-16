# Playwright End-to-End Tests

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-13             |
| Ticket         | N/A                    |
| Severity       | N/A (test infrastructure, not a fix) |
| Author         | Claude Code            |

## Topic
Adds a real-browser (Chromium) end-to-end test suite via Playwright, alongside the existing `vitest` unit/component suite — closes the gap where nothing exercised the app through an actual browser (jsdom stands in for `vitest`'s component/screen tests, which isn't the same as a real DOM/event/clipboard/compression-stream environment).

## Issues Found
N/A — new test infrastructure, not a bug fix.

## Impact
None on the running app. Adds `@playwright/test` as a dev dependency and a Chromium browser binary (downloaded to `~/Library/Caches/ms-playwright`, not part of the repo or the npm bundle).

## Changes
- `playwright.config.ts` — Chromium only, `webServer` starts `npm run dev` on `:5173` itself (and tears it down after), `reuseExistingServer` off under `CI`.
- `e2e/expenses.spec.ts`, `tabs-and-theme.spec.ts`, `trips.spec.ts`, `share.spec.ts` — see Testing below.
- `package.json` — `"test:e2e": "playwright test"`.
- `tsconfig.json`'s `include` gained `"e2e"`; `tsconfig.node.json`'s gained `vitest.config.ts` and `playwright.config.ts` (neither had ever been typechecked before — a pre-existing gap, fixed in passing since it cost nothing here).
- `.gitignore` — `/playwright-report/`, `/test-results/`, `/blob-report/`.

## Features / Behaviour
No observable change to the running app.

## Plan / Phases
Single phase, complete. Natural follow-ups if wanted later: a CI workflow to run `npm test` + `npm run test:e2e` on push/PR (the user's own next likely ask, based on this session — not built here since it wasn't requested), and e2e coverage for the receipt-scan flow (skipped here — would need mocking either `/api/ocr` or the Tesseract CDN script load, more setup than the other flows for comparatively low marginal value over the existing `TripScreen.test.tsx` unit coverage of the same logic).

## Solution
`npm run dev` was chosen over `vite preview` (which needs a prior `npm run build`) as the Playwright `webServer` command, trading a marginally less production-like server for a single command with no build step — reasonable for local/CI iteration speed. Real-browser tests only replace what jsdom genuinely can't do: `share.spec.ts`'s "Copy link" test exercises the actual `CompressionStream`/`Blob.stream()`/clipboard path that `shareService.test.ts` has to run under Vitest's `node` environment specifically *because* jsdom's `Blob` doesn't implement `.stream()` (see that file) — Playwright's real Chromium has no such gap. `/api/shorten` is mocked via `page.route()` rather than exercised for real, since these tests shouldn't depend on TinyURL being reachable or rate-limit-tolerant.

## Testing
This *is* the testing — summarized per file:
- `expenses.spec.ts` (3 tests) — add people/expense → per-person split amount, Summary tab totals and settlement row; toggling a person out narrows the per-person split; deleting the only expense restores the empty state.
- `tabs-and-theme.spec.ts` (2 tests) — Expenses/Summary/Ledger tab switching; theme toggle applies `data-theme` and survives a reload.
- `trips.spec.ts` (2 tests) — "+ New Trip" starts fresh, original still reachable via "My Trips"; "Reset all data" (confirm auto-accepted) clears every trip, landing on one re-indexed "Untitled trip" entry (matches `tripStore.ts`'s `subscribe()` behavior, not the modal's empty state).
- `share.spec.ts` (3 tests) — "Copy link" round-trips through the real OS/browser clipboard and contains `?d=`; "Shorten link" success and failure paths against a mocked `/api/shorten`.
- Full run: `npm run test:e2e` — 10 passed (single Chromium project). `npm test` still 225/225. Both `tsc --noEmit` configs clean. `npm run build` unaffected.

## Summary
Added a 10-test Playwright suite covering the app's core interactive flows (expenses/splitting, tabs, theme persistence, trips, sharing) against a real Chromium browser, complementing the existing 225-test Vitest suite rather than duplicating it — it specifically covers what jsdom can't (real clipboard, real compression streams, real layout/visibility). No wiring to the v2 cloud-sync backend, which is still unimplemented in the UI.
