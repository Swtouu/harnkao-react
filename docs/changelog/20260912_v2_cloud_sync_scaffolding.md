# V2 Cloud Sync — Phase 0 Scaffolding

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-12             |
| Ticket         | N/A                    |
| Severity       | N/A (new feature, not a fix) |
| Author         | Claude Code            |

## Topic
Scaffolding for a v2 real-time, cross-device sync feature (Supabase), gated behind a Vercel Edge Config flag so it can be disabled instantly without a redeploy if it misbehaves. Nothing in the running app calls any of it yet.

## Issues Found
N/A — this is new infrastructure, not a bug fix.

## Impact
None on the current app: the flag defaults to off, `cloudSyncService.ts`'s exported client is `null` until `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` are set, and nothing imports it from `tripStore.ts` or any screen. Bundle size grew by `@supabase/supabase-js` (production build still 223KB/73KB gzip — checked, not currently a concern).

## Changes
- `api/flags.ts` — new edge function, reads Edge Config key `cloud_sync_enabled` via `@vercel/edge-config`, returns `{ cloudSyncEnabled: boolean }`, `cache-control: no-store`, fails safe to `false` on any error (key unset, no store linked, etc).
- `src/services/featureFlags.ts` — `isCloudSyncEnabled()` (cached fetch to `/api/flags`) and `useCloudSyncEnabled()` hook.
- `src/services/cloudSyncService.ts` — Supabase client + `pushTrip`/`pullTrip`/`subscribeTrip` against a `trips` table, all no-op when unconfigured.
- `supabase/schema.sql`, `supabase/README.md` — table DDL (RLS enabled, **no policies yet**) and setup steps; README documents an open access-model trade-off that must be resolved before Phase 1 (see below).
- `src/vite-env.d.ts` — added (Vite client types + the two new `VITE_SUPABASE_*` env vars); nothing referenced `import.meta.env` before this.
- `.env.local` — commented-out placeholders for the two Supabase env vars.
- `tsconfig.json` unchanged (already covers `src` + `api` from the OCR changelog).

## Features / Behaviour
No observable change to the running app. A `/api/flags` endpoint now exists and can be queried, but nothing consumes its result yet.

## Plan / Phases
1. ~~Phase 0 (this doc): flag infra, Supabase client, schema, tests.~~ Done.
2. Phase 1 (not started, needs a decision first): pick the RLS access model (see `supabase/README.md`), write the policy, then wire `tripStore.ts` to `pushTrip`/`pullTrip`/`subscribeTrip` behind `useCloudSyncEnabled()`, including a migration path for trips that currently exist only in `localStorage`.
3. Phase 2 (later): retire `api/save-trip.ts` (JSONBin) — confirmed dead code, nothing in the frontend calls it; this feature supersedes what it was for.

## Solution
Firebase Firestore and Supabase were both viable for free-tier realtime; Supabase was chosen (user's explicit call) over Firestore for SQL/RLS and an easier path to real accounts later, at the cost of more setup work up front. Vercel Edge Config was chosen for the feature flag over a build-time env var specifically because the requirement was an instant kill switch — an env var flag would need a redeploy to flip, defeating the purpose.

## Testing
- `api/flags.test.ts` — method guard, true/false/unset/error Edge Config responses, `no-store` header.
- `src/services/featureFlags.test.ts` — cache behavior (one fetch per tab lifetime), fail-safe-to-false paths, the hook's initial/resolved states.
- `src/services/cloudSyncService.test.ts` — unconfigured (null client, safe no-ops) and configured (mocked `@supabase/supabase-js`) behavior for all three functions, including the upsert/select/subscribe call shapes.
- Full suite: `npm test` — 182 passed (24 files, up from 164/21). `tsc --noEmit` clean. `npm run build` succeeds.

## Summary
Added the infrastructure for an optional, instantly-killable v2 real-time sync feature (Supabase + Vercel Edge Config) without touching any existing behavior — the flag defaults off and nothing calls the new services yet. The next phase requires a deliberate choice about the RLS access model (documented in `supabase/README.md`) before `tripStore.ts` gets wired up, since the naive "long random id" policy that matches today's share-link trust model also permits listing every trip in the table, which today's model does not allow.
