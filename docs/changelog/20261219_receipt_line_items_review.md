# Receipt OCR line-item review

| Field    | Value       |
|----------|-------------|
| Date     | 2026-12-19  |
| Ticket   | N/A         |
| Severity | Medium      |
| Author   | Claude Code |

## Topic
Turn a receipt photo into a checklist of candidate expenses the user can include, edit, or skip before anything is added to the trip.

## Issues Found
- Scan previously created a single expense from total/merchant heuristics with no chance to review line items.
- Merchandise receipts with several priced rows could not become multiple expenses without retyping.

## Impact
Users can check OCR results before they hit the trip balance; multi-item receipts become several expenses in one pass.

## Changes
- `receiptService.parseLineItems` / `guessCategory` / `scanReceiptLines` — same `/api/ocr` → Tesseract text path; client parses description+amount rows (skips totals/tax); falls back to one merchant+total draft when no lines parse.
- `ReceiptReviewModal` — include/exclude checkboxes, editable desc/amount/category, confirm only included rows.
- `TripScreen` opens the modal after scan; `addExpense` accepts `category` and avoids same-ms id collisions.
- Unit, component, and Playwright coverage for parse and include/exclude confirm.

## Features / Behaviour
- Upload/capture still uses "📷 Scan receipt".
- Review dialog lists candidates (default included); Cancel adds nothing.
- Confirm adds one expense per included row (shared date/payer/receiptPath).
- Empty OCR still adds a blank expense with the existing failure toast.

## Plan / Phases
1. Parse helpers + `scanReceiptLines`.
2. Review modal + TripScreen wiring.
3. Tests + e2e.

## Solution
Reuse opentyphoon text OCR; parse line items in the client; gate adds behind an editable checklist. No second OCR vendor or client secrets.

## Testing
- `npx vitest run src/services/receiptService.test.ts src/components/ReceiptReviewModal.test.tsx src/screens/TripScreen.test.tsx`
- `npx playwright test e2e/receipt-scan.spec.ts e2e/receipt-attachment.spec.ts`
- Real Thai tax-invoice fixtures (`e2e/fixtures/thai-tax-invoice.png` + `.ocr.txt`, shaped like iApp's ใบกำกับภาษีอย่างย่อ sample) cover parse + upload/include-exclude e2e.
- Phone-sized e2e covers review + the mobile List sheet (sidebar equivalent below 1000px). Stacked OCR name/amount lines parse too.

## Summary
Receipt scan now opens a review checklist of OCR line items; only included, optionally edited rows become trip expenses.
