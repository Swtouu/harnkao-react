# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Dev server (port 5173 default)
npm run dev

# Type-check only (no emit)
node_modules/.bin/tsc --noEmit

# Lint (ESLint flat config, eslint.config.mjs)
npm run lint

# Unit tests (vitest)
npm test

# Unit tests with coverage (feeds SonarQube Cloud; see "Code quality" below)
npm run test:coverage

# End-to-end tests (Playwright, real Chromium against a dev server it starts itself)
npm run test:e2e

# Production build (tsc + vite)
npm run build

# Preview production build
npm run preview
```

`tsconfig.json`'s `include` covers `src`, `api`, and `e2e`, so `tsc --noEmit` typechecks all three (edge functions and Playwright specs included).

### CI

`.github/workflows/ci.yml` runs on every push to `main` and every PR: both `tsc --noEmit` configs, `npm run lint`, `npm run test:coverage` (produces `coverage/lcov.info`, gitignored), `npm run test:e2e` (installs the Chromium browser first via `playwright install --with-deps chromium`; the Playwright report uploads as an artifact only `if: failure()`), `npm run build`, then a SonarQube Cloud scan step that's skipped (not failed) until the `SONAR_TOKEN` repo secret exists — see README.md's "Code quality" section for the one-time linking steps. No secret is required for the rest of the workflow: every external call the test suites make (`/api/shorten`, `@vercel/edge-config`, Supabase) is mocked, not real.

`.github/workflows/codeql.yml` runs GitHub's own CodeQL security scanner on the same push/PR triggers plus a weekly schedule — free for this public repo, no secret needed, results land under the repo's Security tab, not in workflow logs.

### Code quality

- `eslint.config.mjs` — flat config, three scopes: `src/**` (browser globals + `react-hooks`/`react-refresh` plugins), `api/**` (node+browser globals, since Edge Functions have both `process.env` and `fetch`/`Request`), `e2e/**` + `*.config.ts` (node globals only). `.mjs` extension (not `.js`) specifically to avoid Node's CommonJS-vs-ESM sniffing warning, since `package.json` has no `"type"` field and nothing else here needed one added.
- `sonar-project.properties` — `sonar.projectKey`/`sonar.organization` are placeholders (`Swtouu_harnkao-react` / `swtouu`) matching what SonarQube Cloud assigns by default when importing from GitHub — confirm they match after linking, per README.md.
- `vitest.config.ts`'s `coverage` block (provider `v8`, `lcov` reporter) excludes test files themselves, `src/test/**`, `api/_lib/fakeSupabase.ts` (test-only), and `src/main.tsx`/`vite-env.d.ts`.

### Tests

`vitest` (config in `vitest.config.ts`, default environment `node`; a file opts into `jsdom` via a `// @vitest-environment jsdom` docblock when it touches `window`/`localStorage`, which every component test does) — 274 tests across 28 files:
- `src/services/settlementService.test.ts` — `computeBalances`, `computeSettlements`, `computePairwiseLedger`: equal/custom splits, currency conversion, the min-cash-flow plan, pairwise netting.
- `src/services/receiptService.test.ts` — `scanReceipt` end-to-end (cloud OCR mocked via `fetch`, Tesseract fallback mocked via `window.Tesseract`), covering the amount/date/merchant heuristics and the cloud→Tesseract fallback itself.
- `src/services/shareService.test.ts` — `encodeTrip`/`decodeTrip` round trip, including malformed-payload guards; runs under `node` since jsdom's `Blob` has no `.stream()`.
- `src/services/promptpayService.test.ts`, `currencyService.test.ts` — PromptPay payload shape/CRC, `formatTHB`, `fetchRates`'s cache/live/offline paths.
- `src/store/tripStore.test.ts` — the `settledTransfers`-reset invariant, `duplicateExpense`, `removePerson`; a `describe('cloud sync', ...)` block covering the opt-in gate, debounced push, the password-required/locked flow, stale-poll-vs-pending-edit reconciliation (both the background-poll and initial-pull paths), flushing a still-debouncing push on trip switch, skipping a re-index on an echoed poll, `setVisibility` (pushes the new visibility inside the trip blob, not just the opts column, and only applies it locally once the push confirms), the failed-push auto-retry (bounded to 3 attempts, cancelled on a trip switch, reset on a fresh edit, and resumed by a browser `online` event once exhausted), `setVisibility`/`pushNow` each guarding against a trip switch completing while their request is still in flight, `deleteTrip`'s resolved boolean across its four outcomes (no cloud sync, deleted, `requiresPassword`, throws), and `clearAllData`'s resolved failure count (deletes only the cloud-synced trips' rows, ignores non-synced ones, always clears local state before the cloud deletion resolves) — `TripsModal.test.tsx` covers the resulting toasts on both.
- `api/*.test.ts` — each edge function's request validation and upstream-failure handling, called directly as a `Request → Response` function (no server needed). Includes `api/flags.test.ts` (`@vercel/edge-config` mocked).
- `src/services/featureFlags.test.ts` — the flag cache/fail-safe behavior and the hook's initial/resolved states.
- `src/services/cloudSyncService.test.ts` — `unlockTrip`/`pushTrip`/`pullTrip`/`deleteCloudTrip`'s success/`requiresPassword`/`notFound`/throw branches (a 404 on delete is treated as success, not a failure), session-token reuse across calls, `subscribeTrip`'s polling/stop/skip-on-error/`onLocked`/`onNotFound` behavior (fake timers), and `pushTrip` sending and persisting a per-trip creator token (`hk_creator_{tripId}`) across calls.
- `api/_lib/passwordHash.test.ts`, `tripSession.test.ts` — hash/verify round trip, per-hash salting, malformed-hash handling; session mint/verify, wrong-trip-id and expired-token rejection. `api/_lib/fakeSupabase.ts` is a shared in-memory stand-in for the Supabase chain shapes these and `api/trip*.test.ts` need (`select().eq()[.eq()].maybeSingle()`, `upsert()`) — not a route, excluded from Vercel's file-based routing by the `_` prefix.
- `api/trip.test.ts`, `trip-access.test.ts` — the full GET/POST/DELETE access-control matrix (public open, private needs a session, going private needs no prior session but returns one, going public clears the password, an edit that doesn't change the password returns no new token, deleting a private trip needs a session and revokes its sessions), password rotation revoking prior sessions, privatizing an already-public trip requiring the correct creator token (allowed with no token on record, for a trip that predates the check), and the password-exchange endpoint's 400/401/404/429 cases including the 5-attempt lockout via the atomic `bump_failed_attempts` RPC.
- `api/_lib/tripSession.test.ts` also covers `revokeSessions` and the expired-session pruning `mintSession` does on every call.
- `src/components/*.test.tsx` — React Testing Library (`@testing-library/react` + `user-event`), one file per component: `DatePicker` (view drill-down, min/max, outside-click/Escape), `ExpenseCard` (field edits, split toggling, custom-amount balance display — rendered via a small store-subscribing wrapper since the real component takes its expense as a prop), `PersonList`, `SettlementList`, `PromptPayModal` (edit↔QR view, `qrcode` mocked), `TripsModal` also covers its visibility-busy state surviving a remount (driven by the store's `syncStatus`, not local state) and the cloud-delete failure toasts, `ShareModal` (`shareService` mocked; clipboard mocked by spying on `navigator.clipboard.writeText` *after* `userEvent.setup()`, since setup() installs its own always-succeeding clipboard stub that overwrites anything stubbed earlier), `AppHeader`, `RateBanner`, `Toast` (fake timers for the auto-dismiss). `src/test/setup.ts` wires up `@testing-library/jest-dom` matchers and RTL's `cleanup()` between tests (vitest's `globals` is off, so it isn't automatic).
- `src/screens/TripScreen.test.tsx` — the expenses list, "+ Add expense", and the receipt-scan flow end-to-end (`receiptService` mocked): the detected/blank/failure toast variants and the disabled "Scanning…" button while the scan promise is pending.
- `src/App.test.tsx` — tab switching, theme toggle (persisted to and restored from `hk_theme`), the share FAB opening/closing `ShareModal`, `RateBanner` only showing for a non-THB display currency, and the `?d=` share-link flow on mount (`shareService` mocked): decodes and loads the shared trip, strips the param from the URL, is a no-op with no `?d=`, and fails silently on a bad payload. Not covered: `SummaryScreen`/`LedgerScreen` directly — they're exercised indirectly via `App.test.tsx`'s tab-switching test, and their own logic (`settlementService`, `SettlementList`) is already covered elsewhere.

### End-to-end tests

`@playwright/test` (config `playwright.config.ts`, Chromium only) — `e2e/*.spec.ts`, real browser against `npm run dev` (which Playwright starts and tears down itself; set `reuseExistingServer` off via `CI=true` to force a fresh one). No `api/` calls are needed for these except `/api/shorten`, which is mocked via `page.route()` — nothing here depends on Supabase/Edge Config being configured.
- `e2e/expenses.spec.ts` — add people → add an expense → per-person split amount and the Summary tab's total/settlement reflect it; toggling a person out of the split narrows the per-person amount; deleting the only expense restores the empty state.
- `e2e/tabs-and-theme.spec.ts` — Expenses/Summary/Ledger tab switching; theme toggle applies `data-theme` and survives a reload (`hk_theme`).
- `e2e/trips.spec.ts` — "+ New Trip" starts fresh and the original is still reachable via "My Trips"; "Reset all data" (window.confirm auto-accepted via `page.once('dialog', …)`) clears every trip — note the fresh empty trip it creates is itself immediately re-indexed (same `tripStore.ts` `subscribe()` behavior noted above), so the modal shows one "Untitled trip" entry, not the empty state.
- `e2e/share.spec.ts` — "Copy link" round-trips through the real clipboard (`context.grantPermissions`) and contains `?d=`; "Shorten link" success and failure paths against a mocked `/api/shorten`.
- `e2e/cloud-sync.spec.ts` — against mocked `/api/flags`, `/api/trip`, `/api/trip-access` (`page.route()`): no push until a trip opts in, enabling sync pushes it, a push that requires a password opens the prompt and the correct password unlocks it, and toggling a synced trip private (with a password) then back to public via the "My Trips" modal.

## Architecture

React 18 + TypeScript SPA. No router — three tabs (Expenses / Summary / Ledger) rendered by `App.tsx` via a `useState<'expenses'|'summary'|'ledger'>` toggle. PWA via `vite-plugin-pwa` (workbox, auto-update service worker). Deployed on Vercel (`vercel.json` provides the SPA rewrite rule).

### Sticky shell

`App.tsx` wraps `<AppHeader>` and `<nav className="tab-bar">` in `<div className="sticky-shell">`. The shell is `position: sticky; top: 0` — neither child is sticky individually. This lets the header grow to any height (two rows; lower row wraps on mobile) without hardcoded pixel offsets on the tab bar.

### State — Zustand stores

**`store/tripStore.ts`** — persisted as `hk_store` in localStorage. Holds `current: Trip` (active trip) and `trips: TripIndex[]` (index of all saved trips). A `subscribe` call at the bottom of the file fires on every `current` change: it writes the trip to `hk_trip_{id}` **and** upserts the index entry (name + `updatedAt`) — this is the only place the index is maintained; actions never touch `trips` directly except `deleteTrip`. `switchTrip(id)` reads from the `hk_trip_{id}` keys to restore a previous trip. `deleteTrip` of the active trip switches `current` to the most recent remaining trip (or a fresh empty one). Any mutation that affects balances (amount, currency, currencyRate, payer, splitWith, customAmounts) resets `settledTransfers` to `[]`. Key actions: `duplicateExpense(id)` clones an expense and inserts it after the original; `clearAllData()` removes all `hk_trip_*` keys and resets state to one empty trip — see "v2 cloud sync" below for its bulk cloud deletion.

**`store/currencyStore.ts`** — persisted as `hk_currency` (display currency only). Live rates cached in `hk_rates`. Fetched from `api.exchangerate-api.com/v4/latest/THB` with a 1-hour TTL; falls back to `OFFLINE_RATES` from `constants/index.ts`.

**`store/toastStore.ts`** — ephemeral, not persisted. `show(msg)` auto-dismisses after 2.8 s.

### Data models

`Expense` fields: `id`, `desc`, `notes` (free-text, optional), `date`, `amount`, `currency`, `currencyRate`, `payer`, `splitMode`, `splitWith`, `customAmounts`, `category`. `notes` is included in the share URL payload (key `n`, omitted when empty) and rendered in PDF export.

The `Category` union in `models/index.ts` is derived from `CATEGORIES` in `constants/index.ts` — to add a category, update `CATEGORIES` and `CAT_EMOJI` only. Never remove a category — existing saved trips reference them by name.

`ExpenseCard` shows a `⧉` duplicate button (inserts clone after original) and a `.field-notes` input between the date picker and "Paid by" row.

`TripsModal` has a "Reset all data" danger button at the bottom (calls `clearAllData`).

### Data flow

All monetary values are stored in the expense's native currency (`Expense.amount` as string, `Expense.currency`, `Expense.currencyRate`). `currencyRate` is "foreign units per 1 THB", pinned at the moment the user picks the currency in `ExpenseCard` (from the currency store's rates; `null` if unavailable, which triggers the rate-unavailable warning and excludes the expense from settlement). Settlement math always converts to THB first: `amtTHB = parseFloat(amount) / currencyRate`. `formatTHB()` in `currencyService.ts` converts THB → display currency for rendering.

### Key invariant — settlement math

`computeBalances`, `computeSettlements`, and `computePairwiseLedger` in `services/settlementService.ts` are the single source of truth for who owes whom. `SummaryScreen`, `exportService.ts` (PDF/PNG), and `LedgerScreen` **must** all call these functions — never re-derive the math inline.

`computeBalances` (per-person `paid`/`owed` totals) feeds `computeSettlements`, which runs greedy min-cash-flow to produce the minimum-transaction payment plan — this is the actionable "who pays whom," shown in `SummaryScreen`. `computePairwiseLedger` is a separate decomposition: it walks the same expenses but keeps per-*pair* debt (who owes whom directly, expense by expense) instead of collapsing to one net number per person. Its `raw` output is every non-zero directional pair total before netting; `net` collapses each pair's two opposing directions into one. Both totals are mathematically valid but represent *different* payment plans for the same balances (more transactions, different amounts per edge) — `LedgerScreen` labels itself explicitly as reference-only and points users to the Summary tab for the actual transfers to make, and its rows use the neutral `.ledger-row` style rather than `.settlement-row`'s warning/action styling, so it doesn't read as a second to-do list.

### v2 cloud sync

Real-time multi-device sync with optional password-protected private trips, gated behind a Vercel Edge Config flag so it can be killed instantly without a redeploy. Phase 1 (wiring `tripStore.ts` to the API) is complete and live; only the public/private toggle's UI location was a Phase 1 open item, since resolved (see below).

- `api/flags.ts` — edge function reading the `cloud_sync_enabled` Edge Config key via `@vercel/edge-config`; returns `{ cloudSyncEnabled: false }` (fails safe) if the key is unset or no Edge Config store is linked. Always `cache-control: no-store` — the whole point is that flipping the key takes effect on next load, not next deploy.
- `src/services/featureFlags.ts` — `isCloudSyncEnabled()` fetches `/api/flags` once and caches the promise for the tab's lifetime; `useCloudSyncEnabled()` wraps it as a hook, starting `false` until it resolves.
- **The browser never talks to Supabase directly** — no anon key exists anywhere in the client. `src/services/cloudSyncService.ts` is a thin `fetch` wrapper around two edge functions, which hold a service-role key and bypass RLS entirely:
  - `api/trip.ts` — `GET ?id=` / `POST {id, data, visibility?, password?, creatorToken?}` / `DELETE ?id=` against the `trips` table. A `private` trip requires an `x-trip-session` header on all three methods (401 without one); a `public` trip (the default) needs nothing for GET/DELETE, same trust model as today's share links. Setting `visibility: 'private'` for the first time needs no prior session (it's just an edit to a still-public trip) — **except** when that public trip already has a `creator_token_hash` on record, in which case the request's `creatorToken` must match it (401 otherwise), so knowing a public trip's id is not enough to seize it and lock everyone else out. The hash is bound to whichever device's token arrives on a trip's very first push and never changes after. A fresh session token is only minted (and returned) when the effective password hash actually changes — an edit that leaves it alone returns `{}`, since the caller already holds a working token by then. Whenever the hash *does* change (new password, or dropping back to public), every existing session for that trip is revoked first (`revokeSessions`) so old tokens stop working immediately, not just once their 24h TTL runs out. `DELETE` 404s for an unknown id, otherwise removes the row and revokes its sessions, returning 204.
  - `api/trip-access.ts` — `POST {id, password}`, exchanges the correct password for a session token (400 if the trip isn't private, 401 if wrong). Rate-limited: a wrong password calls the `bump_failed_attempts` Postgres function (schema.sql) — a single atomic `UPDATE`, not a JS read-then-write, so concurrent guesses can't undercount each other — which locks a trip out for 5 minutes after 5 wrong attempts (429), reset on success.
  - `api/_lib/passwordHash.ts` — PBKDF2 via Web Crypto (600k iterations — OWASP's current PBKDF2-SHA256 guidance, ~70ms/call measured — random salt per hash, constant-time compare); no native bindings, so it runs on the Edge runtime, unlike bcrypt/argon2.
  - `api/_lib/tripSession.ts` — `mintSession`/`verifySession`/`revokeSessions`; only a SHA-256 hash of the token is stored in `trip_sessions`, tokens expire after 24h, and minting one opportunistically prunes that trip's already-expired rows (there's no separate cleanup job).
  - `api/_lib/creatorToken.ts` — `hashCreatorToken`/`verifyCreatorToken` (SHA-256), backing the `creator_token_hash` check in `api/trip.ts` above.
  - `api/_lib/supabaseAdmin.ts` — also reads `SUPABASE_SCHEMA` (default `public`) and passes it as `createClient`'s `db.schema` — see "Environments" below.
  - `src/services/cloudSyncService.ts` — `unlockTrip(id, password)`, `pushTrip(trip, {visibility?, password?})`, `pullTrip(id)`, `deleteCloudTrip(id)` (each returns a `requiresPassword`/`notFound` variant instead of throwing on those — `deleteCloudTrip` also treats a 404, the row already being gone, as success), and `subscribeTrip(id, onChange, intervalMs, onLocked?, onNotFound?)` — short-polls `GET /api/trip` (no websocket; see `supabase/README.md` for why), remembers the session token in memory only (not persisted — a private trip re-prompts for its password on the next visit), calls `onLocked` instead of `onChange` on a tick that finds the session expired/missing, and `onNotFound` on a tick that 404s (the row was deleted server-side). `pushTrip` also mints (once, on first use) and sends a per-trip `creatorToken`, kept in `localStorage` under `hk_creator_{tripId}` and never synced — see `api/trip.ts` above.
- `supabase/schema.sql` + `supabase/README.md` — `trips` (`id`, `data` jsonb, `visibility`, `password_hash`, `creator_token_hash`, `failed_attempts`, `locked_until`, `updated_at`), `trip_sessions` (`token_hash`, `trip_id`, `expires_at`), and the `bump_failed_attempts(p_id, p_max_attempts, p_lock_ms)` function, RLS enabled with **no policies** (correct permanently in this design, not just for now, since the anon key is never used). The script is schema-agnostic (no hardcoded `public.` qualifiers — unqualified names resolve via `search_path`) and idempotent, so the same file targets either schema and can be safely re-run; `.github/workflows/ci.yml`'s `schema-check` job applies it twice against a throwaway `postgres:17` container on every push/PR to enforce that.
- **Environments**: Production uses the `public` schema; Preview and Development share the same Supabase project but write to a separate `dev` schema (`SUPABASE_SCHEMA=dev`, Vercel env vars scoped accordingly) — a broken preview deploy can't touch production's `trips` table. Setting this up on a project that only has `public` needs three one-time steps beyond running `schema.sql` against `dev`: exposing `dev` in Supabase's Settings → API → "Exposed schemas" (PostgREST only serves `public`/`graphql_public` by default), and granting `anon`/`authenticated`/`service_role` the same table/sequence/function privileges on `dev` that Supabase wires up for `public` automatically — see `supabase/README.md`'s "Preview / Development" section for the exact SQL.
- **`src/store/tripStore.ts`** wires the above in:
  - `cloudEnabled` is the global kill-switch flag (from `initCloudSync()`, called once on app mount); a trip only ever syncs when that's true **and** `current.cloudSync` was explicitly turned on for it via `enableCloudSync()` — no trip is ever auto-pushed just because the flag flips on. Trip ids (`genId()`) are `crypto.randomUUID()`-based, not `Math.random()` — a public trip's id doubles as its bearer secret, so it needs to be unguessable.
  - `syncStatus: 'idle'|'dirty'|'syncing'|'locked'|'error'` drives the UI. A local edit debounces a push (800ms, `schedulePush`/`pushNow`); a `hk_pending_{tripId}` localStorage marker (not just in-memory state) tracks an edit the server hasn't confirmed, so it survives a reload. Switching trips mid-debounce flushes the pending push immediately (`flushPendingPush`) instead of dropping it.
  - Loading a trip (`switchTrip`, app-mount `initCloudSync`, `unlockCurrentTrip`) reconciles via the same rule everywhere: an un-pushed local edit (`isPending`) is pushed, never overwritten by a pull — this covers the initial-load path, the background-poll path (via `startPolling`'s gate), and unlocking a private trip. `applyRemoteTrip` no-ops on a poll that echoes back unchanged data (`stableStringify`, an order-independent comparison, since Postgres jsonb doesn't preserve key order), so it doesn't spuriously bump the trip's index `updatedAt`. A pull or poll tick that 404s (the row was deleted server-side) turns `cloudSync` off locally instead of leaving it to silently resurrect the row on the next edit.
  - A push that fails (network blip, brief outage) sets `syncStatus: 'error'` and retries itself after 5s, up to 3 attempts (the retry counter resets on success or on a fresh local edit, and is cancelled outright on a trip switch). The 3-attempt cap only bounds retries while presumed offline — a module-level `window.addEventListener('online', ...)` resumes a push that gave up once the browser reports connectivity again, so a trip doesn't stay stuck in `'error'` until an unrelated edit or a reload.
  - `setVisibility(visibility, password?)` pushes the new visibility inside the trip blob itself, not just the API's `visibility` opts field, so a poll/pull on another device doesn't see a stale `current.visibility` — and only applies it to local state once the push confirms. UI lives in `TripsModal`'s cloud-sync section: "Public — make private" (prompts for a password inline) / "Private — make public". The busy state driving these buttons' `disabled`/"Saving…" is read from the store's `syncStatus` (`=== 'syncing'`), not local component state, so it survives closing and reopening the modal mid-request instead of forgetting a request is still in flight.
  - `unlockCurrentTrip(password)` and `setVisibility` both capture the trip id before their request and re-check it's still current afterward, so switching trips mid-request can't apply a stale result to whatever trip is now active.
  - `deleteTrip(id)` returns `Promise<boolean>`: local removal (index, `hk_trip_{id}`, switching away if it was active) is always immediate and synchronous, but the function also awaits the Supabase row's deletion when the trip had `cloudSync` on, resolving `false` if that row survives (a locked private trip with no live session, or a network/server failure) so the caller can tell the user — `TripsModal` toasts "Trip removed here, but its cloud copy could not be deleted." A trip with no cloud sync, or whose row deletes successfully (including an already-gone 404), resolves `true`. The orphaned row itself is still not retried — narrow, accepted gap.
  - `clearAllData()` returns `Promise<number>` (the count of cloud rows that couldn't be deleted). Local state (every `hk_trip_*`/`hk_pending_*` key, the store's `trips`/`current`) is always cleared synchronously and unconditionally, exactly as before; the ids of every trip that had `cloudSync` on are read out of `localStorage` first, then their Supabase rows are deleted (`Promise.all`, same `requiresPassword`/throw handling as `deleteTrip`) after the synchronous local wipe. `TripsModal`'s confirm prompt mentions cloud deletion whenever `cloudEnabled` is true, and toasts a count if any row failed.

### Theme

`App.tsx` applies `data-theme="light|dark"` to `document.documentElement` via `useEffect`. CSS custom properties are scoped to `[data-theme='dark']` on the root element. Do not put `data-theme` on any child element.

### Header layout

`AppHeader.tsx` renders a two-row header inside `.header-inner`:
- **Row 1 (`.header-top`)**: logo on the left; currency selector, theme toggle, My Trips button on the right.
- **Row 2 (`.header-trip-meta`)**: trip name input (`flex: 1`) + date range. On mobile (≤560px) the date row wraps to its own line via `flex-wrap: wrap`.

The share button lives only in the floating FAB in `App.tsx`, not in the header.

### DatePicker component

`components/DatePicker.tsx` replaces all `<input type="date">` elements. It has three drill-down views:
- **Days** → click the month/year label to go to **Months** → click the year label to go to **Years**
- Arrows navigate within the current view (prev/next month, year, or 12-year block)
- Selecting a year goes to Months; selecting a month goes to Days; selecting a day closes the picker

Props: `value` (YYYY-MM-DD or `''`), `onChange`, `placeholder`, `className` (applied to the trigger button — pass `'trip-date-input'` or `'field-date'` to inherit existing visual styles), `alignRight` (opens popover aligned to right edge, used for the trip end-date to avoid going off-screen), `min` / `max` (YYYY-MM-DD strings — days outside the range are disabled; month/year navigation is unrestricted).

Used in `AppHeader.tsx` (trip start/end dates) and `ExpenseCard.tsx` (expense date). `ExpenseCard` passes the trip's `tripDateStart`/`tripDateEnd` as `min`/`max` and renders a `.date-range-warn` message for expenses already outside the range.

### PromptPay QR

`Trip.promptPay` maps person name → PromptPay ID (10-digit phone, 13-digit national ID, or 15-digit e-wallet). `services/promptpayService.ts` builds the EMVCo QR payload (TLV + CRC-16/CCITT-FALSE, same format as the promptpay-qr reference lib); `components/PromptPayModal.tsx` renders it via the `qrcode` npm package (which uses its `"browser"` package.json field — Vite picks it up automatically, no pngjs bundled). Each unsettled settlement row in `SettlementList` shows a "📱 QR" button — the modal prompts for the recipient's number on first use (saved to the trip via `setPromptPay`), then shows a scannable QR with the THB amount embedded. `promptPay` travels in the share payload (key `pp`, omitted when empty). `loadSharedTrip` merges it with the local copy's entries (local takes priority) so a user's own numbers survive when opening a friend's updated share link. Older saved trips lack the field — `switchTrip`/`deleteTrip` backfill by spreading over `emptyTrip()`.

### Share encoding

`shareService.ts` gzip-compresses a compact JSON payload (single-letter keys) and base64url-encodes it into a `?d=` URL parameter. Decoded on load in `App.tsx`'s `useEffect`. The payload includes the trip id (key `i`), so opening the same link twice — or an updated re-share — overwrites the existing trip instead of creating a duplicate. It also carries `settledTransfers` (key `st`, omitted when empty); `loadSharedTrip` unions those with the local copy's marks so reopening a link never loses "paid" ticks. Links minted before these keys existed fall back to a fresh id (one duplicate per open).

`ShareModal` offers two share paths:
1. **Copy link** — copies the full `?d=` URL to clipboard; shows a native Share… button when `navigator.share` is available.
2. **Shorten link** — POSTs the full URL to the Vercel Edge Function at `api/shorten.ts`, which proxies to `https://tinyurl.com/api-create.php` to avoid browser CORS. On success, the short URL is displayed inline with Copy and Share… buttons.

`api/shorten.ts` is a Vercel Edge Function (`export const config = { runtime: 'edge' }`). Before proxying to TinyURL it validates: protocol must be `https:`, hostname must be exactly `harnkao.vercel.app`, and a `?d=` query param must be present. It also validates that TinyURL's response body starts with `http` before returning it (TinyURL returns HTTP 200 with body `"Error"` on rejection).

`vercel.json` uses a negative-lookahead rewrite `/((?!api/).*)` → `/index.html` so SPA routing does not intercept `/api/*` paths.

### Analytics

`@vercel/analytics/react` — `<Analytics />` is mounted in `main.tsx` alongside `<App />`. No-op locally; activates automatically on Vercel.

### CSS

Single global stylesheet at `src/index.css`. No CSS modules. Avatar colors `.av0`–`.av7` assigned by `people.indexOf(name) % 8`. Avatars display `name.trim().slice(0,2).toUpperCase()`.

### Receipt scanning

`services/receiptService.ts` — `scanReceipt(file)` tries cloud OCR first: it POSTs the image to the `/api/ocr` Vercel Edge Function (`api/ocr.ts`, opentyphoon.ai `typhoon-ocr` model, key held server-side in `process.env.OPENTYPHOON_API_KEY` — 503 when absent, mirroring `save-trip.ts`) with a 21s client-side abort, kept just above `api/ocr.ts`'s own 20s upstream timeout so a slow-but-successful response isn't abandoned client-side while the edge function keeps paying for it. On any cloud failure (network error, non-OK, empty text) it falls back to in-browser Tesseract.js, lazy-loaded from a CDN script tag the same way `exportService.ts` lazy-loads html2canvas (`loadTesseract` caches on `window.Tesseract`). The receipt image is uploaded to the OCR provider only on the cloud path; on the fallback path it stays in the browser. Nothing is persisted. The Tesseract fallback runs with `'eng+tha'` (the app defaults to THB and ships Thai PromptPay, so receipts are commonly Thai-script, including Thai bank-transfer slips, not just merchandise receipts). Returns `{ amount, date, merchant }`, all `string | null`:
- `parseAmount` looks for the last line matching a total-like keyword and takes its last number, checking the next line too (Thai bank-app slips commonly stack the label and its value on separate lines). Keywords are English (`total`/`amount due`/`balance due`/…) or Thai (`รวม`/`ยอดรวม`/`ยอดสุทธิ`/`จำนวนเงิน`/`จำนวน`/`ยอดโอน`/`ยอดเงิน`). `โอนเงิน` is deliberately excluded even though it means "transfer" — it also appears in unrelated status text like `โอนเงินสำเร็จ` ("Transfer successful"), which matches a line with no amount and misdirects the next-line lookup. Before any of this, `stripDates()` blanks out every shape `parseDate` recognizes, so a dotted date like `17.07.2569` can't be misread as a decimal amount (`17.07`); a `MAX_AMOUNT_DIGITS` cap (9) also excludes bank account/reference numbers (routinely 10+ digits) from the numeric fallbacks. Falls back to the largest plausible decimal figure, then the largest plausible number anywhere, if no keyword line matches.
- `parseDate` tries Thai month abbreviations (`17 ก.ค. 2569`, dots are part of the token) with Buddhist Era→CE conversion (`year - 543` when the year is ≥ 2400), then `YYYY-MM-DD`, `12 Jan 2026`, `Jan 12, 2026`, then day-first numeric (`DD/MM/YYYY` or `DD.MM.YYYY`, with a Buddhist-year variant tried first) — assumes day-first for the ambiguous numeric case, no way to disambiguate from OCR text alone.
- `parseMerchantName` returns the first substantial OCR line that isn't pure digits, isn't obvious boilerplate (tel/address/receipt#/… or Thai equivalents/amount-label lines), and contains a letter — **Latin or Thai** (`฀`-`๿`); a Thai-only merchant/bank name must not be rejected for lacking Latin letters. Receipts print the store/bank name first, in the largest font.

All three are heuristics, not guaranteed correct — the UI always leaves the fields editable. Cloud OCR (an LLM/vision model) is now the primary path for parsing robustness; the trade-off is that the receipt image is uploaded to the OCR provider on that path (see README Privacy). Tesseract remains the offline/no-key fallback.

The "📷 Scan receipt" button in `TripScreen.tsx` opens a hidden `<input type="file" accept="image/*" capture="environment">`, calls `scanReceipt`, then calls `addExpense({ amount, date, desc: merchant })` — `tripStore.addExpense` takes an optional `Partial<Pick<Expense, 'amount' | 'date' | 'desc'>>` to pre-fill the new expense (defaults to `''` per field when omitted, same as before). Passing a nonzero `amount` also resets `settledTransfers` — a receipt-scanned expense is immediately balance-affecting (nonzero amount, payer/splitWith pre-filled to the whole trip), the same invariant `updateExpense`'s `BALANCE_FIELDS` check protects elsewhere. A toast reports what was detected or a fallback message if OCR found nothing.

### Export

`services/exportService.ts` exports `exportPDF(trip)` (self-contained HTML blob → new tab → `window.print()`) and `exportPNG(trip, el)` (lazy-loads html2canvas from CDN). Both called from `SummaryScreen.tsx`. The PDF expense table renders `desc`, `category`, and `notes` (italic, below category when present).

## localStorage keys

| Key | Contents |
|---|---|
| `hk_store` | Zustand trip store (current trip + trips index) |
| `hk_trip_{id}` | Individual full Trip objects (read by `switchTrip`) |
| `hk_currency` | Persisted display currency selection |
| `hk_rates` | Cached exchange rates `{ ts: number, rates: {...} }` |
| `hk_theme` | `'light'` or `'dark'` |
| `hk_pending_{tripId}` | Marks a cloud-synced trip has a local edit the server hasn't confirmed yet (survives a reload mid-debounce) |
| `hk_creator_{tripId}` | Per-trip creator token, minted on first push, never synced — proves this device initiated the trip |

## Changelog

New changelog documents go in `docs/changelog/` following the naming convention: `{yyyyMMdd}_{slug}.md`.

## Remaining work

All web features are complete. Receipt-scan field extraction is heuristic (see "Receipt scanning" above) — cloud OCR is the primary path but can still misfire on unusual receipt layouts; the fields stay editable so users can correct them. `tsconfig.json`'s `include` covers both `src` and `api` — the edge functions (`api/*.ts`) are typechecked by the same `tsc --noEmit` command as the app.

v2 cloud sync (see "v2 cloud sync" above) is fully wired: opt-in per trip, debounced push, poll-based pull, password-gated private trips (a creator token also gates who can privatize an already-public one), failed-push auto-retry, visibility toggle, and cloud-row deletion alongside a local trip delete — surfaced to the user via a toast when the row can't be deleted (still not retried). Known, accepted gap: migrating existing pre-v2 localStorage trips into the cloud is not built (a trip only syncs once a user explicitly enables it).
