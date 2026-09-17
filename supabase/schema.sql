-- v2 cloud sync — idempotent, safe to (re-)run against any Supabase project (SQL Editor or `supabase db push`).
-- Wired into the app; see api/trip.ts, api/trip-access.ts and CLAUDE.md's "v2 cloud sync" section.

-- Schema-agnostic: unqualified names resolve via search_path, so the same script
-- targets `public` (production) or a `dev` schema (preview/development) — see supabase/README.md.

create table if not exists trips (
  id text primary key,
  data jsonb not null,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  password_hash text,
  creator_token_hash text,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- covers a deployment predating creator_token_hash — no-op on a fresh create above
alter table trips add column if not exists creator_token_hash text;

create table if not exists trip_sessions (
  token_hash text primary key,
  trip_id text not null references trips(id) on delete cascade,
  expires_at timestamptz not null
);

-- Atomic increment — a single UPDATE is row-locked for its duration, unlike a JS
-- read-then-write, so concurrent wrong-password guesses can't undercount each other.
create or replace function bump_failed_attempts(p_id text, p_max_attempts int, p_lock_ms int)
returns table (failed_attempts int, locked_until timestamptz)
language sql
as $$
  update trips
  set failed_attempts = case when failed_attempts + 1 >= p_max_attempts then 0 else failed_attempts + 1 end,
      locked_until = case when failed_attempts + 1 >= p_max_attempts then now() + (p_lock_ms * interval '1 millisecond') else null end
  where id = p_id
  returning failed_attempts, locked_until;
$$;

alter table trips enable row level security;
alter table trip_sessions enable row level security;

-- No policies, by design — the browser never talks to Supabase directly (see README.md).
-- api/trip.ts and api/trip-access.ts use the service-role key, which bypasses RLS.

-- Realtime replication for api/trip-stream.ts. `supabase_realtime` is a Supabase-platform
-- publication, absent on CI's plain postgres:17 container — no-op there, not an error.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = current_schema() and tablename = 'trips'
     )
  then
    execute format('alter publication supabase_realtime add table %I.trips', current_schema());
  end if;
end $$;
