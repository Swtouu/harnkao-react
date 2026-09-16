# Private trips: share links now require the password too

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-16             |
| Ticket         | N/A                    |
| Severity       | Medium                 |
| Author         | Claude Code            |

## Topic

A private (password-protected) trip's "Share trip" link previously bypassed the password entirely — it embedded the full trip data in the URL, same as a public trip's link. Private trips now generate a link that requires the password, fetched live from the cloud.

## Issues Found

- `shareService.ts`'s `encodeTrip`/`ShareModal.tsx` had no concept of trip visibility — every "Copy link" / "Shorten link" action gzip-compressed and embedded the entire trip (people, expenses, PromptPay numbers) into the URL's `?d=` parameter, regardless of whether the trip was marked private with a password in `api/trip.ts`.
- The password gate only ever covered the cloud sync pull/push path (`GET`/`POST`/`DELETE /api/trip`) — it had no relationship to the Share link feature, which never talks to the server at all.
- `api/shorten.ts` validated that a URL being shortened carried a `?d=` param, with no way to shorten a link that didn't embed data.

## Impact

- **Security / privacy**: a user who marked a trip "private" to keep it from prying eyes, then shared its link (e.g. accidentally, or forgetting the two features are unrelated), would leak the entire trip's contents in a plain URL with no password check at all — password protection gave a false sense of security for that path specifically.

## Changes

`src/components/ShareModal.tsx` — added `isPrivate` (derived from `current.cloudSync && current.visibility === 'private'`) and a `buildUrl()` helper:
```diff
+ const isPrivate = current.cloudSync && current.visibility === 'private'
+
+ async function buildUrl(): Promise<string> {
+   if (isPrivate) return `${window.location.origin}/?t=${current.id}`
+   const encoded = await encodeTrip(current)
+   return `${window.location.origin}/?d=${encoded}`
+ }
```
`handleCopyLink`/`handleShorten` now call `buildUrl()` instead of always calling `encodeTrip` directly. The modal's copy also changes for a private trip ("🔒 Private link" / "the link only works with its password").

`src/components/PullSharedTripModal.tsx` (new) — given a trip id, calls `pullTrip(id)`; on `requiresPassword`, shows a password prompt (reusing `unlockTrip` from `cloudSyncService.ts`, the same flow `PasswordPromptModal` uses for cloud sync); on success, calls `loadSharedTrip(trip)`. Deliberately does **not** touch `tripStore.ts`'s cloud-sync state machine (`current`, `syncStatus`, `pendingPassword`) — it's a self-contained component built directly on `cloudSyncService.ts`, given that area's flagged history of cross-session bugs.

`src/App.tsx` — added handling for a `?t=<tripId>` URL param alongside the existing `?d=`:
```diff
- const [shareOpen, setShareOpen] = useState(false)
+ const [shareOpen, setShareOpen] = useState(false)
+ const [pullSharedTripId, setPullSharedTripId] = useState<string | null>(
+   () => new URLSearchParams(window.location.search).get('t')
+ )
```
The `t` param is read once via a lazy `useState` initializer (not set inside the mount effect) — `react-hooks/set-state-in-effect` flagged calling `setState` synchronously inside the existing `useEffect`, since that effect already runs unconditionally on mount.

`api/shorten.ts` — accepts either `d` or `t`:
```diff
- if (!parsed.searchParams.has('d')) return new Response('url not allowed', { status: 400 })
+ if (!parsed.searchParams.has('d') && !parsed.searchParams.has('t')) {
+   return new Response('url not allowed', { status: 400 })
+ }
```

## Features / Behaviour

- **Public trip**: "Share trip" behaves exactly as before — instant, offline, `?d=` embeds the full trip.
- **Private trip**: "Share trip" now produces a `?t=<id>` link. Opening it shows a password prompt before revealing any trip data; a wrong password shows the same "Incorrect password, or too many attempts" toast and rate-limiting the cloud sync password path already has (`api/trip-access.ts`'s `bump_failed_attempts`).
- "Shorten link" works for both link shapes.

## Plan / Phases

1. Design the two URL-shape approach (`?d=` embed vs `?t=` live-fetch) vs. the alternative (encrypt the embedded payload client-side with the password) — discussed with the user, who chose live-fetch, reusing the existing server-side password check as-is over adding client-side crypto.
2. Add `buildUrl()`/`isPrivate` branching in `ShareModal.tsx`.
3. Build `PullSharedTripModal.tsx` as a self-contained component, not routed through `tripStore.ts`'s cloud-sync internals.
4. Wire `?t=` handling into `App.tsx`, fixing the resulting `set-state-in-effect` lint error via a lazy `useState` initializer.
5. Update `api/shorten.ts`'s validation.
6. Tests + full verification (`tsc`, lint, unit, e2e).

## Solution

Two designs were considered for making a private trip's link actually require its password:
1. **Encrypt the link payload with the password** (self-contained, still works offline) — rejected by the user in favor of:
2. **Require a live cloud fetch for private trips** (chosen) — simpler, reuses `api/trip.ts`/`api/trip-access.ts`'s existing password-hash/session/rate-limit logic verbatim instead of introducing client-side encryption. The tradeoff, accepted: a private trip's share link no longer works offline or without the cloud sync flag enabled — consistent with the fact that "private" as a concept only exists for cloud-synced trips in the first place (there's no password mechanism for a purely local trip).

`PullSharedTripModal.tsx` was kept deliberately separate from `tripStore.ts`'s `unlockCurrentTrip`/`pendingPassword` machinery, even though that machinery already implements "pull a trip, prompt for its password" — reusing it would have required inventing a stub-trip concept (setting `current` to a placeholder before the user even confirms they want to open the link) and touching an area the project's own handoff notes flag as having produced real bugs across three prior sessions. The small duplication (a second password-prompt UI) was judged safer than adding a new state-mutation path to that store.

## Testing

- `src/components/ShareModal.test.tsx` — new test confirms a private trip's "Copy link" produces a `?t=<id>` URL and never calls `encodeTrip`/embeds a `?d=` param. (Also fixed unrelated cross-test pollution found while adding this: `vi.spyOn(navigator.clipboard, 'writeText')` returns the same spy instance once already spied in a file, so an earlier test's `.mockRejectedValue` was leaking into later tests — fixed by explicitly resetting the spy's resolution in the new test.)
- `src/components/PullSharedTripModal.test.tsx` (new) — covers the public-result auto-load path, the password-prompt-then-unlock path, an incorrect-password toast, and a not-found toast.
- `src/App.test.tsx` — new test confirms `?t=` is stripped from the URL and routed to `pullTrip`, not `decodeTrip`.
- `api/shorten.test.ts` — new test confirms a `?t=` url is accepted; existing "missing d param" test renamed to reflect both params are checked.
- Full suite: `tsc --noEmit` (both configs), `npm run lint`, `npm test` (294/294), `npm run build`, `npx playwright test` (14/14) — all pass.

## Summary

Private trips previously had a real gap: their password protected cloud sync API access but not the separate "Share trip" link feature, which could leak the entire trip in a plain URL. Private trips now generate a `?t=<id>` link that requires a live password check before revealing any data, while public trips keep their existing instant, offline, self-contained link unchanged — implemented via a new, deliberately isolated `PullSharedTripModal` component rather than extending the cloud-sync store's already fragile state machine.
