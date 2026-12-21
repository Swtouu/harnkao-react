# v2 cloud sync — Supabase setup

Real-time multi-device sync, with optional password-protected private trips. Live in
production — see `src/services/cloudSyncService.ts`, `src/services/featureFlags.ts`, and
`src/store/tripStore.ts`.

## One-time setup (production)

1. Create a Supabase project (free tier).
2. Run `schema.sql` against it (SQL Editor, or `supabase db push`) — safe to re-run, see
   its header comment.
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` as **server-only** env vars in
   Vercel (and `.env.local` for local dev). Unlike the OCR/JSONBin keys these are not
   `VITE_`-prefixed and must never reach the client bundle — the service-role key
   bypasses Row Level Security entirely.
4. Create a Vercel Edge Config store, link it, and set `cloud_sync_enabled` to `true`
   when you want v2 live. `/api/flags` reads it with `cache-control: no-store`, so
   flipping it takes effect on the next page load — no redeploy needed.
5. Create the `receipts` Storage bucket for receipt attachments — see its own section below.

## Preview / Development: a separate schema, not a separate project

Preview and Development share production's Supabase project but write to a `dev` schema
instead of `public`, so a broken preview deploy can't touch production's `trips` table —
`api/_lib/supabaseAdmin.ts` reads `SUPABASE_SCHEMA` (default `public`) and passes it to
`createClient`'s `db.schema` option. To set this up on a project that only has `public`:

1. Create the schema and apply `schema.sql` to it (the script is schema-agnostic —
   unqualified names resolve via `search_path`):
   ```sql
   create schema if not exists dev;
   set search_path to dev, public;
   -- then run schema.sql's contents
   ```
2. **Expose the schema over the API** — Supabase's PostgREST only serves `public` (and
   `graphql_public`) by default. Dashboard → Settings → API → "Exposed schemas" → add
   `dev`. Without this, every `.from()`/`.rpc()` call against it 404s.
3. **Grant the API roles access** — a schema you create yourself doesn't inherit the
   grants Supabase wires up for `public` automatically:
   ```sql
   grant usage on schema dev to anon, authenticated, service_role;
   grant all on all tables in schema dev to anon, authenticated, service_role;
   grant all on all sequences in schema dev to anon, authenticated, service_role;
   grant execute on all functions in schema dev to anon, authenticated, service_role;
   alter default privileges in schema dev grant all on tables to anon, authenticated, service_role;
   alter default privileges in schema dev grant all on sequences to anon, authenticated, service_role;
   alter default privileges in schema dev grant execute on functions to anon, authenticated, service_role;
   ```
4. Set `SUPABASE_SCHEMA=dev` as a Vercel env var scoped to Preview and Development only
   (leave Production unset — it defaults to `public`).

`.github/workflows/ci.yml`'s `schema-check` job applies `schema.sql` twice against a
throwaway `postgres:17` container on every push/PR — the second apply is what actually
proves a promote won't break an already-migrated database (a fresh-apply-only test would
pass even if, say, the `creator_token_hash` migration line regressed to non-idempotent).

## Receipt attachments — Storage bucket setup

Keeping a scanned receipt's photo (see `api/receipt.ts`, `src/services/cloudSyncService.ts`'s
`uploadReceipt`/`getReceiptUrl`) needs one private Storage bucket per environment. This is a
manual, one-time step — it does **not** belong in `schema.sql`: CI's `schema-check` job applies
that script against a throwaway plain `postgres:17` container, which has no `storage` schema at
all, so any bucket-creation SQL there would fail every push/PR.

1. Dashboard → Storage → New bucket → name it `receipts`, **Private** (never public — a public
   bucket would let anyone with an object's path skip the `api/receipt.ts` auth check entirely,
   reopening the enumeration gap the rest of this doc closes).
2. No bucket policies needed — like `trips`/`trip_sessions`, the browser never talks to Storage
   directly, only `api/receipt.ts` does, using the same service-role key.
3. Set `SUPABASE_RECEIPTS_BUCKET` as a Vercel env var if you want a name other than the `receipts`
   default (`api/receipt.ts` falls back to `receipts` when unset).

**Preview/Development isolation**: `SUPABASE_SCHEMA=dev` (above) protects the `trips` table, but
Storage buckets aren't schema-scoped — a preview deploy would otherwise upload into production's
`receipts` bucket. Create a second bucket (e.g. `receipts-dev`) and set
`SUPABASE_RECEIPTS_BUCKET=receipts-dev` scoped to Preview and Development only, the same way
`SUPABASE_SCHEMA` is scoped.

Deleting a trip also deletes that trip's receipt objects under `{tripId}/`. Deleting an
expense waits until the Undo toast expires, then deletes that one stored photo, so Undo
can still restore the receipt.

## Access model

The browser **never** talks to Supabase directly — no anon key is used anywhere in the
client. Every read/write goes through `api/trip.ts` (`GET`/`POST`) and
`api/trip-access.ts` (`POST`, exchanges a password for a session token), both using the
service-role key. This closes the enumeration gap an open RLS policy would have had —
since the client can't query the table at all, there's nothing to `select *` from.

- **Public trips** (default): anyone with the id can read/write, same trust model as
  today's share links. No password, no session token. Deleting the cloud row requires
  the creating device's `x-trip-creator` token when one is on record.
- **Private trips**: `trips.password_hash` holds a PBKDF2 hash (`api/_lib/passwordHash.ts`
  — Web Crypto, no native deps, so it runs on the Edge runtime). Reading or writing a
  private trip requires an `x-trip-session` header; a client gets one by POSTing the
  correct password to `/api/trip-access`, or automatically as part of a `POST /api/trip`
  call that sets the password in the first place. Sessions live 24h
  (`api/_lib/tripSession.ts`) and are stored as a hash, not the raw token, in
  `trip_sessions`.
- Making a currently-*public* trip private for the first time needs no session token
  (same as any other edit to a public trip) — it's the edit *after* that which starts
  requiring one.
- **Changing or clearing a private trip's password revokes every session minted under
  the old one** (`revokeSessions` in `api/trip.ts`) — a fresh token is only minted when
  the password actually changed, so an unrelated edit to an already-private trip doesn't
  churn out a new token for no reason.
- **`/api/trip-access` rate-limits password attempts**: 5 wrong tries locks the trip out
  for 5 minutes (`trips.failed_attempts`/`locked_until`), reset on a correct password.
- Expired `trip_sessions` rows for a trip are pruned lazily whenever a new session is
  minted for it — there's no separate cleanup job, so a trip that's never re-unlocked
  keeps its old expired rows until the next time someone does.

## Realtime

`cloudSyncService.ts`'s `subscribeTrip()` opens an `EventSource` against `api/trip-stream.ts`,
which relays Supabase Realtime's `postgres_changes` over SSE — any error (auth, not-found,
network) falls back to the original short-polling `GET /api/trip` for that subscription.

Realtime's client needs a live WebSocket, which Vercel's Edge runtime doesn't support — so
`api/trip-stream.ts` runs on the **Node.js** runtime while every other `api/*.ts` here stays
on Edge (via the `ws` npm package as the transport; still only the service-role key, never
sent to the browser). This needs one extra one-time step beyond `schema.sql` (which already
adds `trips` to the `supabase_realtime` publication): confirm Realtime is enabled for the
project — Dashboard → Database → Replication should show `trips` under `supabase_realtime`
once `schema.sql` has run.
