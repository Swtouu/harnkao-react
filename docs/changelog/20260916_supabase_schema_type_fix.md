# Fix build break from dynamic Supabase schema typing

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-16             |
| Ticket         | N/A                    |
| Severity       | High                   |
| Author         | Claude Code            |

## Topic

A Preview deployment failed `npm run build` after the dev-schema-isolation change (`docs/changelog/20260916_vercel_supabase_env_setup.md`) — `tsc` had not been re-run locally before that change was considered done.

## Issues Found

- `api/_lib/supabaseAdmin.ts:5` — `supabaseAdmin(): SupabaseClient | null` passes a runtime `string` as `db.schema`, but the bare `SupabaseClient` type pins its `SchemaName` generic to the literal `"public"`. Build error: `Type 'string' is not assignable to type '"public"'`.
- `api/_lib/tripSession.ts` — `mintSession`/`verifySession`/`revokeSessions` all typed their `supabase` parameter as the same schema-pinned `SupabaseClient`, so every call site passing the (now correctly-typed) admin client failed the same way, across `api/trip.ts` and `api/trip-access.ts`.
- Root cause: `tsc` (part of `npm run build`) was not re-run after the `supabaseAdmin.ts` edit in the prior session — only `npm test` (vitest) was, which doesn't typecheck.

## Impact

- **Availability**: any deploy — Production or Preview — built after the dev-schema change would fail outright. Caught via a failed Preview build before reaching Production.

## Changes

```diff
- import { createClient, type SupabaseClient } from '@supabase/supabase-js'
+ import { createClient } from '@supabase/supabase-js'

- export function supabaseAdmin(): SupabaseClient | null {
+ export function supabaseAdmin() {
+   // return type left inferred — `SupabaseClient` pins SchemaName to "public", which a runtime schema string can't satisfy
```

```diff
- import type { SupabaseClient } from '@supabase/supabase-js'
  import { toBase64Url } from './base64url'
+ import type { supabaseAdmin } from './supabaseAdmin'
+
+ // matches supabaseAdmin()'s inferred type, not the library's `SupabaseClient` — that
+ // default pins SchemaName to "public", which our runtime schema string can't satisfy
+ type SupabaseClient = NonNullable<ReturnType<typeof supabaseAdmin>>
```

## Features / Behaviour

None — type-level fix only, no runtime behavior change.

## Plan / Phases

1. Reproduce locally: `npx tsc --noEmit -p tsconfig.json`.
2. Drop the explicit `SupabaseClient` return annotation on `supabaseAdmin()`, let it infer.
3. Derive `tripSession.ts`'s local `SupabaseClient` type alias from `supabaseAdmin()`'s inferred return instead of the library's default-schema type.
4. Re-run `tsc`, lint, unit tests, and `npm run build` locally.
5. Redeploy a Preview build (`vercel deploy`) to confirm the fix holds on actual Vercel infrastructure, not just locally.

## Solution

An explicit `any` cast (e.g. `SupabaseClient<any, any, any>`) would also compile, but fails `@typescript-eslint/no-explicit-any` (3 errors) and throws away real type information for no reason. Deriving the type from `supabaseAdmin()`'s own inferred return keeps one source of truth — if the schema-passing logic ever changes, `tripSession.ts`'s parameter type updates automatically instead of drifting.

## Testing

- `npx tsc --noEmit -p tsconfig.json` / `-p tsconfig.node.json` — clean.
- `npm run lint` — clean.
- `npm test` — 276/276 passing (unchanged from before this fix).
- `npm run build` — succeeds locally.
- `vercel deploy` (Preview) — built and deployed successfully on Vercel's infrastructure.
- `vercel curl <preview-url>/api/flags` — `{"cloudSyncEnabled":true}`, confirming the deployed Preview correctly reads `cloud_sync_enabled_dev`.
- `vercel curl <preview-url>/api/trip?id=deploy-verify-nonexistent` — `404 Not found`, confirming the deployed Preview reaches the real `dev` schema (not a stub).

## Summary

A Preview build failed because a prior session's dev-schema change wasn't typechecked before being called done — `tsc` caught a real type mismatch (`SupabaseClient`'s schema generic defaults to the literal `"public"`, incompatible with a runtime schema string) that the unit test suite couldn't have caught. Fixed by letting the schema-aware client's type be inferred rather than annotated, and re-verified with a full local check plus a real Preview deployment on Vercel.
