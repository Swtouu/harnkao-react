# Receipt attachments

| Field    | Value    |
|----------|----------|
| Date     | 2026-09-17 |
| Ticket   | N/A |
| Severity | Low |
| Author   | Claude Code |

## Topic
Keeps a scanned receipt's photo (cloud-synced trips only) in a private Supabase Storage bucket, letting the user view it later from the expense card instead of it being discarded after OCR.

## Issues Found
None — new feature. Previously `receiptService.scanReceipt` discarded the uploaded image immediately after parsing; there was no way to see the original receipt again once its fields were extracted.

## Impact
No impact if left unadded beyond the missing ability to double-check a receipt against its parsed fields later, or as proof for a dispute.

## Changes
- `src/models/index.ts` — new optional `Expense.receiptPath` (Supabase Storage object path, never a signed url).
- `api/receipt.ts` — new edge function. `POST` (multipart `tripId` + `file`) uploads to a private bucket (`SUPABASE_RECEIPTS_BUCKET`, default `receipts`) and returns `{ path }`; `GET ?tripId=&path=` returns a 5-minute signed url. Auth mirrors `api/trip.ts` exactly (private trip → `x-trip-session` required; public → open); `GET` additionally rejects a `path` not prefixed with `${tripId}/`, so a session valid for one trip can't sign another trip's object.
- `api/_lib/fakeSupabase.ts` — added an in-memory `storage.from(bucket).upload()/.createSignedUrl()` stand-in.
- `src/services/cloudSyncService.ts` — `uploadReceipt(tripId, file)` / `getReceiptUrl(tripId, path)`, same `requiresPassword`/`error`(-or-`null`) shape as the existing trip functions.
- `src/store/tripStore.ts` — `addExpense`'s fields now accept `receiptPath` (defaults to `null`).
- `src/screens/TripScreen.tsx` — `handleReceiptFile` uploads the scanned file when `current.cloudSync` is true, best-effort (a failed upload still adds the expense from OCR).
- `src/components/ExpenseCard.tsx` — "📎 Receipt" button shown when `receiptPath` is set; fetches a fresh signed url on click rather than caching one (they expire).
- `supabase/README.md` — new "Receipt attachments — Storage bucket setup" section (manual bucket creation, private not public, separate `receipts-dev` bucket for Preview/Development since `SUPABASE_SCHEMA` isolation doesn't cover Storage).
- `README.md` — `SUPABASE_RECEIPTS_BUCKET` added to the environment variables table.
- `vercel.json` — `api/receipt.ts` given the same explicit 25s `maxDuration` as `api/ocr.ts`, since an 8MB multipart upload over a slow mobile connection is the app's next-slowest request after OCR.
- `api/receipt.ts` — path-traversal hardening added after review: a `..` path segment is now rejected outright, not just a prefix mismatch (a path like `trip1/../trip2/x.jpg` satisfies a plain `startsWith` check).
- `src/screens/TripScreen.tsx` — a failed upload (cloud-synced trip) now appends "(receipt photo could not be saved)" to the existing scan-result toast instead of failing silently.

## Features / Behaviour
- On a cloud-synced trip, scanning a receipt uploads its photo alongside the OCR call.
- Expense cards with an attached receipt show a "📎 Receipt" button; clicking it opens the photo in a new tab via a freshly signed url.
- Non-cloud-synced trips are unaffected — no upload attempt, no button.
- A failed upload never blocks expense creation; the expense is still added from OCR with no attachment.
- Deliberately **not** included in the `?d=` public share payload's link body. **Correction, added after a post-implementation review**: this does not gate a public trip's receipts the way it was first described to the user — a public trip's `GET /api/trip`/`GET /api/receipt` need no session at all, and `?d=` already embeds the trip id, so a recipient can reach `expenses[].receiptPath` and sign it via the trip id alone regardless of whether the path is in the link. Receipts on a public trip follow the same bearer-id trust model as the rest of its data; only a *private* trip's receipts are actually gated (by `x-trip-session`, same as everything else). The omission is still worth keeping (smaller link, no path exposed in browser history/logs for no reason), but it is not the privacy boundary it was described as when the user chose it — see "Open Decisions" if a real gate on public-trip receipts is wanted.
- Known, accepted gap: deleting an expense or trip does not delete its Storage object (same trade-off as the existing undeletable-cloud-row gap).

## Open Decisions
- **Should a public trip's receipts be gated at all?** As shipped they are not — anyone with the trip id can view them, same as every other field on a public trip. If receipts should be more protected than the rest of the trip's data (e.g. because a photo can contain more sensitive information than typed fields — bank details, a face, a location), that needs a deliberate change (e.g. requiring a session for `GET /api/receipt` even on public trips, or making a trip's receipts private-only). Not implemented; flagged for the user to decide.

## Plan / Phases
1. Design review via `advisor()` before writing any code — confirmed the auth model, storage isolation, and the `?d=` share-payload question needed a user decision first.
2. `fakeSupabase.ts` storage stand-in, then `api/receipt.ts` unit tests (full auth/validation matrix) written first, confirmed failing, then the endpoint implemented.
3. `cloudSyncService.ts`'s `uploadReceipt`/`getReceiptUrl` — tests first, then implementation.
4. `tripStore.ts`'s `addExpense` `receiptPath` field — test first, then implementation.
5. `TripScreen.tsx` upload wiring — tests first (gated on `cloudSync`, upload failure, OCR failure), then implementation.
6. `ExpenseCard.tsx` "📎 Receipt" button — tests first, then implementation.
7. E2e test (`e2e/receipt-attachment.spec.ts`) covering the mocked end-to-end flow.
8. `supabase/README.md`, `README.md`, `CLAUDE.md` updates.

## Solution
Followed the existing v2 cloud-sync architecture exactly rather than introducing a new pattern: the browser never talks to Supabase directly (an edge function proxies with the service-role key), auth mirrors `api/trip.ts`'s public/private model, and the client wrapper (`cloudSyncService.ts`) matches the shape of `pushTrip`/`pullTrip`. Storing the object path (not a signed url) on the expense avoids a rotting URL inside the trip blob, since signed urls expire — a fresh one is fetched on demand instead. Bucket creation is a manual step (not `schema.sql`) because CI's `schema-check` applies that script against a plain Postgres container with no `storage` schema — putting bucket DDL there would break CI, not test anything real.

## Testing
- `npx vitest run api/receipt.test.ts` — 16/16 passing (method guard, 503, upload validation, full public/private auth matrix for both upload and signed-url read, trip-scoped path guard, traversal-hardening regression).
- `npx vitest run src/services/cloudSyncService.test.ts` — 23/23 passing (6 new).
- `npx vitest run src/store/tripStore.test.ts` — 56/56 passing (1 new).
- `npx vitest run src/screens/TripScreen.test.tsx` — 15/15 passing (5 new).
- `npx vitest run src/components/ExpenseCard.test.tsx` — 21/21 passing (3 new).
- `npx playwright test e2e/receipt-attachment.spec.ts` — 2/2 passing.
- Full suite: `npm test -- --run` — 348/348 unit; `npx playwright test` — 41/41 e2e.
- `node_modules/.bin/tsc --noEmit`, `npm run lint`, `npm run build` — all clean.

## Summary
Added receipt-photo attachments for cloud-synced trips: a private Supabase Storage bucket holds the image, a new edge function gates access with the same public/private auth model as the rest of v2 cloud sync, and expense cards get a "📎 Receipt" button to view it later. Built test-first throughout per the project's TDD workflow, with a design review via `advisor()` up front that settled the storage-isolation and share-payload questions before any code was written. Full suite (346 unit / 41 e2e) and typecheck/lint/build all pass; `supabase/README.md` documents the one manual setup step (bucket creation) this feature needs.
