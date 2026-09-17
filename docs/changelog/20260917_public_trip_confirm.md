# Public trip confirmation dialog

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-17             |
| Ticket         | N/A                    |
| Severity       | Medium                 |
| Author         | Claude Code            |

## Topic
Resolves the open decision from `docs/handoff/20260917_V1_detail.md`: a trip's "Private — make public" action now warns the user and requires confirmation before the visibility change is pushed.

## Issues Found
- `TripsModal.tsx`'s `handleGoPublic` called `setVisibility('public')` immediately on click, with no warning that a public trip's data — including receipt photos, per the same session's `receipt_attachments` changelog — becomes reachable by anyone with the share link, no password.

## Impact
UX/trust: a user could make a trip public without understanding that receipt photos (which can carry faces, bank details, locations) become link-accessible with no further gate. No security boundary was broken — the underlying `?d=`/`api/trip` trust model is unchanged and already documented — this only ensures the user makes an informed choice before crossing it.

## Changes
```diff
 async function handleGoPublic() {
+    if (!confirm('Make this trip public? Anyone with the link will be able to view its expenses and receipt photos, with no password.')) return
     const ok = await setVisibility('public')
     if (!ok) showToast('Could not make trip public — try again.')
   }
```

## Features / Behaviour
Clicking "Private — make public" now opens a native `confirm()` dialog describing what becomes visible; declining leaves the trip private and never calls `setVisibility`.

## Plan / Phases
1. Unit tests in `TripsModal.test.tsx` for both the decline and accept paths (red).
2. Implement the `confirm()` guard in `handleGoPublic` (green).
3. Update `e2e/cloud-sync.spec.ts`'s existing public↔private round trip to auto-accept the new dialog, and add a new e2e test for the decline path.

## Solution
Reused the same `window.confirm()` pattern already used elsewhere in this component (`handleDelete`, `handleClearAll`) rather than introducing a new modal component — consistent with the existing design and the smallest change that satisfies the requirement.

## Testing
- `npm test -- --run` — 350/350 unit passing (2 new cases in `TripsModal.test.tsx`).
- `npx playwright test` — 42/42 e2e passing (1 new case in `cloud-sync.spec.ts`, 1 existing case updated to accept the dialog).
- `tsc --noEmit`, `npm run lint` — clean.

## Summary
"Private — make public" now asks the user to confirm, warning that the trip's expenses and receipt photos become accessible to anyone with the link. Declining leaves the trip private; accepting proceeds exactly as before. Addresses the open decision flagged in the prior handoff without changing the underlying access model.

## Open decision resolved
The `cloud_sync_enabled` Edge Config flag (carried over from `docs/handoff/20260916_V2_detail.md` as unresolved) is confirmed by the user to stay `true` permanently, not just for testing — no revert needed, and no code change follows from this since `README.md`/`supabase/README.md` already document `true` as the expected setting.
