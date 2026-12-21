# Security hardening and product gaps

| Field    | Value       |
|----------|-------------|
| Date     | 2026-12-21  |
| Ticket   | N/A         |
| Severity | High        |
| Author   | Claude Code |

## Topic
Apply the approved hardening set: creator-only public-trip delete, OCR origin and rate limits, remove leftover JSONBin, stronger new passwords, security headers, bundled OCR/export libraries, session token out of the stream URL, receipt cleanup, clearer mobile expense list, README privacy, and custom-domain shorten allowlist.

## Issues Found
- A public cloud trip's `?t=` link was enough to delete the live cloud row.
- `/api/ocr` had no origin check or rate limit, so anyone could spend the paid OCR quota.
- `/api/save-trip` was unused dead code that could still write public JSONBin records.
- A new private-trip password could be a single character.
- The site sent no CSP or frame-protection headers.
- Tesseract and html2canvas loaded from public CDNs with no integrity check.
- Private-trip live sync put the session token in the `/api/trip-stream` query string.
- Deleting an expense or trip left receipt photos in storage.
- On a phone, the expense list sat behind a small List button.
- The README privacy section still said trip data never left the browser.
- `/api/shorten` accepted only `harnkao.vercel.app`.

## Impact
Share-link holders could wipe a public cloud trip. OCR quota and the leftover JSONBin endpoint were open to abuse. Private-trip session tokens could land in logs. Receipt files accumulated after delete. Mobile users could miss the expense list.

## Changes
- `api/trip.ts` — public delete requires `x-trip-creator` when a creator hash exists; new passwords must be at least 8 characters; trip delete also removes receipt objects.
- `api/ocr.ts` — same-host Origin/Referer required; 20 requests per IP per hour via `bump_ocr_rate_limit`.
- `api/save-trip.ts` / `api/save-trip.test.ts` — removed.
- `api/receipt.ts` — `DELETE` for one path or a whole trip prefix.
- `api/trip-stream.ts` — session token read from `x-trip-session`.
- `api/shorten.ts` — `SHORTEN_ALLOWED_HOSTS`, default `harnkao.vercel.app`.
- `src/services/cloudSyncService.ts` — creator header on delete, `deleteReceipt`, fetch stream instead of EventSource.
- `src/components/ExpenseCard.tsx` / `toastStore.ts` — delete the receipt after the Undo toast expires.
- `src/screens/TripScreen.tsx` — full-width Expense list button with count on narrow screens.
- `src/services/receiptService.ts` / `exportService.ts` — bundle tesseract.js and html2canvas.
- `vercel.json` — security headers and CSP.
- `supabase/schema.sql` — `ocr_rate_limits` and `bump_ocr_rate_limit`.
- `README.md` / `supabase/README.md` — privacy and receipt-delete behavior.

## Features / Behaviour
- Friends with a public link can still edit the trip. Only the creating device can delete the cloud copy.
- Cloud OCR rejects foreign or missing origins and rate-limits by IP. The Tesseract fallback still runs in the browser.
- Making a trip private needs an 8-character password. Older shorter passwords still unlock.
- Live sync no longer puts the session token in the stream URL.
- Undo still restores a deleted expense and its receipt. After the toast expires, the stored photo is removed.
- Phones show a full-width Expense list button. Desktop still uses the left sidebar.

## Plan / Phases
1. API auth, OCR limits, remove save-trip, password and shorten checks.
2. Receipt delete, stream header, bundled libraries, headers.
3. Mobile list button, README, tests, changelog.

## Solution
Kept the public-trip collaboration model and closed the destructive delete path with the existing creator token. Rate limits live in Postgres so they survive across serverless instances. Receipt cleanup waits for Undo so restore still works. Streaming uses `fetch` so the session can travel as a header.

## Testing
- Unit: `api/trip.test.ts`, `api/ocr.test.ts`, `api/receipt.test.ts`, `api/shorten.test.ts`, `api/trip-stream.test.ts`, `cloudSyncService.test.ts`, TripScreen list button, i18n key.
- E2E: full Playwright suite, including the narrow-screen expense list, PNG export, receipt-scan failure, and realtime stream.
- `tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`.

## Summary
Closed the approved security and product gaps without changing public-trip editing. Deployments need `schema.sql` re-applied for the OCR rate-limit table. A custom domain needs `SHORTEN_ALLOWED_HOSTS` set. Item 5, trip payload size, was skipped as requested.
