# Switch app typeface to Sarabun

| Field    | Value       |
|----------|-------------|
| Date     | 2026-12-19  |
| Ticket   | N/A         |
| Severity | Low         |
| Author   | Claude Code |

## Topic
Use Sarabun instead of DM Sans so Thai UI and receipt text render with a proper Thai face.

## Issues Found
- DM Sans has no Thai glyphs, so Thai merchant names and หารข้าว copy fell back to a system font with mismatched metrics.

## Impact
On-screen UI, PWA, and PDF/print export now share Sarabun for Latin and Thai.

## Changes
- `src/fonts.ts` — family, weights, CSS stack, Google Fonts href.
- `index.html`, `src/index.css`, `exportService` print HTML.
- Unit tests for tokens, href, shell wiring, and PDF HTML.

## Features / Behaviour
- Body and print documents use `'Sarabun', …, sans-serif`.
- Google Fonts URL does not set `subset=latin`, so Thai faces load.
- PWA still caches `fonts.googleapis.com` / `fonts.gstatic.com`.

## Plan / Phases
1. Font tokens + tests.
2. Swap HTML/CSS/export.
3. Verify in the browser.

## Solution
Sarabun is a Thai+Latin family, so one webfont covers both scripts without a second download.

## Testing
- `npx vitest run src/fonts.test.ts src/services/exportService.test.ts`

## Summary
The app and print export use Sarabun so Thai text matches the rest of the UI.
