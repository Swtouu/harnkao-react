# Expense list: truncate long descriptions

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-12-18             |
| Ticket         | N/A                    |
| Severity       | Low                    |
| Author         | Claude Code            |

## Topic
List rows show a short description preview instead of the full expense text.

## Issues Found
- `ExpenseList` rendered `e.desc` in full inside `.expense-list-desc`. Long labels (e.g. 7-11 shopping notes) overflowed or dominated the sidebar/dialog row.

## Impact
UX only — scrolling and scanning the expense list was harder with long descriptions; stored expense data was unaffected.

## Changes
- `expenseListService.previewDesc` — trims to `LIST_DESC_PREVIEW_MAX` (32) with an ellipsis; blank → `(no description)`.
- `ExpenseList` Row uses `previewDesc` for visible text; full `desc` only on the button `title` for hover.
- `.expense-list-desc` set to `display: block` so CSS ellipsis can still clip if needed.

## Features / Behaviour
- List/sidebar/dialog rows show a short preview only.
- Expanded `ExpenseCard` field and edit input still show the full description.
- Search still matches the full `desc`/`notes`.

## Plan / Phases
1. Helper + unit tests.
2. Wire into `ExpenseList` + CSS.
3. Component test for the long Thai/English example.

## Solution
Character-cap preview in the list layer rather than relying on CSS alone, so the DOM does not carry the full string in the row label. Full text remains on the expense card.

## Testing
- `npx vitest run src/services/expenseListService.test.ts src/components/ExpenseList.test.tsx`

## Summary
Expense list rows truncate long descriptions to a short preview; the full text stays on the editable/expanded card.
