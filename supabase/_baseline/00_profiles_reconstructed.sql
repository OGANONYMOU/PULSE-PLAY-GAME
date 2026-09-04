-- ============================================================================
-- RECONSTRUCTED  public.profiles  +  auth.users signup trigger
-- ----------------------------------------------------------------------------
-- profiles is created by NO SQL file anywhere in this repository (confirmed by
-- docs/production-readiness/verification-kit/A1-missing-schema-inventory.md).
-- It was almost certainly created via the Supabase "User Management" quickstart
-- in the dashboard. This is a best-effort reconstruction from:
--   * src/types/database.ts  (hand-written Row shape)
--   * src/contexts/AuthContext.tsx  Profile interface
--   * every `alter table public.profiles add column` across the repo
--
-- STATUS: IMPLEMENTED — UNVERIFIED. The column set / types / constraints here
-- MUST be diffed against a production schema dump before this is trusted
-- (verification-kit/A3-baseline-input-contract.md). Downstream `ADD COLUMN IF
-- NOT EXISTS` statements in supabase_migration.sql and the dated migrations
-- fill in the rest, so this only needs to be a correct *subset*.
-- ============================================================================

create table if not exists public.profiles (
  id            uuid        primary key references auth.users(id) on delete cascade,
  username      text        not null unique,
  email         text        not null,
  first_name    text        null,
  last_name     text        null,
  phone         text        null,
  avatar_url    text        null,
  role          text        not null default 'USER',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.profiles enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='Profiles are viewable by everyone') then
    create policy "Profiles are viewable by everyone" on public.profiles for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='Users can insert own profile') then
    create policy "Users can insert own profile" on public.profiles for insert with check (auth.uid() = id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='Users can update own profile') then
    create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);
  end if;
end $$;

-- Auto-create a profile row on signup (canonical version — supabase_migration.sql
-- redefines this identically with CREATE OR REPLACE, which is fine).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  insert into public.profiles (id, username, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email,'@',1)),
    new.email,
    'USER'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
