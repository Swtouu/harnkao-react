-- v2 cloud sync — run this once against a new Supabase project (SQL Editor or `supabase db push`).
-- Wired into the app; see api/trip.ts, api/trip-access.ts and CLAUDE.md's "v2 cloud sync" section.

create table if not exists public.trips (
  id text primary key,
  data jsonb not null,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  password_hash text,
  creator_token_hash text,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

-- existing deployments: run this once to add the column introduced above
-- alter table public.trips add column if not exists creator_token_hash text;

create table if not exists public.trip_sessions (
  token_hash text primary key,
  trip_id text not null references public.trips(id) on delete cascade,
  expires_at timestamptz not null
);

-- Atomic increment — a single UPDATE is row-locked for its duration, unlike a JS
-- read-then-write, so concurrent wrong-password guesses can't undercount each other.
create or replace function public.bump_failed_attempts(p_id text, p_max_attempts int, p_lock_ms int)
returns table (failed_attempts int, locked_until timestamptz)
language sql
as $$
  update public.trips
  set failed_attempts = case when failed_attempts + 1 >= p_max_attempts then 0 else failed_attempts + 1 end,
      locked_until = case when failed_attempts + 1 >= p_max_attempts then now() + (p_lock_ms * interval '1 millisecond') else null end
  where id = p_id
  returning failed_attempts, locked_until;
$$;

alter table public.trips enable row level security;
alter table public.trip_sessions enable row level security;

-- No policies, by design — the browser never talks to Supabase directly (see README.md).
-- api/trip.ts and api/trip-access.ts use the service-role key, which bypasses RLS.
