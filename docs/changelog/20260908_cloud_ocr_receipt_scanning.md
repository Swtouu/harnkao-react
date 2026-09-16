# Cloud OCR for receipt scanning (opentyphoon.ai) with Tesseract fallback

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-08             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic
Receipt scanning now uses cloud OCR (opentyphoon.ai `typhoon-ocr`) as the primary extraction path, with the existing in-browser Tesseract OCR as fallback.

## Issues Found
- Tesseract's line/regex heuristics misfire on unusual receipt layouts (noted in CLAUDE.md "Remaining work").
- No higher-accuracy extraction path existed.

## Impact
Before this change, receipt field detection was limited to on-device heuristic OCR; unusual layouts produced wrong or missing amount/date/merchant pre-fills.

## Changes
- **New `api/ocr.ts`** — Vercel Edge Function proxying the receipt image (multipart passthrough) to `https://api.opentyphoon.ai/v1/ocr`. Reads `process.env.OPENTYPHOON_API_KEY` (503 when absent), hardcodes app-policy params (`model: typhoon-ocr`, `task_type: default`, `max_tokens: 16384`, `temperature: 0.1`, `top_p: 0.6`, `repetition_penalty: 1.2`), unwraps `results[].message.choices[0].message.content` (JSON `natural_text` aware), returns `{ text }`.
- **`src/services/receiptService.ts`** — new `cloudOcr(file)` helper (returns text or `null` on any failure); `scanReceipt` now tries cloud first and falls back to Tesseract on `null`. `parseAmount`/`parseDate`/`parseMerchantName` unchanged — they run on whichever text came back.
- **`.env.local`** (gitignored) — `OPENTYPHOON_API_KEY` placeholder for dev.
- **Docs** — CLAUDE.md "Receipt scanning" and README feature/privacy sections updated: the "image never leaves the browser / deliberately not using an LLM" statements are replaced with the new cloud-first + fallback behaviour.

## Features / Behaviour
- Scanning a receipt first calls `/api/ocr`; the API key is added server-side only and never reaches the browser.
- Any cloud failure (network error, non-OK status incl. 503 no-key, non-JSON body, no successful page, empty text) silently falls back to in-browser Tesseract — scanning still works offline.
- `TripScreen.tsx` unchanged; the both-paths-fail case still yields a blank expense + toast.

## Plan / Phases
1. `api/ocr.ts` edge proxy (mirrors `api/save-trip.ts`).
2. `cloudOcr` + fallback in `receiptService.ts`.
3. `.env.local` placeholder.
4. CLAUDE.md / README.md updates.
5. `tsc --noEmit`.

## Solution
Cloud-first with local fallback was chosen over replacing Tesseract: it keeps the app working offline and without a configured key, while getting LLM-level extraction accuracy when the cloud is reachable. The key lives in a Vercel env var behind an edge proxy (same pattern as the TinyURL proxy) so it is not bundled into the client.

## Testing
- `node_modules/.bin/tsc --noEmit` — passes.
- Fallback: `npm run dev` (no edge runtime → `/api/ocr` unreachable) → scan a receipt photo → Tesseract path, same pre-fill/toast as before.
- Cloud: `npx vercel dev` with `OPENTYPHOON_API_KEY` set in `.env.local` → scan a receipt → fields from cloud; DevTools Network confirms no `Authorization` header on the `/api/ocr` request.

## Summary
Receipt scanning now prefers the opentyphoon.ai cloud OCR API for more robust field extraction, falling back to the existing in-browser Tesseract OCR whenever the cloud is unavailable. The API key is held server-side in a Vercel env var behind a new `api/ocr.ts` edge proxy, so it never ships to the browser.
