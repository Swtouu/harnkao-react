# Vercel/Supabase environment setup and dev-schema isolation

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-16             |
| Ticket         | N/A                    |
| Severity       | High                   |
| Author         | Claude Code            |

## Topic

Linked this checkout to the live Vercel project, cleaned up a broken Supabase integration, provisioned the Edge Config flag store, and isolated Preview/Development from production data via a separate Postgres schema.

## Issues Found

- `vercel.json` had no `framework`/`functions` config — `api/ocr.ts`'s `maxDuration` relied on an unstated default.
- The Vercel project had a Supabase Marketplace integration connected with a self-referential prefix, producing double-prefixed vars (`SUPABASE_URL_SUPABASE_URL`, `SUPABASE_URL_SUPABASE_SERVICE_ROLE_KEY`, ...) alongside a second, orphaned unprefixed batch (`SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SUPABASE_*`, `POSTGRES_*`) that appeared when the original manually-set `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` were removed — none of these names matched what `api/_lib/supabaseAdmin.ts` reads.
- No Edge Config store existed at all, so `api/flags.ts` permanently fail-safed `cloudSyncEnabled: false` regardless of intent.
- `supabase/schema.sql` was not fully idempotent: `trips.creator_token_hash` was added via a commented-out, manually-run `alter table` rather than being part of the applied script.
- No CI step verified `schema.sql` was safe to re-apply against an already-migrated database — a regression there would only surface as a broken production promote.
- Preview and Development shared production's Supabase project and `public` schema outright — a broken preview deploy could write to the same `trips` table real users depend on.

## Impact

- **Data integrity / availability**: cloud sync briefly went live (`cloud_sync_enabled: true`) against a freshly-provisioned Supabase project with no tables — caught and reverted (`false`) before it reached a deploy, per the Edge Config's no-store fetch semantics (next page load, not next deploy).
- **Security**: an account-wide Supabase personal access token was pasted into the session by the user to complete a Management API call (updating exposed schemas) — flagged for rotation.
- **Config drift**: the double-prefixed and orphaned env var sets were pure noise (unused by any code path) but made the actual required vars hard to identify at a glance.

## Changes

- `vercel.json`: added `"framework": "vite"` and `functions: { "api/ocr.ts": { "maxDuration": 25 } }`.
- Removed the old `supabase-harnkao` Marketplace resource (`--disconnect-all`) and its cascaded env vars; provisioned a fresh one with no custom prefix, yielding exactly `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`.
- Created a Vercel Global Config (Edge Config) store `harnkao-flags`, wired `EDGE_CONFIG` into Production, `cloud_sync_enabled` currently `false`.
- `supabase/schema.sql`: dropped every hardcoded `public.` qualifier (now schema-agnostic via `search_path`); replaced the commented-out migration line with a real `alter table trips add column if not exists creator_token_hash text;`.
- `api/_lib/supabaseAdmin.ts`: reads `SUPABASE_SCHEMA` (default `public`), passed as `createClient`'s `db.schema`.
- `.github/workflows/ci.yml`: new `schema-check` job — a `postgres:17` service container, `schema.sql` applied twice, `ON_ERROR_STOP=1`.
- Vercel env vars: `supabase-harnkao` resource scoped to Production, Preview, and Development (shared project); `SUPABASE_SCHEMA=dev` added for Preview and Development only.
- Supabase project: created `dev` schema, applied `schema.sql` to it, added `dev` to Settings → API → Exposed schemas (`public,dev,graphql_public`), granted `anon`/`authenticated`/`service_role` the same table/sequence/function/default privileges on `dev` that Supabase wires up for `public` automatically.
- `supabase/README.md`: rewrote the stale "Phase 0, not wired in" intro; added a "Preview / Development: a separate schema, not a separate project" section with the exact setup SQL.
- `CLAUDE.md`: updated the "v2 cloud sync" section with the schema-agnostic/idempotent script note, the CI check, and a new "Environments" bullet.

## Features / Behaviour

- Preview and Development deployments now read/write a `dev` schema instead of `public` — no observable change for end users of the production app.
- `cloud_sync_enabled` remains `false` in production until deliberately flipped in the `harnkao-flags` Edge Config store.

## Plan / Phases

1. Link the Vercel project locally, audit existing env vars and integrations.
2. Remove the broken Supabase integration and its orphaned vars; provision a clean one.
3. Create and wire the Edge Config store; immediately revert the flag to `false` after discovering the new project had no schema applied yet.
4. Make `schema.sql` idempotent; add the CI double-apply check.
5. Split Preview/Development onto a `dev` schema of the same project: scope env vars, create the schema, apply `schema.sql`, expose it over PostgREST, grant API-role privileges.
6. Verify `dev` end-to-end via direct REST/RPC calls (`/rest/v1/trips`, `/rest/v1/rpc/bump_failed_attempts`).
7. Update `supabase/README.md` and `CLAUDE.md`.

## Solution

A second Supabase *project* for Preview/Development was considered first (matches production's exact code path with zero shared state) but ruled out — the account's Marketplace free tier only allows one Supabase project, and a paid tier was declined. A generic Postgres product (Prisma Postgres, Vercel Postgres) was also considered and ruled out: `api/_lib/supabaseAdmin.ts` depends on `@supabase/supabase-js`'s `createClient()`, which talks to Supabase's PostgREST API gateway specifically — `bump_failed_attempts` is called via `.rpc()`, which has no equivalent against a bare Postgres connection string. A separate **schema** within the same project was the chosen middle ground: it keeps every environment on the identical Supabase-specific code path (real regression coverage for `.rpc()`, RLS, PostgREST-specific behavior) while still preventing a preview deploy's data from touching production's `trips` table, at the cost of both environments sharing the underlying database's uptime/connection limits — accepted as reasonable for this app's scale.

## Testing

- `psql` connection verified against the shared database (`current_database()`/`current_user`).
- `schema.sql` applied to `public` and to `dev` (via `set search_path to dev, public;`) — both produced identical `CREATE TABLE`/`CREATE FUNCTION`/`ALTER TABLE` output, confirming schema-agnosticism.
- `\dt public.*` / `\dt dev.*` confirmed `trips`/`trip_sessions` exist in both schemas, correctly isolated.
- `GET /rest/v1/trips?select=id&limit=1` with `Accept-Profile: dev` → `200`, `[]` (before grants: `403 permission denied for schema dev`, confirming the grant step's necessity).
- `POST /rest/v1/rpc/bump_failed_attempts` with `Content-Profile: dev` → `200`, `[]` (no matching row, correct behavior).
- CI's `schema-check` job is untested end-to-end in this session (no CI run triggered — nothing was committed), but the underlying double-apply was manually exercised against the real `dev` schema with `ON_ERROR_STOP=1` and produced no errors, including the intentional `NOTICE: column "creator_token_hash" ... already exists, skipping` on the second-pass `alter table`.

## Summary

Linked the local checkout to the live Vercel project and found a misconfigured Supabase Marketplace integration producing unusable, duplicated env vars; replaced it with a clean single-project setup and added the missing Edge Config flag store (currently off, pending a deliberate go-live). Made `schema.sql` fully idempotent and backed that with a new CI job that applies it twice against a throwaway database. Split Preview/Development onto an isolated `dev` schema of the same Supabase project — rather than a second paid project or an incompatible generic Postgres product — so a broken preview deploy can no longer reach production's trip data, while every environment still exercises the same Supabase-specific (`PostgREST`/`.rpc()`) code path production runs.
