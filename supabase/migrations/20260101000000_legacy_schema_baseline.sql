-- ============================================================================
-- 20260101000000_legacy_schema_baseline.sql   (ASSEMBLED — DO NOT HAND-EDIT)
-- ----------------------------------------------------------------------------
-- Regenerate with: scripts/assemble-candidate-baseline.sh
--
-- CANDIDATE BASELINE — IMPLEMENTED, NOT EXECUTED.
-- Purpose: give a blank database the pre-Phase-0 schema so `supabase db reset`
-- can run the dated migrations (which ALTER profiles/tournaments/etc. that no
-- migration creates). Built by concatenating the reconstructed profiles table
-- and the 12 legacy root scripts in inferred dependency order.
--
-- KNOWN RISKS (must be resolved during the first scratch `db reset`):
--   * public.profiles is RECONSTRUCTED, not sourced (see _baseline/00_*).
--   * The legacy scripts contain overlapping / historically-superseded policy
--     definitions (last write wins) — a clean reset may surface conflicts.
--   * Ordering among the root scripts is inferred, not documented.
--   * audit_log vs audit_logs and pulsepoints_balances view-vs-table drift is
--     NOT resolved here; the dated + Phase-0..12 migrations handle those.
--
-- If a scratch reset fails, fix THIS assembly (or the order array in the
-- script) and regenerate — do not patch the output by hand.
-- ============================================================================


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase/_baseline/00_profiles_reconstructed.sql
-- ─────────────────────────────────────────────────────────────────────────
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


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_migration.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ============================================================
-- PulsePay MVP — Supabase Migration
-- Run this in: Supabase Dashboard → SQL Editor → New query
-- ============================================================

-- ─── PROFILES (add missing columns) ────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS banner_url       TEXT,
  ADD COLUMN IF NOT EXISTS bio              TEXT,
  ADD COLUMN IF NOT EXISTS discord_username TEXT,
  ADD COLUMN IF NOT EXISTS twitter_username TEXT,
  ADD COLUMN IF NOT EXISTS is_banned        BOOLEAN NOT NULL DEFAULT false;

-- ─── GAMES TABLE ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.games (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  icon             TEXT NOT NULL DEFAULT '🎮',
  logo_url         TEXT,
  badge            TEXT,
  player_count     INTEGER NOT NULL DEFAULT 0,
  tournament_count INTEGER NOT NULL DEFAULT 0,
  category         TEXT NOT NULL DEFAULT 'other',
  featured         BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add logo_url if table already existed without it
ALTER TABLE public.games ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- ─── TOURNAMENTS TABLE ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tournaments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  game_id          UUID REFERENCES public.games(id) ON DELETE SET NULL,
  status           TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','ongoing','completed')),
  date             TIMESTAMPTZ NOT NULL,
  prize_pool       TEXT NOT NULL DEFAULT '0',
  max_players      INTEGER NOT NULL DEFAULT 64,
  current_players  INTEGER NOT NULL DEFAULT 0,
  duration         TEXT NOT NULL DEFAULT '2h',
  winner           TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── ANNOUNCEMENTS TABLE ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.announcements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'info' CHECK (type IN ('info','warning','success','event')),
  pinned      BOOLEAN NOT NULL DEFAULT false,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── POSTS TABLE ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.posts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id  UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  tag        TEXT NOT NULL DEFAULT 'general' CHECK (tag IN ('general','tournament','tips','clips')),
  likes      INTEGER NOT NULL DEFAULT 0,
  comments   INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── LIVE UPDATES TABLE ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.live_updates (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id  UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  message        TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── AUTO-CREATE PROFILE ON SIGNUP ─────────────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO public.profiles (id, username, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email,'@',1)),
    NEW.email,
    'USER'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- ─── SEED DEFAULT GAMES (with logos) ───────────────────────
-- Only inserts if table is empty
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.games LIMIT 1) THEN
    INSERT INTO public.games (name, description, icon, logo_url, badge, player_count, tournament_count, category, featured)
    VALUES
      ('eFootball',           'The ultimate mobile football experience with real-time matchmaking and seasonal competitions.',          '⚽', '/games/efootball.webp',   'Popular',  12500, 18, 'sports',        false),
      ('EA FC Mobile',        'EA Sports FC Mobile brings the world''s most popular sport to your fingertips.',                       '⚽', '/games/fifa-mobile.webp', 'Hot',      18200, 22, 'sports',        false),
      ('Call of Duty Mobile', 'Iconic FPS combat brought to mobile — battle royale, multiplayer, and ranked modes.',                  '🔫', '/games/cod-mobile.webp',  'Trending', 28400, 32, 'fps',           true),
      ('PUBG Mobile',         'Drop in, loot up, and outlast 99 rivals in the original mobile battle royale.',                       '🪖', '/games/pubg.webp',        'Popular',  19800, 25, 'battle-royale', false),
      ('Free Fire',           'Fast-paced 10-minute battle royale built for mobile — quick games, big wins.',                        '🔥', '/games/free-fire.webp',   'New',      22100, 21, 'battle-royale', false);
  END IF;
END $$;

-- ─── ROW LEVEL SECURITY ─────────────────────────────────────
ALTER TABLE public.games         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_updates  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "games_read"   ON public.games;
DROP POLICY IF EXISTS "games_write"  ON public.games;
CREATE POLICY "games_read"  ON public.games FOR SELECT USING (true);
CREATE POLICY "games_write" ON public.games FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));

DROP POLICY IF EXISTS "tourn_read"  ON public.tournaments;
DROP POLICY IF EXISTS "tourn_write" ON public.tournaments;
CREATE POLICY "tourn_read"  ON public.tournaments FOR SELECT USING (true);
CREATE POLICY "tourn_write" ON public.tournaments FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));

DROP POLICY IF EXISTS "ann_read"  ON public.announcements;
DROP POLICY IF EXISTS "ann_write" ON public.announcements;
CREATE POLICY "ann_read"  ON public.announcements FOR SELECT
  USING (is_active = true OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));
CREATE POLICY "ann_write" ON public.announcements FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));

DROP POLICY IF EXISTS "posts_read"         ON public.posts;
DROP POLICY IF EXISTS "posts_insert"       ON public.posts;
DROP POLICY IF EXISTS "posts_delete_own"   ON public.posts;
DROP POLICY IF EXISTS "posts_delete_admin" ON public.posts;
CREATE POLICY "posts_read"         ON public.posts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "posts_insert"       ON public.posts FOR INSERT WITH CHECK (auth.uid() = author_id);
CREATE POLICY "posts_delete_own"   ON public.posts FOR DELETE USING (auth.uid() = author_id);
CREATE POLICY "posts_delete_admin" ON public.posts FOR DELETE
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));

DROP POLICY IF EXISTS "lu_read"  ON public.live_updates;
DROP POLICY IF EXISTS "lu_write" ON public.live_updates;
CREATE POLICY "lu_read"  ON public.live_updates FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "lu_write" ON public.live_updates FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('ADMIN','MODERATOR')));


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_phase1_core_schema.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay Phase 1: Core Infrastructure Migration
-- Organizer System + RBAC Permissions + Audit Foundation
-- Run AFTER existing migrations
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. EXTEND PROFILES: Add SUPER_ADMIN role ─────────────────────────────────
alter table public.profiles 
  drop constraint if exists profiles_role_check,
  add constraint profiles_role_check 
    check (role in ('USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'));

-- Update existing profiles to have proper role defaults
update public.profiles set role = 'USER' where role is null;

-- ── 2. ORGANIZERS TABLE ─────────────────────────────────────────────────────
create table if not exists public.organizers (
  id                  uuid        primary key default gen_random_uuid(),
  name                text        not null,
  slug                text        not null unique,
  description         text        null,
  avatar_url          text        null,
  banner_url          text        null,
  owner_id            uuid        not null references public.profiles(id) on delete cascade,
  visibility          text        not null default 'public' 
                                    check (visibility in ('public', 'private', 'unlisted')),
  verified_status     text        not null default 'unverified'
                                    check (verified_status in ('unverified', 'pending', 'verified', 'featured')),
  website_url         text        null,
  twitter_url         text        null,
  discord_url         text        null,
  youtube_url         text        null,
  twitch_url          text        null,
  tournament_count    int         not null default 0,
  follower_count      int         not null default 0,
  total_prize_pool    bigint      not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

alter table public.organizers enable row level security;

-- RLS: Owner or admin can manage (doesn't depend on other tables)
 drop policy if exists "organizers_manage" on public.organizers;
 create policy "organizers_manage" on public.organizers for all using (
   owner_id = auth.uid() or
   exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

-- Index for slug lookups
 create index if not exists idx_organizers_slug on public.organizers(slug);
 create index if not exists idx_organizers_owner on public.organizers(owner_id);
 create index if not exists idx_organizers_verified on public.organizers(verified_status) where verified_status = 'verified';

-- ── 3. ORGANIZER MEMBERS (Staff) ──────────────────────────────────────────────
create table if not exists public.organizer_members (
  id                  uuid        primary key default gen_random_uuid(),
  organizer_id        uuid        not null references public.organizers(id) on delete cascade,
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  role                text        not null default 'member'
                                    check (role in ('member', 'moderator', 'manager', 'co_host')),
  can_host_tournaments boolean    not null default false,
  can_manage_staff    boolean     not null default false,
  can_edit_branding   boolean     not null default false,
  added_by            uuid        null references public.profiles(id) on delete set null,
  added_at            timestamptz not null default now(),
  unique (organizer_id, user_id)
);

alter table public.organizer_members enable row level security;

 drop policy if exists "organizer_members_view" on public.organizer_members;
 create policy "organizer_members_view" on public.organizer_members for select using (true);

 drop policy if exists "organizer_members_manage" on public.organizer_members;
 create policy "organizer_members_manage" on public.organizer_members for all using (
   exists (
     select 1 from public.organizers o 
     where o.id = organizer_id 
     and (o.owner_id = auth.uid() or exists (
       select 1 from public.organizer_members om 
       where om.organizer_id = o.id 
       and om.user_id = auth.uid() 
       and om.can_manage_staff = true
     ))
   ) or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

 create index if not exists idx_organizer_members_org on public.organizer_members(organizer_id);
 create index if not exists idx_organizer_members_user on public.organizer_members(user_id);

-- RLS: Public can view public organizers (must be after organizer_members table exists)
 drop policy if exists "organizers_public_view" on public.organizers;
 create policy "organizers_public_view" on public.organizers for select using (
   visibility = 'public' or 
   owner_id = auth.uid() or
   exists (select 1 from public.organizer_members where organizer_id = id and user_id = auth.uid())
 );

-- ── 4. GLOBAL PERMISSIONS TABLE (Admin-granted moderator permissions) ─────────
create table if not exists global_permissions (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  granted_by          uuid        not null references public.profiles(id) on delete cascade,
  permission          text        not null check (permission in (
    'host_tournaments',      -- Can create tournaments under assigned organizers
    'moderate_content',     -- Can moderate posts/comments
    'review_disputes',      -- Can resolve match disputes
    'manage_users',         -- Can ban/mute users
    'access_audit_logs',    -- Can view audit logs
    'featured_host'         -- Gets featured organizer status
  )),
  scope_type          text        not null default 'global' 
                                    check (scope_type in ('global', 'organizer', 'tournament')),
  scope_id            uuid        null,  -- organizer_id or tournament_id if scoped
  is_active           boolean     not null default true,
  granted_at          timestamptz not null default now(),
  revoked_at          timestamptz null,
  revoked_by          uuid        null references public.profiles(id) on delete set null,
  notes               text        null,
  unique (user_id, permission, scope_type, scope_id)
);

alter table public.global_permissions enable row level security;

-- Only admins can see/manage permissions
 drop policy if exists "permissions_admin_view" on public.global_permissions;
 create policy "permissions_admin_view" on public.global_permissions for select using (
   user_id = auth.uid() or  -- Users can see their own permissions
   exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

 drop policy if exists "permissions_admin_manage" on public.global_permissions;
 create policy "permissions_admin_manage" on public.global_permissions for all using (
   exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

 create index if not exists idx_permissions_user on public.global_permissions(user_id);
 create index if not exists idx_permissions_active on public.global_permissions(user_id, is_active) where is_active = true;

-- ── 5. EXTEND TOURNAMENTS: Add organizer linkage and tournament types ─────────
alter table public.tournaments
  add column if not exists organizer_id      uuid        null references public.organizers(id) on delete set null,
  add column if not exists tournament_family text        not null default 'esports' 
                                                  check (tournament_family in ('esports', 'football', 'league')),
  add column if not exists tournament_type   text        not null default 'single_elimination'
                                                  check (tournament_type in (
                                                    'single_elimination', 'double_elimination', 'swiss', 
                                                    'round_robin', 'ladder', 'free_for_all', 'gauntlet',
                                                    'league', 'group_stage', 'group_knockout', 'custom'
                                                  )),
  add column if not exists season_name       text        null,  -- For football leagues
  add column if not exists season_year       int         null,
  add column if not exists category          text        null,  -- For multi-category tournaments
  add column if not exists requires_check_in boolean     not null default false,
  add column if not exists bracket_lock_at   timestamptz null,
  add column if not exists refund_policy     text        null,
  add column if not exists min_players       int         null default 2,
  add column if not exists team_size         int         null default 1;  -- 1 = solo, >1 = team

-- Index for organizer lookups
 create index if not exists idx_tournaments_organizer on public.tournaments(organizer_id);
 create index if not exists idx_tournaments_family on public.tournaments(tournament_family);

-- ── 6. TOURNAMENT STAFF (Granular tournament-level permissions) ─────────────
create table if not exists public.tournament_staff (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  role                text        not null check (role in (
    'host',           -- Full control
    'manager',        -- Can edit setup, manage registrations
    'bracket_manager', -- Can manage brackets, seeding, scores
    'reporter',       -- Can report results
    'referee',        -- Can attest/confirm results
    'streamer',       -- Can update stream info
    'observer'        -- Read-only access
  )),
  added_by            uuid        null references public.profiles(id) on delete set null,
  added_at            timestamptz not null default now(),
  unique (tournament_id, user_id)
);

alter table public.tournament_staff enable row level security;

 drop policy if exists "tournament_staff_view" on public.tournament_staff;
 create policy "tournament_staff_view" on public.tournament_staff for select using (true);

 drop policy if exists "tournament_staff_manage" on public.tournament_staff;
 create policy "tournament_staff_manage" on public.tournament_staff for all using (
   exists (
     select 1 from public.tournaments t
     left join public.tournament_staff ts on ts.tournament_id = t.id and ts.user_id = auth.uid()
     left join public.organizers o on o.id = t.organizer_id
     left join public.organizer_members om on om.organizer_id = o.id and om.user_id = auth.uid()
     where t.id = tournament_id
     and (
       t.created_by = auth.uid() or
       ts.role = 'host' or
       o.owner_id = auth.uid() or
       om.can_host_tournaments = true or
       exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
     )
   )
 );

 create index if not exists idx_tournament_staff_tournament on public.tournament_staff(tournament_id);
 create index if not exists idx_tournament_staff_user on public.tournament_staff(user_id);

-- ── 7. EXTEND TOURNAMENT PARTICIPANTS: Add team support ──────────────────────
alter table public.tournament_participants
  add column if not exists team_id           uuid        null,  -- Future: teams support
  add column if not exists display_name      text        null,  -- For team tournaments
  add column if not exists seed_source       text        null,  -- 'manual', 'ranking', 'random', 'registration_order'
  add column if not exists division          text        null,  -- For multi-division tournaments
  add column if not exists group_id          uuid        null;  -- For group stage tournaments

-- ── 8. STANDINGS SNAPSHOTS (For football/league tournaments) ───────────────
create table if not exists public.standings_snapshots (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  group_id            uuid        null,  -- null = overall
  round_number        int         not null default 1,
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  position            int         not null,
  played              int         not null default 0,
  wins                int         not null default 0,
  draws               int         not null default 0,
  losses              int         not null default 0,
  goals_for           int         not null default 0,
  goals_against       int         not null default 0,
  goal_difference     int         not null default 0,
  points              int         not null default 0,
  clean_sheets        int         not null default 0,
  form                text[]      null,  -- Last 5 results: ['W', 'D', 'L', 'W', 'W']
  snapshot_at         timestamptz not null default now()
);

alter table public.standings_snapshots enable row level security;
 create policy "standings_public_view" on public.standings_snapshots for select using (true);

 create index if not exists idx_standings_tournament on public.standings_snapshots(tournament_id);
 create index if not exists idx_standings_round on public.standings_snapshots(tournament_id, round_number);

-- ── 9. FIXTURES (For football tournaments) ───────────────────────────────────
create table if not exists public.fixtures (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  round_number        int         not null,  -- Matchday/Round
  group_id            uuid        null,
  home_participant_id uuid        null references public.profiles(id) on delete set null,
  away_participant_id uuid        null references public.profiles(id) on delete set null,
  home_score          int         null,
  away_score          int         null,
  home_forfeit        boolean     not null default false,
  away_forfeit        boolean     not null default false,
  scheduled_at        timestamptz null,
  played_at           timestamptz null,
  venue               text        null,
  status              text        not null default 'scheduled'
                                    check (status in ('scheduled', 'in_progress', 'completed', 'postponed', 'cancelled')),
  notes               text        null,
  created_at          timestamptz not null default now()
);

alter table public.fixtures enable row level security;
 create policy "fixtures_public_view" on public.fixtures for select using (true);
 create policy "fixtures_staff_manage" on public.fixtures for all using (
   exists (
     select 1 from public.tournament_staff ts 
     where ts.tournament_id = fixtures.tournament_id 
     and ts.user_id = auth.uid()
     and ts.role in ('host', 'manager', 'bracket_manager', 'reporter')
   ) or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

 create index if not exists idx_fixtures_tournament on public.fixtures(tournament_id);
 create index if not exists idx_fixtures_round on public.fixtures(tournament_id, round_number);

-- ── 10. PLAYER STATS (For football tournaments) ──────────────────────────────
create table if not exists public.player_stats (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  matches_played      int         not null default 0,
  goals               int         not null default 0,
  assists             int         not null default 0,
  clean_sheets        int         not null default 0,
  yellow_cards        int         not null default 0,
  red_cards           int         not null default 0,
  mvp_count           int         not null default 0,
  updated_at          timestamptz not null default now(),
  unique (tournament_id, user_id)
);

alter table public.player_stats enable row level security;
 create policy "player_stats_public_view" on public.player_stats for select using (true);
 create policy "player_stats_staff_manage" on public.player_stats for all using (
   exists (
     select 1 from public.tournament_staff ts 
     where ts.tournament_id = player_stats.tournament_id 
     and ts.user_id = auth.uid()
     and ts.role in ('host', 'manager', 'bracket_manager', 'reporter')
   ) or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'SUPER_ADMIN'))
 );

-- ── 11. EXTENDED AUDIT LOGS ──────────────────────────────────────────────────
alter table public.audit_logs
  add column if not exists ip_address      text        null,
  add column if not exists user_agent      text        null,
  add column if not exists severity        text        not null default 'info'
                                                  check (severity in ('debug', 'info', 'warning', 'critical')),
  add column if not exists change_type     text        null,  -- 'create', 'update', 'delete', 'grant', 'revoke'
  add column if not exists previous_value  jsonb       null,
  add column if not exists new_value       jsonb       null;

-- Index for audit log queries
 create index if not exists idx_audit_logs_actor on public.audit_logs(actor_id);
 create index if not exists idx_audit_logs_action on public.audit_logs(action);
 create index if not exists idx_audit_logs_target on public.audit_logs(target_type, target_id);
 create index if not exists idx_audit_logs_severity on public.audit_logs(severity) where severity in ('warning', 'critical');
 create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

-- ── 12. SECURITY FUNCTIONS ───────────────────────────────────────────────────

-- Check if user has global permission
create or replace function public.has_global_permission(
  p_user_id uuid,
  p_permission text,
  p_scope_type text default 'global',
  p_scope_id uuid default null
) returns boolean language plpgsql security definer as $$
begin
  return exists (
    select 1 from public.global_permissions
    where user_id = p_user_id
      and permission = p_permission
      and is_active = true
      and (scope_type = p_scope_type or scope_type = 'global')
      and (scope_id = p_scope_id or scope_id is null)
  ) or exists (
    select 1 from public.profiles where id = p_user_id and role in ('ADMIN', 'SUPER_ADMIN')
  );
end;
$$;

-- Check if user can host tournaments for an organizer
create or replace function public.can_host_for_organizer(
  p_user_id uuid,
  p_organizer_id uuid
) returns boolean language plpgsql security definer as $$
begin
  -- Super admins and admins always can
  if exists (select 1 from public.profiles where id = p_user_id and role in ('ADMIN', 'SUPER_ADMIN')) then
    return true;
  end if;
  
  -- Organizer owner can
  if exists (select 1 from public.organizers where id = p_organizer_id and owner_id = p_user_id) then
    return true;
  end if;
  
  -- Members with can_host_tournaments can
  if exists (
    select 1 from public.organizer_members
    where organizer_id = p_organizer_id
      and user_id = p_user_id
      and can_host_tournaments = true
  ) then
    return true;
  end if;
  
  -- Global host_tournaments permission grants access to assigned organizers
  if exists (
    select 1 from public.global_permissions
    where user_id = p_user_id
      and permission = 'host_tournaments'
      and is_active = true
      and (scope_type = 'organizer' and scope_id = p_organizer_id)
  ) then
    return true;
  end if;
  
  return false;
end;
$$;

-- Check tournament staff role
create or replace function public.get_tournament_role(
  p_user_id uuid,
  p_tournament_id uuid
) returns text language plpgsql security definer as $$
declare
  v_role text;
begin
  -- Check if user is admin/superadmin
  select role into v_role from public.profiles where id = p_user_id;
  if v_role in ('ADMIN', 'SUPER_ADMIN') then
    return 'admin';
  end if;
  
  -- Check if tournament creator
  if exists (select 1 from public.tournaments where id = p_tournament_id and created_by = p_user_id) then
    return 'host';
  end if;
  
  -- Check tournament staff role
  select ts.role into v_role
  from public.tournament_staff ts
  where ts.tournament_id = p_tournament_id and ts.user_id = p_user_id;
  
  if v_role is not null then
    return v_role;
  end if;
  
  -- Check organizer ownership
  if exists (
    select 1 from public.tournaments t
    join public.organizers o on o.id = t.organizer_id
    where t.id = p_tournament_id and o.owner_id = p_user_id
  ) then
    return 'host';
  end if;
  
  return null;
end;
$$;

-- Grant execute permissions
grant execute on function public.has_global_permission(uuid, text, text, uuid) to authenticated;
grant execute on function public.can_host_for_organizer(uuid, uuid) to authenticated;
grant execute on function public.get_tournament_role(uuid, uuid) to authenticated;

-- ── 13. TRIGGER: Update organizer stats ───────────────────────────────────────
create or replace function public.update_organizer_stats()
returns trigger language plpgsql security definer as $$
begin
  if (tg_op = 'INSERT' or tg_op = 'UPDATE') and new.organizer_id is not null then
    update public.organizers set
      tournament_count = (select count(*) from public.tournaments where organizer_id = new.organizer_id),
      total_prize_pool = coalesce((select sum(prize_amount) from public.tournaments where organizer_id = new.organizer_id), 0),
      updated_at = now()
    where id = new.organizer_id;
  end if;
  
  if (tg_op = 'DELETE' or tg_op = 'UPDATE') and old.organizer_id is not null and old.organizer_id is distinct from new.organizer_id then
    update public.organizers set
      tournament_count = (select count(*) from public.tournaments where organizer_id = old.organizer_id),
      total_prize_pool = coalesce((select sum(prize_amount) from public.tournaments where organizer_id = old.organizer_id), 0),
      updated_at = now()
    where id = old.organizer_id;
  end if;
  
  return coalesce(new, old);
end;
$$;

 drop trigger if exists update_organizer_stats_trigger on public.tournaments;
 create trigger update_organizer_stats_trigger
   after insert or update or delete on public.tournaments
   for each row execute function public.update_organizer_stats();

-- ── 14. SEED DEFAULT PLATFORM ORGANIZER ───────────────────────────────────────
insert into public.organizers (id, name, slug, description, owner_id, visibility, verified_status)
select 
  '00000000-0000-0000-0000-000000000001'::uuid,
  'PulsePlay Official',
  'pulseplay-official',
  'The official PulsePlay tournament organizer. Hosting premium esports and football competitions.',
  id,
  'public',
  'verified'
from public.profiles 
where role = 'SUPER_ADMIN' or role = 'ADMIN'
limit 1
on conflict (id) do nothing;

-- ══════════════════════════════════════════════════════════════════════════════
-- MIGRATION COMPLETE
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_extended_migration.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Extended Migration: Clubs, Clips, PulsePoints, GamerCred
-- Run AFTER supabase_trust_migration.sql
-- Safe to re-run (uses IF NOT EXISTS + DROP/CREATE for policies)
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Clubs ────────────────────────────────────────────────────────────────
create table if not exists public.clubs (
  id           uuid        primary key default gen_random_uuid(),
  name         text        not null,
  tag          text        not null unique,           -- e.g. "PPFC" (max 5 chars)
  description  text        not null default '',
  logo_url     text        null,
  banner_url   text        null,
  game_id      uuid        null references public.games(id) on delete set null,
  created_by   uuid        not null references public.profiles(id) on delete cascade,
  is_public    boolean     not null default true,
  invite_code  text        not null default substr(md5(random()::text), 1, 8),
  member_count int         not null default 1,
  wins         int         not null default 0,
  losses       int         not null default 0,
  points       int         not null default 0,
  created_at   timestamptz not null default now(),
  constraint clubs_tag_format check (char_length(tag) between 2 and 5)
);

create table if not exists public.club_members (
  id         uuid        primary key default gen_random_uuid(),
  club_id    uuid        not null references public.clubs(id) on delete cascade,
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  role       text        not null default 'member' check (role in ('owner','admin','member')),
  joined_at  timestamptz not null default now(),
  unique (club_id, user_id)
);

alter table public.clubs       enable row level security;
alter table public.club_members enable row level security;

drop policy if exists "Public clubs visible"      on public.clubs;
drop policy if exists "Members can view clubs"    on public.clubs;
drop policy if exists "Authenticated can create"  on public.clubs;
drop policy if exists "Club admins can update"    on public.clubs;
drop policy if exists "Platform admins all clubs" on public.clubs;
drop policy if exists "Public club members"       on public.club_members;
drop policy if exists "Auth can join clubs"       on public.club_members;
drop policy if exists "Members can leave"         on public.club_members;
drop policy if exists "Platform admins members"   on public.club_members;

create policy "Public clubs visible"
  on public.clubs for select using (is_public = true or created_by = auth.uid());

create policy "Authenticated can create clubs"
  on public.clubs for insert with check (auth.uid() = created_by);

create policy "Club admins can update"
  on public.clubs for update using (
    exists (select 1 from public.club_members where club_id = id and user_id = auth.uid() and role in ('owner','admin'))
  );

create policy "Platform admins all clubs"
  on public.clubs for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

create policy "Public club members visible"
  on public.club_members for select using (true);

create policy "Auth can join clubs"
  on public.club_members for insert with check (auth.uid() = user_id);

create policy "Members can leave"
  on public.club_members for delete using (auth.uid() = user_id);

create policy "Platform admins members"
  on public.club_members for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 2. Clips ────────────────────────────────────────────────────────────────
create table if not exists public.clips (
  id              uuid        primary key default gen_random_uuid(),
  user_id         uuid        not null references public.profiles(id) on delete cascade,
  game_id         uuid        null references public.games(id) on delete set null,
  tournament_id   uuid        null references public.tournaments(id) on delete set null,
  title           text        not null,
  description     text        not null default '',
  object_key      text        not null,          -- Supabase Storage path
  thumbnail_key   text        null,
  duration_secs   int         not null default 0,
  likes_count     int         not null default 0,
  reposts_count   int         not null default 0,
  views_count     int         not null default 0,
  comments_count  int         not null default 0,
  is_published    boolean     not null default false, -- false until processed
  is_featured     boolean     not null default false,
  created_at      timestamptz not null default now()
);

create table if not exists public.clip_interactions (
  id         uuid        primary key default gen_random_uuid(),
  clip_id    uuid        not null references public.clips(id) on delete cascade,
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  type       text        not null check (type in ('like','repost','view')),
  created_at timestamptz not null default now(),
  unique (clip_id, user_id, type)
);

alter table public.clips             enable row level security;
alter table public.clip_interactions enable row level security;

drop policy if exists "Public clips"           on public.clips;
drop policy if exists "Auth upload clips"      on public.clips;
drop policy if exists "Owner edit clips"       on public.clips;
drop policy if exists "Platform admin clips"   on public.clips;
drop policy if exists "Public interactions"    on public.clip_interactions;
drop policy if exists "Auth interact"          on public.clip_interactions;
drop policy if exists "Remove own interaction" on public.clip_interactions;

create policy "Published clips visible"
  on public.clips for select using (is_published = true or user_id = auth.uid());

create policy "Auth upload clips"
  on public.clips for insert with check (auth.uid() = user_id);

create policy "Owner edit clips"
  on public.clips for update using (auth.uid() = user_id);

create policy "Platform admin clips"
  on public.clips for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

create policy "Public clip interactions visible"
  on public.clip_interactions for select using (true);

create policy "Auth can interact with clips"
  on public.clip_interactions for insert with check (auth.uid() = user_id);

create policy "Remove own interaction"
  on public.clip_interactions for delete using (auth.uid() = user_id);

-- ── 3. PulsePoints Ledger ───────────────────────────────────────────────────
create table if not exists public.pulsepoints_ledger (
  id            bigserial   primary key,
  user_id       uuid        not null references public.profiles(id) on delete cascade,
  delta         int         not null,             -- +/- points
  reason        text        not null,             -- human-readable reason
  ref_type      text        null,                 -- 'tournament_join', 'clip_like', etc.
  ref_id        uuid        null,
  balance_after int         not null default 0,
  created_at    timestamptz not null default now()
);

-- Materialized balance view
create or replace view public.pulsepoints_balances as
  select user_id, coalesce(sum(delta), 0) as balance
  from public.pulsepoints_ledger
  group by user_id;

alter table public.pulsepoints_ledger enable row level security;

drop policy if exists "Own ledger select"  on public.pulsepoints_ledger;
drop policy if exists "System insert only" on public.pulsepoints_ledger;
drop policy if exists "Admin read ledger"  on public.pulsepoints_ledger;

create policy "Users see own ledger"
  on public.pulsepoints_ledger for select using (auth.uid() = user_id);

create policy "Admins read all ledger"
  on public.pulsepoints_ledger for select using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

create policy "Authenticated can insert ledger entries"
  on public.pulsepoints_ledger for insert with check (auth.uid() = user_id);

-- ── 4. GamerCred Scores ─────────────────────────────────────────────────────
create table if not exists public.gamercred_scores (
  id                    uuid        primary key default gen_random_uuid(),
  user_id               uuid        not null unique references public.profiles(id) on delete cascade,
  score                 int         not null default 1000,  -- ELO-style, starts at 1000
  wins                  int         not null default 0,
  losses                int         not null default 0,
  tournaments_played    int         not null default 0,
  disputes_opened       int         not null default 0,
  disputes_won          int         not null default 0,
  sportsmanship_flags   int         not null default 0,     -- negative signals
  verified_badge        boolean     not null default false,
  updated_at            timestamptz not null default now()
);

alter table public.gamercred_scores enable row level security;

drop policy if exists "Public gamercred"  on public.gamercred_scores;
drop policy if exists "Admin gamercred"   on public.gamercred_scores;
drop policy if exists "Self insert cred"  on public.gamercred_scores;

create policy "GamerCred scores are public"
  on public.gamercred_scores for select using (true);

create policy "Users can upsert own cred"
  on public.gamercred_scores for insert with check (auth.uid() = user_id);

create policy "Platform admins manage cred"
  on public.gamercred_scores for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 5. Guides ───────────────────────────────────────────────────────────────
create table if not exists public.guides (
  id           uuid        primary key default gen_random_uuid(),
  game_id      uuid        null references public.games(id) on delete cascade,
  author_id    uuid        not null references public.profiles(id) on delete cascade,
  title        text        not null,
  content      text        not null,
  category     text        not null default 'general'
               check (category in ('beginner','tactics','formation','skills','meta','general')),
  likes_count  int         not null default 0,
  is_published boolean     not null default true,
  created_at   timestamptz not null default now()
);

alter table public.guides enable row level security;

drop policy if exists "Public guides"   on public.guides;
drop policy if exists "Auth write guide" on public.guides;

create policy "Published guides are public"
  on public.guides for select using (is_published = true);

create policy "Authenticated can write guides"
  on public.guides for insert with check (auth.uid() = author_id);

create policy "Admin manage guides"
  on public.guides for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 6. Indexes for performance ───────────────────────────────────────────────
create index if not exists idx_clips_game_id      on public.clips(game_id);
create index if not exists idx_clips_user_id      on public.clips(user_id);
create index if not exists idx_clips_published    on public.clips(is_published, created_at desc);
create index if not exists idx_club_members_club  on public.club_members(club_id);
create index if not exists idx_club_members_user  on public.club_members(user_id);
create index if not exists idx_pp_ledger_user     on public.pulsepoints_ledger(user_id, created_at desc);
create index if not exists idx_gamercred_score    on public.gamercred_scores(score desc);
create index if not exists idx_guides_game        on public.guides(game_id, created_at desc);

-- ── 7. PulsePoints earn triggers ─────────────────────────────────────────────
-- Auto-award points when a user joins a tournament
create or replace function public.award_join_points()
returns trigger language plpgsql security definer as $$
begin
  insert into public.pulsepoints_ledger(user_id, delta, reason, ref_type, ref_id, balance_after)
  values (
    NEW.user_id, 10, 'Joined tournament', 'tournament_join', NEW.tournament_id,
    coalesce((select sum(delta) from public.pulsepoints_ledger where user_id = NEW.user_id), 0) + 10
  );
  return NEW;
end;
$$;

drop trigger if exists trg_award_join_points on public.tournament_participants;
create trigger trg_award_join_points
  after insert on public.tournament_participants
  for each row execute function public.award_join_points();

-- ══════════════════════════════════════════════════════════════════════════════
-- Done. Verify tables:
--   select table_name from information_schema.tables
--   where table_schema = 'public' order by table_name;
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_community_migration.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Community System Migration
-- Run after supabase_trust_migration.sql and supabase_extended_migration.sql
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Post Reactions (replaces simple likes counter) ───────────────────────
create table if not exists public.post_reactions (
  id            uuid        primary key default gen_random_uuid(),
  post_id       uuid        not null references public.posts(id) on delete cascade,
  user_id       uuid        not null references public.profiles(id) on delete cascade,
  reaction_type text        not null default 'like'
                            check (reaction_type in ('like','fire','trophy','clap','mind_blown')),
  created_at    timestamptz not null default now(),
  unique (post_id, user_id, reaction_type)
);

-- ── 2. Post Comments (threaded) ─────────────────────────────────────────────
create table if not exists public.post_comments (
  id            uuid        primary key default gen_random_uuid(),
  post_id       uuid        not null references public.posts(id) on delete cascade,
  parent_id     uuid        null references public.post_comments(id) on delete cascade,
  author_id     uuid        not null references public.profiles(id) on delete cascade,
  content       text        not null,
  upvotes       int         not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists idx_post_comments_post    on public.post_comments(post_id, created_at desc);
create index if not exists idx_post_comments_parent  on public.post_comments(parent_id);

-- ── 3. Post Saves / Bookmarks ───────────────────────────────────────────────
create table if not exists public.post_saves (
  id         uuid        primary key default gen_random_uuid(),
  post_id    uuid        not null references public.posts(id) on delete cascade,
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);

-- ── 4. Post Reposts (quote reposts) ─────────────────────────────────────────
create table if not exists public.post_reposts (
  id            uuid        primary key default gen_random_uuid(),
  original_id   uuid        not null references public.posts(id) on delete cascade,
  reposter_id   uuid        not null references public.profiles(id) on delete cascade,
  quote_text    text        null,
  created_at    timestamptz not null default now(),
  unique (original_id, reposter_id)
);

-- ── 5. Content Reports ──────────────────────────────────────────────────────
create table if not exists public.content_reports (
  id            uuid        primary key default gen_random_uuid(),
  reporter_id   uuid        not null references public.profiles(id) on delete cascade,
  content_type  text        not null check (content_type in ('post','clip','comment','profile')),
  content_id    uuid        not null,
  reason        text        not null check (reason in (
    'spam','hate_speech','harassment','misinformation',
    'adult_content','violence','cheating','other'
  )),
  description   text        null,
  status        text        not null default 'pending'
                            check (status in ('pending','reviewed','actioned','dismissed')),
  reviewed_by   uuid        null references public.profiles(id),
  reviewed_at   timestamptz null,
  action_taken  text        null,
  created_at    timestamptz not null default now()
);

create index if not exists idx_reports_status on public.content_reports(status, created_at desc);

-- ── 6. Moderation Logs ──────────────────────────────────────────────────────
create table if not exists public.moderation_logs (
  id            bigserial   primary key,
  moderator_id  uuid        not null references public.profiles(id),
  action        text        not null check (action in (
    'delete_post','delete_clip','delete_comment','ban_user','unban_user',
    'mute_user','unmute_user','adjust_gamercred','feature_content',
    'dismiss_report','action_report','warn_user'
  )),
  target_type   text        not null,
  target_id     uuid        not null,
  reason        text        not null,
  notes         text        null,
  created_at    timestamptz not null default now()
);

-- ── 7. Followers ────────────────────────────────────────────────────────────
create table if not exists public.follows (
  id           uuid        primary key default gen_random_uuid(),
  follower_id  uuid        not null references public.profiles(id) on delete cascade,
  following_id uuid        not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (follower_id, following_id),
  check (follower_id != following_id)
);

create index if not exists idx_follows_follower  on public.follows(follower_id);
create index if not exists idx_follows_following on public.follows(following_id);

-- ── 8. Rivalries ────────────────────────────────────────────────────────────
create table if not exists public.rivalries (
  id           uuid        primary key default gen_random_uuid(),
  player_a     uuid        not null references public.profiles(id) on delete cascade,
  player_b     uuid        not null references public.profiles(id) on delete cascade,
  game_id      uuid        null references public.games(id) on delete set null,
  wins_a       int         not null default 0,
  wins_b       int         not null default 0,
  matches      int         not null default 0,
  last_match   timestamptz null,
  created_at   timestamptz not null default now(),
  unique (player_a, player_b, game_id)
);

-- ── 9. Notifications ────────────────────────────────────────────────────────
create table if not exists public.notifications (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references public.profiles(id) on delete cascade,
  type         text        not null check (type in (
    'like','comment','repost','follow','tournament_join',
    'match_start','dispute_update','mention','achievement','system'
  )),
  title        text        not null,
  body         text        not null default '',
  ref_type     text        null,
  ref_id       uuid        null,
  is_read      boolean     not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, is_read, created_at desc);

-- ── 10. Community Events ────────────────────────────────────────────────────
create table if not exists public.community_events (
  id           uuid        primary key default gen_random_uuid(),
  title        text        not null,
  description  text        not null default '',
  type         text        not null check (type in (
    'clip_of_week','strategy_friday','community_tournament',
    'king_of_hill','weekly_challenge','season_finale'
  )),
  game_id      uuid        null references public.games(id) on delete set null,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  prize_pool   text        null,
  is_active    boolean     not null default true,
  created_at   timestamptz not null default now()
);

-- ── 11. Daily Challenges ────────────────────────────────────────────────────
create table if not exists public.daily_challenges (
  id           uuid        primary key default gen_random_uuid(),
  title        text        not null,
  description  text        not null,
  type         text        not null check (type in (
    'play_match','upload_clip','post_comment','join_tournament',
    'follow_player','win_match','complete_profile'
  )),
  points_reward int        not null default 10,
  is_active    boolean     not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.user_challenge_progress (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references public.profiles(id) on delete cascade,
  challenge_id uuid        not null references public.daily_challenges(id) on delete cascade,
  completed    boolean     not null default false,
  completed_at timestamptz null,
  date_key     text        not null, -- 'YYYY-MM-DD' to scope to today
  created_at   timestamptz not null default now(),
  unique (user_id, challenge_id, date_key)
);

-- ── 12. Clip Comments ───────────────────────────────────────────────────────
create table if not exists public.clip_comments (
  id           uuid        primary key default gen_random_uuid(),
  clip_id      uuid        not null references public.clips(id) on delete cascade,
  parent_id    uuid        null references public.clip_comments(id) on delete cascade,
  author_id    uuid        not null references public.profiles(id) on delete cascade,
  content      text        not null,
  upvotes      int         not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists idx_clip_comments_clip on public.clip_comments(clip_id, created_at desc);

-- ── 13. Add columns to existing tables ──────────────────────────────────────

-- posts: add reposts_count, saves_count, reaction_counts
alter table public.posts add column if not exists reposts_count int not null default 0;
alter table public.posts add column if not exists saves_count   int not null default 0;

-- clips: add comments_count if missing
alter table public.clips add column if not exists comments_count int not null default 0;

-- profiles: add follower/following counts, match stats
alter table public.profiles add column if not exists followers_count  int not null default 0;
alter table public.profiles add column if not exists following_count  int not null default 0;
alter table public.profiles add column if not exists matches_played   int not null default 0;
alter table public.profiles add column if not exists matches_won      int not null default 0;
alter table public.profiles add column if not exists tournaments_won  int not null default 0;
alter table public.profiles add column if not exists region           text null;
alter table public.profiles add column if not exists is_muted         boolean not null default false;

-- ── 14. RLS Policies ────────────────────────────────────────────────────────
alter table public.post_reactions      enable row level security;
alter table public.post_comments       enable row level security;
alter table public.post_saves          enable row level security;
alter table public.post_reposts        enable row level security;
alter table public.content_reports     enable row level security;
alter table public.moderation_logs     enable row level security;
alter table public.follows             enable row level security;
alter table public.rivalries           enable row level security;
alter table public.notifications       enable row level security;
alter table public.community_events    enable row level security;
alter table public.daily_challenges    enable row level security;
alter table public.user_challenge_progress enable row level security;
alter table public.clip_comments       enable row level security;

-- Reactions
drop policy if exists "Public read reactions"    on public.post_reactions;
drop policy if exists "Auth react"               on public.post_reactions;
drop policy if exists "Remove own reaction"      on public.post_reactions;
create policy "Public read reactions"   on public.post_reactions for select using (true);
create policy "Auth can react"          on public.post_reactions for insert with check (auth.uid() = user_id);
create policy "Remove own reaction"     on public.post_reactions for delete using (auth.uid() = user_id);

-- Comments
drop policy if exists "Public read comments"   on public.post_comments;
drop policy if exists "Auth comment"           on public.post_comments;
drop policy if exists "Delete own comment"     on public.post_comments;
create policy "Public read comments"  on public.post_comments for select using (true);
create policy "Auth can comment"      on public.post_comments for insert with check (auth.uid() = author_id);
create policy "Delete own comment"    on public.post_comments for delete using (
  auth.uid() = author_id or
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- Saves
drop policy if exists "Own saves"    on public.post_saves;
create policy "Own saves only"  on public.post_saves for all using (auth.uid() = user_id);

-- Reposts
drop policy if exists "Public reposts"  on public.post_reposts;
drop policy if exists "Auth repost"     on public.post_reposts;
create policy "Public reposts"  on public.post_reposts for select using (true);
create policy "Auth repost"     on public.post_reposts for insert with check (auth.uid() = reposter_id);
create policy "Delete own repost" on public.post_reposts for delete using (auth.uid() = reposter_id);

-- Reports
drop policy if exists "Auth report"          on public.content_reports;
drop policy if exists "Admin read reports"   on public.content_reports;
create policy "Auth can report"       on public.content_reports for insert with check (auth.uid() = reporter_id);
create policy "Admin read reports"    on public.content_reports for select using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);
create policy "Admin update reports"  on public.content_reports for update using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- Moderation logs
drop policy if exists "Admin mod logs" on public.moderation_logs;
create policy "Admins write mod logs" on public.moderation_logs for insert with check (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);
create policy "Admins read mod logs"  on public.moderation_logs for select using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- Follows
drop policy if exists "Public follows"    on public.follows;
drop policy if exists "Auth follow"       on public.follows;
drop policy if exists "Remove own follow" on public.follows;
create policy "Public follows visible"  on public.follows for select using (true);
create policy "Auth can follow"         on public.follows for insert with check (auth.uid() = follower_id);
create policy "Remove own follow"       on public.follows for delete using (auth.uid() = follower_id);

-- Rivalries
drop policy if exists "Public rivalries" on public.rivalries;
create policy "Public rivalries visible" on public.rivalries for select using (true);
create policy "System writes rivalries"  on public.rivalries for all using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- Notifications
drop policy if exists "Own notifications" on public.notifications;
create policy "Users see own notifications" on public.notifications for all using (auth.uid() = user_id);
create policy "System create notifs" on public.notifications for insert with check (true);

-- Community events
drop policy if exists "Public events" on public.community_events;
create policy "Public events visible" on public.community_events for select using (is_active = true);
create policy "Admin manage events"   on public.community_events for all using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- Daily challenges
drop policy if exists "Public challenges" on public.daily_challenges;
create policy "Public challenges visible"  on public.daily_challenges for select using (is_active = true);
create policy "Admin manage challenges"    on public.daily_challenges for all using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);
drop policy if exists "User progress"  on public.user_challenge_progress;
create policy "User own progress"  on public.user_challenge_progress for all using (auth.uid() = user_id);

-- Clip comments
drop policy if exists "Public clip comments"    on public.clip_comments;
drop policy if exists "Auth clip comment"       on public.clip_comments;
create policy "Public clip comments visible" on public.clip_comments for select using (true);
create policy "Auth can clip comment"        on public.clip_comments for insert with check (auth.uid() = author_id);
create policy "Delete own clip comment"      on public.clip_comments for delete using (
  auth.uid() = author_id or
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- ── 15. Seed default daily challenges ───────────────────────────────────────
insert into public.daily_challenges (title, description, type, points_reward) values
  ('Play a Match',         'Compete in any tournament match',       'play_match',        20),
  ('Upload a Clip',        'Share your best play with the community','upload_clip',       30),
  ('Comment on 3 Posts',   'Join conversations in the feed',        'post_comment',      10),
  ('Join a Tournament',    'Register for any upcoming tournament',  'join_tournament',   15),
  ('Follow a Player',      'Follow someone new on PulsePlay',       'follow_player',      5),
  ('Win a Match',          'Secure a victory in a tournament match','win_match',         50),
  ('Complete Your Profile','Fill in your bio and region',           'complete_profile',  25)
on conflict do nothing;

-- ══════════════════════════════════════════════════════════════════════════════
-- Done. 13 new tables, follower/stats columns on profiles.
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_trust_migration.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Trust Infrastructure Migration
-- Run this in Supabase SQL Editor (Project → SQL Editor → New Query)
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Tournament Participants ──────────────────────────────────────────────
create table if not exists public.tournament_participants (
  id              uuid        primary key default gen_random_uuid(),
  tournament_id   uuid        not null references public.tournaments(id) on delete cascade,
  user_id         uuid        not null references public.profiles(id) on delete cascade,
  game_account_id uuid        null,
  status          text        not null default 'joined'
                              check (status in ('joined','checked_in','dropped')),
  joined_at       timestamptz not null default now(),
  unique (tournament_id, user_id)
);

alter table public.tournament_participants enable row level security;

create policy "Users can see participants"
  on public.tournament_participants for select using (true);

create policy "Users can join tournaments"
  on public.tournament_participants for insert
  with check (auth.uid() = user_id);

create policy "Users can leave tournaments"
  on public.tournament_participants for delete
  using (auth.uid() = user_id);

create policy "Admins manage participants"
  on public.tournament_participants for all
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- Derive current_players from participant count (view for convenience)
create or replace view public.tournament_counts as
  select tournament_id, count(*) as participant_count
  from public.tournament_participants
  where status != 'dropped'
  group by tournament_id;

-- ── 2. Matches ──────────────────────────────────────────────────────────────
create table if not exists public.matches (
  id              uuid        primary key default gen_random_uuid(),
  tournament_id   uuid        not null references public.tournaments(id) on delete cascade,
  round           int         not null default 1,
  status          text        not null default 'scheduled'
                              check (status in (
                                'scheduled','in_progress','awaiting_proof',
                                'disputed','verified','settled','canceled'
                              )),
  started_at      timestamptz null,
  proof_due_at    timestamptz null,
  created_at      timestamptz not null default now()
);

alter table public.matches enable row level security;

create policy "Public can view matches"
  on public.matches for select using (true);

create policy "Admins manage matches"
  on public.matches for all
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 3. Evidence Objects ─────────────────────────────────────────────────────
create table if not exists public.evidence_objects (
  id           uuid        primary key default gen_random_uuid(),
  match_id     uuid        not null references public.matches(id) on delete cascade,
  user_id      uuid        not null references public.profiles(id) on delete cascade,
  kind         text        not null check (kind in ('screenshot','video','log','other')),
  object_key   text        not null,
  sha256       text        not null default '',
  phash        text        null,
  captured_at  timestamptz null,
  created_at   timestamptz not null default now()
);

alter table public.evidence_objects enable row level security;

create policy "Users can view evidence for their matches"
  on public.evidence_objects for select using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

create policy "Users can submit evidence"
  on public.evidence_objects for insert with check (auth.uid() = user_id);

create policy "Admins manage evidence"
  on public.evidence_objects for all
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 4. Disputes ─────────────────────────────────────────────────────────────
create table if not exists public.disputes (
  id               uuid        primary key default gen_random_uuid(),
  match_id         uuid        not null unique references public.matches(id) on delete cascade,
  opened_by        uuid        not null references public.profiles(id),
  reason           text        not null,
  state            text        not null default 'open'
                               check (state in ('open','needs_more_info','resolved','canceled')),
  due_by           timestamptz null,
  resolved_by      uuid        null references public.profiles(id),
  resolved_at      timestamptz null,
  resolution       text        null,
  notes            text        null,
  created_at       timestamptz not null default now()
);

alter table public.disputes enable row level security;

create policy "Users can view their own disputes"
  on public.disputes for select
  using (
    auth.uid() = opened_by
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

create policy "Users can open disputes"
  on public.disputes for insert with check (auth.uid() = opened_by);

create policy "Admins manage disputes"
  on public.disputes for all
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 5. Audit Log ────────────────────────────────────────────────────────────
create table if not exists public.audit_log (
  id          bigserial   primary key,
  ts          timestamptz not null default now(),
  actor_id    uuid        null references auth.users(id) on delete set null,
  action      text        not null,
  entity_type text        not null,
  entity_id   uuid        null,
  ip          inet        null,
  user_agent  text        null,
  data        jsonb       not null default '{}'::jsonb
);

alter table public.audit_log enable row level security;

-- Audit log is write-only for authenticated users, read-only for admins
create policy "Users can write audit entries"
  on public.audit_log for insert
  with check (auth.uid() is not null);

create policy "Admins can read audit log"
  on public.audit_log for select
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 6. Outbox Events ────────────────────────────────────────────────────────
create table if not exists public.outbox_events (
  id           bigserial   primary key,
  ts           timestamptz not null default now(),
  topic        text        not null,
  key          text        null,
  payload      jsonb       not null,
  published_at timestamptz null
);

alter table public.outbox_events enable row level security;

create policy "Users can enqueue outbox events"
  on public.outbox_events for insert
  with check (auth.uid() is not null);

create policy "Admins can read outbox"
  on public.outbox_events for select
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 7. game_updates table (if not already run) ──────────────────────────────
create table if not exists public.game_updates (
  id           uuid        primary key default gen_random_uuid(),
  game_id      uuid        null references public.games(id) on delete cascade,
  type         text        not null check (type in ('update','news')),
  title        text        not null,
  content      text        not null,
  tag          text        not null default 'General',
  is_published boolean     not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  created_by   uuid        null references auth.users(id)
);

alter table public.game_updates enable row level security;

-- Drop first so re-running the script is safe
drop policy if exists "Public read game_updates" on public.game_updates;
drop policy if exists "Admin full game_updates"  on public.game_updates;

create policy "Public read game_updates"
  on public.game_updates for select using (is_published = true);

create policy "Admin full game_updates"
  on public.game_updates for all
  using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- Done. Verify with:
--   select table_name from information_schema.tables
--   where table_schema = 'public' order by table_name;
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_tournament_engine.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay Tournament Engine Migration
-- Single-elimination brackets, match reports, confirmations, wallet, GamerCred
-- Run AFTER all previous migrations
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Extend tournaments table ─────────────────────────────────────────────
alter table public.tournaments
  add column if not exists bracket_type    text    not null default 'single_elimination',
  add column if not exists entry_fee       int     not null default 0,
  add column if not exists prize_amount    int     not null default 0,
  add column if not exists currency        text    not null default 'PulsePoints',
  add column if not exists check_in_open   timestamptz null,
  add column if not exists check_in_close  timestamptz null,
  add column if not exists registration_closes timestamptz null,
  add column if not exists bracket_generated boolean not null default false,
  add column if not exists total_rounds    int     null,
  add column if not exists current_round   int     not null default 0,
  add column if not exists runner_up       text    null,
  add column if not exists created_by      uuid    null references public.profiles(id),
  add column if not exists easy_mode       boolean not null default false,
  add column if not exists format          text    not null default 'best_of_1'
                                           check (format in ('best_of_1','best_of_3','best_of_5')),
  add column if not exists rules           text    null,
  add column if not exists is_public       boolean not null default true;

-- ── 2. Tournament admins ────────────────────────────────────────────────────
create table if not exists public.tournament_admins (
  id             uuid        primary key default gen_random_uuid(),
  tournament_id  uuid        not null references public.tournaments(id) on delete cascade,
  user_id        uuid        not null references public.profiles(id) on delete cascade,
  role           text        not null default 'moderator'
                             check (role in ('host','moderator')),
  created_at     timestamptz not null default now(),
  unique (tournament_id, user_id)
);
alter table public.tournament_admins enable row level security;
drop policy if exists "Public view admins"   on public.tournament_admins;
drop policy if exists "Host manage admins"   on public.tournament_admins;
drop policy if exists "Platform admin all"   on public.tournament_admins;
create policy "Public view tournament admins"
  on public.tournament_admins for select using (true);
create policy "Platform admins manage"
  on public.tournament_admins for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 3. Extend tournament_participants ───────────────────────────────────────
alter table public.tournament_participants
  add column if not exists seed              int    null,
  add column if not exists checked_in_at    timestamptz null,
  add column if not exists eliminated_round int    null,
  add column if not exists final_placement  int    null,
  add column if not exists in_game_username text   null;

-- ── 4. Tournament rounds ────────────────────────────────────────────────────
create table if not exists public.tournament_rounds (
  id             uuid        primary key default gen_random_uuid(),
  tournament_id  uuid        not null references public.tournaments(id) on delete cascade,
  round_number   int         not null,
  round_name     text        not null,   -- 'Round of 32', 'Quarter-Final', 'Semi-Final', 'Final'
  total_matches  int         not null default 0,
  completed_matches int      not null default 0,
  status         text        not null default 'pending'
                             check (status in ('pending','active','completed')),
  started_at     timestamptz null,
  completed_at   timestamptz null,
  created_at     timestamptz not null default now(),
  unique (tournament_id, round_number)
);
alter table public.tournament_rounds enable row level security;
drop policy if exists "Public view rounds" on public.tournament_rounds;
create policy "Public view rounds" on public.tournament_rounds for select using (true);
create policy "Admins manage rounds" on public.tournament_rounds for all using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
);

-- ── 5. Extend matches table ──────────────────────────────────────────────────
alter table public.matches
  add column if not exists round_id         uuid        null references public.tournament_rounds(id),
  add column if not exists player1_id       uuid        null references public.profiles(id),
  add column if not exists player2_id       uuid        null references public.profiles(id),
  add column if not exists player1_score    int         null,
  add column if not exists player2_score    int         null,
  add column if not exists winner_id        uuid        null references public.profiles(id),
  add column if not exists loser_id         uuid        null references public.profiles(id),
  add column if not exists next_match_id    uuid        null references public.matches(id),
  add column if not exists next_match_slot  int         null  check (next_match_slot in (1, 2)),
  add column if not exists is_bye           boolean     not null default false,
  add column if not exists scheduled_at    timestamptz  null,
  add column if not exists completed_at    timestamptz  null,
  add column if not exists match_number     int         null;

-- ── 6. Match reports (screenshot proof) ─────────────────────────────────────
create table if not exists public.match_reports (
  id             uuid        primary key default gen_random_uuid(),
  match_id       uuid        not null references public.matches(id) on delete cascade,
  reporter_id    uuid        not null references public.profiles(id) on delete cascade,
  player1_score  int         not null,
  player2_score  int         not null,
  proof_url      text        not null,
  proof_storage_key text     not null,
  notes          text        null,
  status         text        not null default 'pending'
                             check (status in ('pending','confirmed','disputed','rejected')),
  created_at     timestamptz not null default now(),
  unique (match_id, reporter_id)   -- one report per player per match
);
alter table public.match_reports enable row level security;
drop policy if exists "View match reports"   on public.match_reports;
drop policy if exists "Submit report"        on public.match_reports;
drop policy if exists "Admin reports"        on public.match_reports;
create policy "Participants and admins view reports"
  on public.match_reports for select using (
    reporter_id = auth.uid() or
    exists (select 1 from public.matches m where m.id = match_id and (m.player1_id = auth.uid() or m.player2_id = auth.uid())) or
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );
create policy "Players submit reports"
  on public.match_reports for insert with check (auth.uid() = reporter_id);
create policy "Admin manage reports"
  on public.match_reports for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 7. Match confirmations ───────────────────────────────────────────────────
create table if not exists public.match_confirmations (
  id             uuid        primary key default gen_random_uuid(),
  match_id       uuid        not null references public.matches(id) on delete cascade,
  report_id      uuid        not null references public.match_reports(id) on delete cascade,
  confirmer_id   uuid        not null references public.profiles(id) on delete cascade,
  decision       text        not null check (decision in ('confirm','dispute')),
  reason         text        null,  -- required if dispute
  created_at     timestamptz not null default now(),
  unique (match_id, confirmer_id)
);
alter table public.match_confirmations enable row level security;
drop policy if exists "View confirmations" on public.match_confirmations;
drop policy if exists "Player confirm"     on public.match_confirmations;
create policy "Match players and admins view confirmations"
  on public.match_confirmations for select using (
    confirmer_id = auth.uid() or
    exists (select 1 from public.matches m where m.id = match_id and (m.player1_id = auth.uid() or m.player2_id = auth.uid())) or
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );
create policy "Players confirm matches"
  on public.match_confirmations for insert with check (auth.uid() = confirmer_id);

-- ── 8. Tournament wallet transactions ───────────────────────────────────────
create table if not exists public.tournament_wallet_transactions (
  id             uuid        primary key default gen_random_uuid(),
  tournament_id  uuid        not null references public.tournaments(id) on delete cascade,
  user_id        uuid        not null references public.profiles(id) on delete cascade,
  type           text        not null check (type in ('entry_fee','prize_payout','refund','gamercred_reward')),
  amount         int         not null,
  currency       text        not null default 'PulsePoints',
  status         text        not null default 'pending'
                             check (status in ('pending','completed','failed','reversed')),
  ref_type       text        null,
  ref_id         uuid        null,
  notes          text        null,
  created_at     timestamptz not null default now()
);
alter table public.tournament_wallet_transactions enable row level security;
drop policy if exists "Own txns" on public.tournament_wallet_transactions;
drop policy if exists "Admin all txns" on public.tournament_wallet_transactions;
create policy "Users see own transactions"
  on public.tournament_wallet_transactions for select using (auth.uid() = user_id);
create policy "System insert transactions"
  on public.tournament_wallet_transactions for insert with check (auth.uid() = user_id or
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );
create policy "Admins view all transactions"
  on public.tournament_wallet_transactions for select using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 9. Leaderboard entries ───────────────────────────────────────────────────
create table if not exists public.leaderboard_entries (
  id                 uuid        primary key default gen_random_uuid(),
  tournament_id      uuid        not null references public.tournaments(id) on delete cascade,
  user_id            uuid        not null references public.profiles(id) on delete cascade,
  placement          int         not null,
  wins               int         not null default 0,
  losses             int         not null default 0,
  points_earned      int         not null default 0,
  gamercred_earned   int         not null default 0,
  created_at         timestamptz not null default now(),
  unique (tournament_id, user_id)
);
alter table public.leaderboard_entries enable row level security;
drop policy if exists "Public leaderboard" on public.leaderboard_entries;
create policy "Public tournament leaderboard"
  on public.leaderboard_entries for select using (true);
create policy "System writes leaderboard"
  on public.leaderboard_entries for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 10. Tournament posts (live feed) ────────────────────────────────────────
create table if not exists public.tournament_posts (
  id             uuid        primary key default gen_random_uuid(),
  tournament_id  uuid        not null references public.tournaments(id) on delete cascade,
  author_id      uuid        null references public.profiles(id) on delete set null,
  type           text        not null default 'update'
                             check (type in ('update','result','bracket','system','hype')),
  content        text        not null,
  match_id       uuid        null references public.matches(id),
  metadata       jsonb       null,
  created_at     timestamptz not null default now()
);
create index if not exists idx_tournament_posts_tournament
  on public.tournament_posts(tournament_id, created_at desc);
alter table public.tournament_posts enable row level security;
drop policy if exists "Public tournament feed" on public.tournament_posts;
drop policy if exists "Auth post to tournament" on public.tournament_posts;
create policy "Public tournament feed"
  on public.tournament_posts for select using (true);
create policy "Authenticated create posts"
  on public.tournament_posts for insert with check (
    auth.uid() = author_id or author_id is null
  );
create policy "Admins manage posts"
  on public.tournament_posts for all using (
    exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
  );

-- ── 11. Extend disputes table ────────────────────────────────────────────────
alter table public.disputes
  add column if not exists dispute_type  text null
    check (dispute_type in ('score_conflict','no_show','wrong_rules','disconnect','cheating','other')),
  add column if not exists report_id     uuid null references public.match_reports(id);

-- ── 12. Indexes ──────────────────────────────────────────────────────────────
create index if not exists idx_matches_tournament    on public.matches(tournament_id);
create index if not exists idx_matches_round         on public.matches(round_id);
create index if not exists idx_matches_player1       on public.matches(player1_id);
create index if not exists idx_matches_player2       on public.matches(player2_id);
create index if not exists idx_matches_next          on public.matches(next_match_id);
create index if not exists idx_match_reports_match   on public.match_reports(match_id);
create index if not exists idx_confirmations_match   on public.match_confirmations(match_id);
create index if not exists idx_tp_tournament         on public.tournament_participants(tournament_id);
create index if not exists idx_tp_user               on public.tournament_participants(user_id);
create index if not exists idx_wallet_user           on public.tournament_wallet_transactions(user_id);
create index if not exists idx_wallet_tournament     on public.tournament_wallet_transactions(tournament_id);

-- ══════════════════════════════════════════════════════════════════════════════
-- SQL FUNCTIONS (run in Supabase as security definer)
-- ══════════════════════════════════════════════════════════════════════════════

-- ── F1. Generate single-elimination bracket ──────────────────────────────────
create or replace function public.generate_bracket(p_tournament_id uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_participants  uuid[];
  v_count         int;
  v_rounds        int;
  v_bracket_size  int;
  v_round_id      uuid;
  v_match_id      uuid;
  v_round_num     int := 1;
  v_matches_this_round int;
  v_p1            uuid;
  v_p2            uuid;
  v_slot          int;
  v_prev_matches  uuid[];
  v_curr_matches  uuid[];
  v_round_name    text;
  v_match_num     int := 1;
  v_match_ids_by_round  uuid[][];
  v_prev_round_matches  uuid[];
  v_curr_round_matches  uuid[];
BEGIN
  -- Validate caller is admin or tournament creator
  if not exists (
    select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR')
  ) and not exists (
    select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid()
  ) then
    raise exception 'Not authorized to generate bracket';
  end if;

  -- Check not already generated
  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Bracket already generated for this tournament';
  end if;

  -- Get checked-in participants ordered by seed
  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status = 'checked_in';

  v_count := coalesce(array_length(v_participants, 1), 0);
  if v_count < 2 then
    raise exception 'Need at least 2 checked-in players to generate bracket (got %)', v_count;
  end if;

  -- Calculate bracket size (next power of 2)
  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_rounds := (log(v_bracket_size) / log(2))::int;

  -- Delete any existing rounds/matches for this tournament
  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  -- Shuffle participants into seeded positions
  -- Seed 1 vs seed (bracket_size), seed 2 vs seed (bracket_size-1), etc.
  -- BYE slots for non-power-of-2

  -- Create round 1 matches
  v_round_name := case v_rounds
    when 1 then 'Final'
    when 2 then 'Semi-Final'
    when 3 then 'Quarter-Final'
    else 'Round of ' || v_bracket_size::text
  end;

  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_curr_round_matches := '{}';
  v_matches_this_round := v_bracket_size / 2;

  for v_slot in 1..v_matches_this_round loop
    -- Player indices: slot 1 gets [1] vs [bracket_size], slot 2 gets [2] vs [bracket_size-1]
    v_p1 := v_participants[v_slot];
    v_p2 := v_participants[v_bracket_size + 1 - v_slot];

    if v_p1 is null then
      -- Both null: skip creating match (shouldn't happen with bracket_size calc)
      continue;
    end if;

    insert into public.matches(
      tournament_id, round_id, round, player1_id, player2_id,
      status, is_bye, match_number
    ) values (
      p_tournament_id, v_round_id, 1,
      v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end,
      v_p2 is null,
      v_match_num
    ) returning id into v_match_id;

    -- If BYE, auto-advance player1
    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now()
      where id = v_match_id;
    end if;

    v_curr_round_matches := v_curr_round_matches || v_match_id;
    v_match_num := v_match_num + 1;
  end loop;

  -- Create subsequent rounds with next_match_id wiring
  for v_round_num in 2..v_rounds loop
    v_prev_round_matches := v_curr_round_matches;
    v_curr_round_matches := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;

    v_round_name := case (v_rounds - v_round_num + 1)
      when 1 then 'Final'
      when 2 then 'Semi-Final'
      when 3 then 'Quarter-Final'
      else 'Round of ' || (v_bracket_size / power(2, v_round_num - 1))::int::text
    end;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(
        tournament_id, round_id, round, status, match_number
      ) values (
        p_tournament_id, v_round_id, v_round_num, 'scheduled', v_match_num
      ) returning id into v_match_id;

      v_curr_round_matches := v_curr_round_matches || v_match_id;
      v_match_num := v_match_num + 1;

      -- Wire previous round matches to feed into this match
      update public.matches set
        next_match_id   = v_match_id,
        next_match_slot = 1
      where id = v_prev_round_matches[(v_slot * 2) - 1];

      update public.matches set
        next_match_id   = v_match_id,
        next_match_slot = 2
      where id = v_prev_round_matches[v_slot * 2];
    end loop;
  end loop;

  -- Update tournament state
  update public.tournaments set
    bracket_generated = true,
    total_rounds = v_rounds,
    current_round = 1,
    status = 'ongoing'
  where id = p_tournament_id;

  -- Post system message
  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Bracket has been generated! Round 1 matches are now live.', null);

  return jsonb_build_object('rounds', v_rounds, 'participants', v_count, 'bracket_size', v_bracket_size);
END;
$$;

-- ── F2. Submit match result and advance winner ────────────────────────────────
create or replace function public.advance_match_winner(
  p_match_id uuid,
  p_winner_id uuid
) returns void language plpgsql security definer as $$
declare
  v_match           public.matches%rowtype;
  v_next            public.matches%rowtype;
  v_tournament      public.tournaments%rowtype;
  v_round           public.tournament_rounds%rowtype;
  v_completed_count int;
  v_all_done        boolean;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then raise exception 'Match not found'; end if;
  if v_match.winner_id is not null and not v_match.is_bye then
    raise exception 'Match already has a winner';
  end if;

  -- Validate caller is admin or one of the players
  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR'))
     and auth.uid() != v_match.player1_id
     and auth.uid() != v_match.player2_id then
    raise exception 'Not authorized to advance this match';
  end if;

  -- Set winner and loser
  update public.matches set
    winner_id    = p_winner_id,
    loser_id     = case when p_winner_id = player1_id then player2_id else player1_id end,
    status       = 'settled',
    completed_at = now()
  where id = p_match_id;

  select * into v_match from public.matches where id = p_match_id;

  -- Advance winner to next match if applicable
  if v_match.next_match_id is not null then
    if v_match.next_match_slot = 1 then
      update public.matches set player1_id = p_winner_id where id = v_match.next_match_id;
    else
      update public.matches set player2_id = p_winner_id where id = v_match.next_match_id;
    end if;

    -- If both slots filled, activate the next match
    select * into v_next from public.matches where id = v_match.next_match_id;
    if v_next.player1_id is not null and v_next.player2_id is not null then
      update public.matches set status = 'scheduled' where id = v_match.next_match_id;
    end if;
  end if;

  -- Mark participant as eliminated
  if v_match.loser_id is not null then
    update public.tournament_participants set
      status = 'dropped',
      eliminated_round = v_match.round
    where tournament_id = v_match.tournament_id and user_id = v_match.loser_id;
  end if;

  -- Update round completion
  select * into v_round from public.tournament_rounds where id = v_match.round_id;
  select count(*) into v_completed_count
  from public.matches
  where round_id = v_match.round_id and status in ('settled','verified')
    and (is_bye = false or winner_id is not null);

  if v_completed_count >= v_round.total_matches then
    update public.tournament_rounds set
      status = 'completed', completed_at = now(),
      completed_matches = v_completed_count
    where id = v_match.round_id;

    -- Activate next round
    update public.tournament_rounds set status = 'active', started_at = now()
    where tournament_id = v_match.tournament_id
      and round_number = v_round.round_number + 1;

    -- Update tournament current_round
    update public.tournaments set current_round = v_round.round_number + 1
    where id = v_match.tournament_id and total_rounds > v_round.round_number;

    -- Post round result
    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'result',
      v_round.round_name || ' complete! Next round is now live.',
      p_match_id);
  end if;

  -- Check if final match (no next match)
  if v_match.next_match_id is null then
    select * into v_tournament from public.tournaments where id = v_match.tournament_id;

    -- Set winner / runner-up
    update public.tournaments set
      status      = 'completed',
      winner      = (select username from public.profiles where id = p_winner_id),
      runner_up   = (select username from public.profiles where id = v_match.loser_id)
    where id = v_match.tournament_id;

    -- Write leaderboard entries
    insert into public.leaderboard_entries(tournament_id, user_id, placement, points_earned, gamercred_earned)
    values
      (v_match.tournament_id, p_winner_id, 1, 500, 150),
      (v_match.tournament_id, v_match.loser_id, 2, 200, 75)
    on conflict (tournament_id, user_id) do update set
      placement       = excluded.placement,
      points_earned   = excluded.points_earned,
      gamercred_earned = excluded.gamercred_earned;

    -- Award PulsePoints winner
    insert into public.pulsepoints_ledger(user_id, delta, reason, ref_type, ref_id, balance_after)
    values (
      p_winner_id, v_tournament.prize_amount,
      'Tournament win: ' || v_tournament.name, 'tournament_win', v_match.tournament_id,
      coalesce((select sum(delta) from public.pulsepoints_ledger where user_id = p_winner_id), 0) + v_tournament.prize_amount
    );

    -- Award GamerCred winner
    insert into public.gamercred_scores(user_id, score, wins, tournaments_played)
    values (p_winner_id, 1150, 1, 1)
    on conflict (user_id) do update set
      score = gamercred_scores.score + 150,
      wins  = gamercred_scores.wins + 1,
      tournaments_played = gamercred_scores.tournaments_played + 1,
      updated_at = now();

    -- GamerCred runner-up
    if v_match.loser_id is not null then
      insert into public.gamercred_scores(user_id, score, tournaments_played)
      values (v_match.loser_id, 1075, 1)
      on conflict (user_id) do update set
        score = gamercred_scores.score + 75,
        tournaments_played = gamercred_scores.tournaments_played + 1,
        updated_at = now();
    end if;

    -- Notify winner
    insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
    values (
      p_winner_id, 'achievement',
      '🏆 Tournament Champion!',
      'You won ' || v_tournament.name || '! +' || v_tournament.prize_amount || ' PulsePoints awarded.',
      'tournament', v_match.tournament_id
    );

    -- Tournament completion post
    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system',
      '🏆 ' || v_tournament.name || ' is complete! Champion: ' ||
      (select username from public.profiles where id = p_winner_id),
      p_match_id);
  end if;
end;
$$;

-- ── F3. Confirm match result ──────────────────────────────────────────────────
create or replace function public.confirm_match_result(
  p_match_id       uuid,
  p_report_id      uuid,
  p_decision       text,  -- 'confirm' or 'dispute'
  p_reason         text default null
) returns jsonb language plpgsql security definer as $$
declare
  v_match    public.matches%rowtype;
  v_report   public.match_reports%rowtype;
  v_winner   uuid;
begin
  select * into v_match  from public.matches       where id = p_match_id;
  select * into v_report from public.match_reports where id = p_report_id;

  if not found then raise exception 'Report not found'; end if;

  -- Confirmer must be the opposing player
  if auth.uid() = v_report.reporter_id then
    raise exception 'Cannot confirm your own report';
  end if;
  if auth.uid() != v_match.player1_id and auth.uid() != v_match.player2_id then
    raise exception 'Only match participants can confirm results';
  end if;

  -- Insert confirmation
  insert into public.match_confirmations(match_id, report_id, confirmer_id, decision, reason)
  values (p_match_id, p_report_id, auth.uid(), p_decision, p_reason)
  on conflict (match_id, confirmer_id) do update set
    decision   = excluded.decision,
    reason     = excluded.reason,
    created_at = now();

  if p_decision = 'confirm' then
    -- Determine winner from scores
    if v_report.player1_score > v_report.player2_score then
      v_winner := v_match.player1_id;
    else
      v_winner := v_match.player2_id;
    end if;

    -- Update match scores and status
    update public.matches set
      player1_score = v_report.player1_score,
      player2_score = v_report.player2_score,
      status = 'verified'
    where id = p_match_id;

    -- Update report status
    update public.match_reports set status = 'confirmed' where id = p_report_id;

    -- Advance winner
    perform public.advance_match_winner(p_match_id, v_winner);

    -- Notify winner
    insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
    values (v_winner, 'match_start', '✅ Match confirmed', 'Your result was confirmed. You advance!', 'match', p_match_id);

    return jsonb_build_object('status', 'confirmed', 'winner_id', v_winner);

  else
    -- Dispute flow
    if p_reason is null then
      raise exception 'Reason is required to open a dispute';
    end if;

    update public.matches set status = 'disputed' where id = p_match_id;
    update public.match_reports set status = 'disputed' where id = p_report_id;

    -- Create dispute record
    insert into public.disputes(match_id, opened_by, reason, dispute_type, report_id, due_by)
    values (
      p_match_id, auth.uid(), p_reason, 'score_conflict', p_report_id,
      now() + interval '48 hours'
    )
    on conflict (match_id) do update set
      state    = 'open',
      reason   = excluded.reason,
      due_by   = excluded.due_by,
      opened_by = excluded.opened_by;

    -- Notify admins
    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system', 'A dispute has been opened for Match #' || v_match.match_number || '. Admin review required.', p_match_id);

    return jsonb_build_object('status', 'disputed');
  end if;
end;
$$;

-- ── F4. Deduct entry fee ──────────────────────────────────────────────────────
create or replace function public.deduct_entry_fee(
  p_tournament_id uuid,
  p_user_id       uuid
) returns boolean language plpgsql security definer as $$
declare
  v_fee     int;
  v_balance int;
begin
  select entry_fee into v_fee from public.tournaments where id = p_tournament_id;
  if v_fee = 0 then return true; end if;

  select coalesce(sum(delta), 0) into v_balance
  from public.pulsepoints_ledger where user_id = p_user_id;

  if v_balance < v_fee then
    raise exception 'Insufficient PulsePoints balance (have %, need %)', v_balance, v_fee;
  end if;

  insert into public.pulsepoints_ledger(user_id, delta, reason, ref_type, ref_id, balance_after)
  values (p_user_id, -v_fee, 'Entry fee: ' || (select name from public.tournaments where id = p_tournament_id),
    'tournament_entry', p_tournament_id, v_balance - v_fee);

  insert into public.tournament_wallet_transactions(tournament_id, user_id, type, amount, currency, status, ref_type, ref_id)
  values (p_tournament_id, p_user_id, 'entry_fee', v_fee, 'PulsePoints', 'completed', 'tournament', p_tournament_id);

  return true;
end;
$$;

-- ── F5. Check-in participant ──────────────────────────────────────────────────
create or replace function public.tournament_check_in(p_tournament_id uuid)
returns void language plpgsql security definer as $$
declare
  v_tourn public.tournaments%rowtype;
begin
  select * into v_tourn from public.tournaments where id = p_tournament_id;

  -- Validate check-in window
  if v_tourn.check_in_open is not null and now() < v_tourn.check_in_open then
    raise exception 'Check-in has not opened yet';
  end if;
  if v_tourn.check_in_close is not null and now() > v_tourn.check_in_close then
    raise exception 'Check-in has closed';
  end if;

  -- Must be joined
  if not exists (
    select 1 from public.tournament_participants
    where tournament_id = p_tournament_id and user_id = auth.uid() and status = 'joined'
  ) then
    raise exception 'Not registered for this tournament';
  end if;

  update public.tournament_participants set
    status = 'checked_in',
    checked_in_at = now()
  where tournament_id = p_tournament_id and user_id = auth.uid();

  insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
  values (auth.uid(), 'tournament_join', '✅ Checked in!',
    'You are checked in for ' || v_tourn.name || '. Get ready!', 'tournament', p_tournament_id);
end;
$$;

-- Grant execute to authenticated users
grant execute on function public.generate_bracket(uuid) to authenticated;
grant execute on function public.advance_match_winner(uuid, uuid) to authenticated;
grant execute on function public.confirm_match_result(uuid, uuid, text, text) to authenticated;
grant execute on function public.deduct_entry_fee(uuid, uuid) to authenticated;
grant execute on function public.tournament_check_in(uuid) to authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- Storage bucket for match proofs (run separately in Supabase Storage)
-- CREATE BUCKET: 'match-proofs' with public = false
-- RLS: authenticated users can upload to their own folder
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_missing_rpcs.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Missing RPCs + Games Table Extensions
-- Run AFTER all previous migrations
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Extend games table with missing columns ────────────────────────────────
ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS image_url        TEXT    NULL,
  ADD COLUMN IF NOT EXISTS status           TEXT    NOT NULL DEFAULT 'active'
                                            CHECK (status IN ('active','inactive','coming_soon')),
  ADD COLUMN IF NOT EXISTS popularity_score INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at       TIMESTAMPTZ NOT NULL DEFAULT now();

-- Sync logo_url → image_url if image_url is empty (non-destructive backfill)
UPDATE public.games SET image_url = logo_url WHERE image_url IS NULL AND logo_url IS NOT NULL;

-- ── 2. RLS for games (admins can manage, public can read) ─────────────────────
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public games visible"      ON public.games;
DROP POLICY IF EXISTS "Platform admins manage"    ON public.games;

CREATE POLICY "Public games visible"
  ON public.games FOR SELECT USING (true);

CREATE POLICY "Platform admins manage games"
  ON public.games FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('ADMIN','SUPER_ADMIN')
    )
  );

-- ── 3. auto_expire_tournaments() ─────────────────────────────────────────────
-- Cancels upcoming tournaments with 0 players that are >24h past start,
-- and completes ongoing tournaments past their end_date.
CREATE OR REPLACE FUNCTION public.auto_expire_tournaments()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  -- Cancel upcoming tournaments that are long past start and had no participants
  UPDATE public.tournaments
  SET status = 'cancelled'
  WHERE status = 'upcoming'
    AND date < now() - INTERVAL '24 hours'
    AND current_players = 0;

  -- Complete ongoing tournaments whose end_date has passed
  UPDATE public.tournaments
  SET status = 'completed'
  WHERE status = 'ongoing'
    AND end_date IS NOT NULL
    AND end_date < now();
END;
$$;

GRANT EXECUTE ON FUNCTION public.auto_expire_tournaments() TO authenticated;

-- ── 4. rejoin_tournament(tournament_id, in_game_username) ─────────────────────
-- Allows a previously withdrawn/dropped participant to rejoin an upcoming tournament.
CREATE OR REPLACE FUNCTION public.rejoin_tournament(
  p_tournament_id    uuid,
  p_in_game_username text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_tournament  record;
  v_participant record;
BEGIN
  -- Validate tournament exists
  SELECT * INTO v_tournament FROM public.tournaments WHERE id = p_tournament_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament not found';
  END IF;

  -- Only allow rejoin for upcoming tournaments
  IF v_tournament.status <> 'upcoming' THEN
    RAISE EXCEPTION 'Cannot rejoin: tournament is not in upcoming state';
  END IF;

  -- Check capacity
  IF v_tournament.current_players >= v_tournament.max_players THEN
    RAISE EXCEPTION 'Tournament is full';
  END IF;

  -- Find existing participant record (must have withdrawn or dropped)
  SELECT * INTO v_participant
  FROM public.tournament_participants
  WHERE tournament_id = p_tournament_id AND user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No prior registration found for this tournament';
  END IF;

  IF v_participant.status NOT IN ('withdrawn', 'dropped') THEN
    RAISE EXCEPTION 'Cannot rejoin: current status is %', v_participant.status;
  END IF;

  -- Reinstate participant
  UPDATE public.tournament_participants
  SET
    status           = 'joined',
    in_game_username = p_in_game_username,
    checked_in_at    = NULL
  WHERE tournament_id = p_tournament_id AND user_id = auth.uid();

  -- Increment player count
  UPDATE public.tournaments
  SET current_players = current_players + 1
  WHERE id = p_tournament_id;

  -- In-app notification
  INSERT INTO public.notifications(user_id, type, title, body, ref_type, ref_id)
  VALUES (
    auth.uid(), 'info',
    'Rejoined tournament',
    'You have successfully rejoined ' || v_tournament.name || '.',
    'tournament', p_tournament_id
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.rejoin_tournament(uuid, text) TO authenticated;


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_storage_and_rpcs.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Storage Buckets + Admin RPCs
-- Run AFTER all previous migrations in Supabase SQL Editor
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Storage buckets ────────────────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true,  5242880,   ARRAY['image/jpeg','image/png','image/webp','image/gif']),
  ('banners',  'banners',  true,  10485760,  ARRAY['image/jpeg','image/png','image/webp']),
  ('clips',    'clips',    false, 524288000, ARRAY['video/mp4','video/webm','video/quicktime'])
ON CONFLICT (id) DO NOTHING;

-- Public read for avatars and banners
DROP POLICY IF EXISTS "Public read avatars"  ON storage.objects;
DROP POLICY IF EXISTS "Auth upload avatars"  ON storage.objects;
DROP POLICY IF EXISTS "Own delete avatars"   ON storage.objects;
DROP POLICY IF EXISTS "Public read banners"  ON storage.objects;
DROP POLICY IF EXISTS "Auth upload banners"  ON storage.objects;
DROP POLICY IF EXISTS "Own delete banners"   ON storage.objects;
DROP POLICY IF EXISTS "Auth upload clips"    ON storage.objects;
DROP POLICY IF EXISTS "Own read clips"       ON storage.objects;
DROP POLICY IF EXISTS "Own delete clips"     ON storage.objects;
DROP POLICY IF EXISTS "Admin all storage"    ON storage.objects;

CREATE POLICY "Public read avatars"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

CREATE POLICY "Auth upload avatars"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'avatars' AND auth.uid() IS NOT NULL);

CREATE POLICY "Own delete avatars"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'avatars' AND owner = auth.uid());

CREATE POLICY "Public read banners"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'banners');

CREATE POLICY "Auth upload banners"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'banners' AND auth.uid() IS NOT NULL);

CREATE POLICY "Own delete banners"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'banners' AND owner = auth.uid());

CREATE POLICY "Auth upload clips"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'clips' AND auth.uid() IS NOT NULL);

CREATE POLICY "Own read clips"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'clips' AND (owner = auth.uid() OR EXISTS (
    SELECT 1 FROM public.clips WHERE object_key = storage.objects.name AND is_published = true
  )));

CREATE POLICY "Own delete clips"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'clips' AND owner = auth.uid());

CREATE POLICY "Admin all storage"
  ON storage.objects FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role IN ('ADMIN','SUPER_ADMIN','MODERATOR')
    )
  );

-- ── 2. get_community_stats() ──────────────────────────────────────────────────
-- Returns aggregate community content stats for the admin dashboard.
CREATE OR REPLACE FUNCTION public.get_community_stats()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_posts     bigint;
  v_clips     bigint;
  v_comments  bigint;
  v_reports   bigint;
  v_featured  bigint;
BEGIN
  SELECT COUNT(*) INTO v_posts    FROM public.posts;
  SELECT COUNT(*) INTO v_clips    FROM public.clips    WHERE is_published = true;
  SELECT COUNT(*) INTO v_comments FROM public.post_comments;
  SELECT COUNT(*) INTO v_reports  FROM public.content_reports WHERE status = 'pending';
  SELECT COUNT(*) INTO v_featured FROM public.posts WHERE tag = 'tournament';

  RETURN jsonb_build_object(
    'totalPosts',       v_posts,
    'totalClips',       v_clips,
    'totalComments',    v_comments,
    'pendingReview',    v_reports,
    'reportedContent',  v_reports,
    'featuredContent',  v_featured,
    'trendingToday',    0
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_community_stats() TO authenticated;

-- ── 3. get_admin_metrics() ────────────────────────────────────────────────────
-- Returns real-time platform metrics for the admin incident dashboard.
CREATE OR REPLACE FUNCTION public.get_admin_metrics()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_active_users      bigint;
  v_tournaments_live  bigint;
  v_moderation_queue  bigint;
  v_pending_disputes  bigint;
BEGIN
  -- Users active in the last 15 minutes (via updated_at as proxy)
  SELECT COUNT(*) INTO v_active_users
  FROM public.profiles
  WHERE updated_at > now() - INTERVAL '15 minutes';

  SELECT COUNT(*) INTO v_tournaments_live
  FROM public.tournaments
  WHERE status = 'ongoing';

  SELECT COUNT(*) INTO v_moderation_queue
  FROM public.content_reports
  WHERE status = 'pending';

  SELECT COUNT(*) INTO v_pending_disputes
  FROM public.match_disputes
  WHERE status = 'pending';

  RETURN jsonb_build_object(
    'active_users',       v_active_users,
    'reports_per_hour',   0,
    'tournaments_live',   v_tournaments_live,
    'system_health',      99,
    'moderation_queue',   v_moderation_queue,
    'pending_disputes',   v_pending_disputes
  );
EXCEPTION WHEN undefined_table THEN
  RETURN jsonb_build_object(
    'active_users',     0,
    'reports_per_hour', 0,
    'tournaments_live', v_tournaments_live,
    'system_health',    99,
    'moderation_queue', v_moderation_queue,
    'pending_disputes', 0
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_metrics() TO authenticated;


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_v3_tournament_fixes.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay v3 — Tournament Engine: Critical Fixes + Full Feature Set
-- Run in Supabase SQL Editor AFTER all previous migrations
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Fix tournament_participants status constraint (add 'withdrawn') ────────
alter table public.tournament_participants
  drop constraint if exists tournament_participants_status_check;

alter table public.tournament_participants
  add constraint tournament_participants_status_check
  check (status in ('joined', 'checked_in', 'dropped', 'withdrawn'));

-- ── 2. Add UPDATE policy so users can withdraw (update own row) ───────────────
drop policy if exists "Users can update own participation" on public.tournament_participants;
create policy "Users can update own participation"
  on public.tournament_participants for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── 3. Fix tournaments status constraint (add 'cancelled') ───────────────────
alter table public.tournaments
  drop constraint if exists tournaments_status_check;

alter table public.tournaments
  add constraint tournaments_status_check
  check (status in ('upcoming', 'ongoing', 'completed', 'cancelled'));

-- ── 4. Add missing columns to tournaments ────────────────────────────────────
alter table public.tournaments
  add column if not exists description text null,
  add column if not exists end_date    timestamptz null,
  add column if not exists banner_url  text null,
  add column if not exists thumbnail_url text null,
  add column if not exists streaming_url text null,
  add column if not exists sponsors    text[] null;

-- ── 5. Tournament edit policy (creator + staff) ──────────────────────────────
drop policy if exists "Organizers can edit tournaments" on public.tournaments;
create policy "Organizers can edit tournaments"
  on public.tournaments for update
  using (
    created_by = auth.uid()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
    or exists (
      select 1 from public.tournament_staff ts
      where ts.tournament_id = id
        and ts.user_id = auth.uid()
        and ts.role in ('host','manager')
    )
  );

drop policy if exists "Organizers can create tournaments" on public.tournaments;
create policy "Organizers can create tournaments"
  on public.tournaments for insert
  with check (
    auth.uid() is not null and (
      created_by = auth.uid()
      or exists (
        select 1 from public.profiles
        where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
      )
    )
  );

-- ── 6. tournament_fixtures table (frontend queries this) ─────────────────────
create table if not exists public.tournament_fixtures (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  round               int         not null default 1,
  match_number        int         not null default 1,
  home_participant_id uuid        null references public.profiles(id) on delete set null,
  away_participant_id uuid        null references public.profiles(id) on delete set null,
  home_score          int         null,
  away_score          int         null,
  winner_id           uuid        null references public.profiles(id) on delete set null,
  status              text        not null default 'scheduled'
                                    check (status in (
                                      'scheduled','in_progress','completed',
                                      'cancelled','walkover','postponed'
                                    )),
  scheduled_at        timestamptz null,
  played_at           timestamptz null,
  notes               text        null,
  created_at          timestamptz not null default now()
);

alter table public.tournament_fixtures enable row level security;

drop policy if exists "tournament_fixtures_public"  on public.tournament_fixtures;
drop policy if exists "tournament_fixtures_staff"   on public.tournament_fixtures;
drop policy if exists "tournament_fixtures_insert"  on public.tournament_fixtures;

create policy "tournament_fixtures_public" on public.tournament_fixtures
  for select using (true);

create policy "tournament_fixtures_staff" on public.tournament_fixtures
  for all using (
    exists (
      select 1 from public.tournaments t
      where t.id = tournament_id and (
        t.created_by = auth.uid()
        or exists (
          select 1 from public.tournament_staff ts
          where ts.tournament_id = t.id and ts.user_id = auth.uid()
            and ts.role in ('host','manager','bracket_manager','reporter')
        )
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.role in ('ADMIN','MODERATOR','SUPER_ADMIN')
        )
      )
    )
  );

create index if not exists idx_tournament_fixtures_tournament
  on public.tournament_fixtures(tournament_id);
create index if not exists idx_tournament_fixtures_round
  on public.tournament_fixtures(tournament_id, round);

-- ── 7. tournament_standings table (frontend queries this) ─────────────────────
create table if not exists public.tournament_standings (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  participant_id      uuid        not null references public.profiles(id) on delete cascade,
  position            int         not null default 0,
  played              int         not null default 0,
  won                 int         not null default 0,
  drawn               int         not null default 0,
  lost                int         not null default 0,
  goals_for           int         not null default 0,
  goals_against       int         not null default 0,
  goal_difference     int         not null generated always as (goals_for - goals_against) stored,
  points              int         not null default 0,
  form                text[]      null,
  updated_at          timestamptz not null default now(),
  unique (tournament_id, participant_id)
);

alter table public.tournament_standings enable row level security;

drop policy if exists "tournament_standings_public" on public.tournament_standings;
drop policy if exists "tournament_standings_staff"  on public.tournament_standings;

create policy "tournament_standings_public"
  on public.tournament_standings for select using (true);

create policy "tournament_standings_staff"
  on public.tournament_standings for all using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
    or exists (
      select 1 from public.tournaments
      where id = tournament_id and created_by = auth.uid()
    )
    or exists (
      select 1 from public.tournament_staff ts
      where ts.tournament_id = tournament_id and ts.user_id = auth.uid()
        and ts.role in ('host','manager','bracket_manager','reporter')
    )
  );

create index if not exists idx_tournament_standings_tournament
  on public.tournament_standings(tournament_id);
create index if not exists idx_tournament_standings_points
  on public.tournament_standings(tournament_id, points desc);

-- ── 8. Battle-royale standings table ─────────────────────────────────────────
create table if not exists public.tournament_br_standings (
  id                  uuid        primary key default gen_random_uuid(),
  tournament_id       uuid        not null references public.tournaments(id) on delete cascade,
  participant_id      uuid        not null references public.profiles(id) on delete cascade,
  position            int         not null default 0,
  matches_played      int         not null default 0,
  total_kills         int         not null default 0,
  placement_points    int         not null default 0,
  chicken_dinners     int         not null default 0,
  total_placements    int         not null default 0,
  updated_at          timestamptz not null default now(),
  unique (tournament_id, participant_id)
);

alter table public.tournament_br_standings enable row level security;

drop policy if exists "tournament_br_standings_public" on public.tournament_br_standings;
drop policy if exists "tournament_br_standings_staff"  on public.tournament_br_standings;

create policy "tournament_br_standings_public"
  on public.tournament_br_standings for select using (true);

create policy "tournament_br_standings_staff"
  on public.tournament_br_standings for all using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
    or exists (
      select 1 from public.tournaments
      where id = tournament_id and created_by = auth.uid()
    )
  );

create index if not exists idx_tournament_br_standings_tournament
  on public.tournament_br_standings(tournament_id);

-- ── 9. Notifications table ────────────────────────────────────────────────────
create table if not exists public.notifications (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles(id) on delete cascade,
  type        text        not null default 'info',
  title       text        not null,
  body        text        not null,
  ref_type    text        null,
  ref_id      uuid        null,
  is_read     boolean     not null default false,
  created_at  timestamptz not null default now()
);

alter table public.notifications enable row level security;

drop policy if exists "notifications_own_select" on public.notifications;
drop policy if exists "notifications_own_update" on public.notifications;
drop policy if exists "notifications_insert"     on public.notifications;

create policy "notifications_own_select"
  on public.notifications for select using (auth.uid() = user_id);

create policy "notifications_own_update"
  on public.notifications for update using (auth.uid() = user_id);

create policy "notifications_insert"
  on public.notifications for insert with check (
    auth.uid() = user_id
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
  );

create index if not exists idx_notifications_user
  on public.notifications(user_id, created_at desc);
create index if not exists idx_notifications_unread
  on public.notifications(user_id, is_read)
  where is_read = false;

-- ── 10. audit_logs table (if missing the one referenced by code) ───────────────
create table if not exists public.audit_logs (
  id          bigserial   primary key,
  ts          timestamptz not null default now(),
  actor_id    uuid        null references auth.users(id) on delete set null,
  action      text        not null,
  entity_type text        not null,
  entity_id   uuid        null,
  data        jsonb       not null default '{}'::jsonb,
  ip_address  text        null,
  user_agent  text        null,
  severity    text        not null default 'info'
                          check (severity in ('debug','info','warning','critical')),
  created_at  timestamptz not null default now()
);

alter table public.audit_logs enable row level security;

drop policy if exists "audit_logs_write"       on public.audit_logs;
drop policy if exists "audit_logs_admin_read"  on public.audit_logs;

create policy "audit_logs_write"
  on public.audit_logs for insert with check (auth.uid() is not null);

create policy "audit_logs_admin_read"
  on public.audit_logs for select using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
  );

create index if not exists idx_audit_logs_actor   on public.audit_logs(actor_id);
create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

-- ══════════════════════════════════════════════════════════════════════════════
-- STORED FUNCTIONS
-- ══════════════════════════════════════════════════════════════════════════════

-- ── F1. Withdraw from tournament ──────────────────────────────────────────────
create or replace function public.withdraw_from_tournament(
  p_tournament_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_tournament  record;
  v_participant record;
  v_username    text;
begin
  -- Fetch tournament
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then
    raise exception 'Tournament not found';
  end if;

  -- Validate tournament state
  if v_tournament.status = 'ongoing' then
    raise exception 'Cannot withdraw: tournament has already started';
  end if;
  if v_tournament.status = 'completed' then
    raise exception 'Cannot withdraw: tournament is already completed';
  end if;
  if v_tournament.status = 'cancelled' then
    raise exception 'Tournament is cancelled';
  end if;

  -- Get participant record
  select * into v_participant
  from public.tournament_participants
  where tournament_id = p_tournament_id and user_id = auth.uid();

  if not found then
    raise exception 'Registration not found: you are not registered for this tournament';
  end if;

  if v_participant.status in ('withdrawn', 'dropped') then
    raise exception 'You have already withdrawn from this tournament';
  end if;

  -- Get username for notification
  select username into v_username from public.profiles where id = auth.uid();

  -- Mark as withdrawn
  update public.tournament_participants
  set status = 'withdrawn'
  where tournament_id = p_tournament_id and user_id = auth.uid();

  -- Decrement player count (floor at 0)
  update public.tournaments
  set current_players = greatest(0, current_players - 1)
  where id = p_tournament_id;

  -- Refund entry fee if paid
  if v_tournament.entry_fee > 0 then
    insert into public.pulsepoints_ledger(
      user_id, delta, reason, ref_type, ref_id, balance_after
    ) values (
      auth.uid(),
      v_tournament.entry_fee,
      'Refund: withdrew from ' || v_tournament.name,
      'tournament_refund',
      p_tournament_id,
      coalesce(
        (select sum(delta) from public.pulsepoints_ledger where user_id = auth.uid()),
        0
      ) + v_tournament.entry_fee
    );

    insert into public.tournament_wallet_transactions(
      tournament_id, user_id, type, amount, currency, status
    ) values (
      p_tournament_id, auth.uid(), 'refund',
      v_tournament.entry_fee, 'PulsePoints', 'completed'
    );
  end if;

  -- Post activity to tournament feed
  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (
    p_tournament_id, 'system',
    v_username || ' has withdrawn from the tournament.',
    null
  );

  -- Self-notification
  insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
  values (
    auth.uid(), 'info',
    'Withdrawal confirmed',
    'You have successfully withdrawn from ' || v_tournament.name
      || case when v_tournament.entry_fee > 0
              then '. Entry fee of ' || v_tournament.entry_fee || ' PP has been refunded.'
              else '.'
         end,
    'tournament', p_tournament_id
  );

  return jsonb_build_object(
    'success',  true,
    'refunded', v_tournament.entry_fee > 0,
    'amount',   v_tournament.entry_fee
  );
end;
$$;

grant execute on function public.withdraw_from_tournament(uuid) to authenticated;

-- ── F2. Generate round-robin fixtures ─────────────────────────────────────────
create or replace function public.generate_round_robin_fixtures(
  p_tournament_id     uuid,
  p_start_date        timestamptz default now(),
  p_interval_hours    int         default 24
) returns jsonb language plpgsql security definer as $$
declare
  v_participants  uuid[];
  v_n             int;
  v_total_rounds  int;
  v_round         int;
  v_match_num     int := 1;
  v_i             int;
  v_p1            uuid;
  v_p2            uuid;
  v_fixed         uuid;
  v_rotated       uuid[];
  v_temp          uuid;
  v_scheduled_at  timestamptz;
  v_fixtures_created int := 0;
begin
  -- Permission check
  if not (
    exists (
      select 1 from public.tournaments
      where id = p_tournament_id and created_by = auth.uid()
    ) or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    ) or exists (
      select 1 from public.tournament_staff ts
      where ts.tournament_id = p_tournament_id
        and ts.user_id = auth.uid()
        and ts.role in ('host','manager','bracket_manager')
    )
  ) then
    raise exception 'Not authorized to generate fixtures';
  end if;

  -- Gather participants
  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id
    and status in ('joined', 'checked_in');

  v_n := coalesce(array_length(v_participants, 1), 0);
  if v_n < 2 then
    raise exception 'Need at least 2 participants (got %)', v_n;
  end if;

  -- Delete existing fixtures for this tournament
  delete from public.tournament_fixtures where tournament_id = p_tournament_id;
  -- Reset standings
  delete from public.tournament_standings where tournament_id = p_tournament_id;

  -- Pad to even count with null BYE
  if v_n % 2 = 1 then
    v_participants := v_participants || array[null::uuid];
    v_n := v_n + 1;
  end if;

  v_total_rounds := v_n - 1;
  v_fixed        := v_participants[1];
  v_rotated      := v_participants[2:v_n];

  for v_round in 1..v_total_rounds loop
    v_scheduled_at :=
      p_start_date + ((v_round - 1) * p_interval_hours) * interval '1 hour';

    -- First slot: fixed vs last rotated
    v_p1 := v_fixed;
    v_p2 := v_rotated[array_length(v_rotated, 1)];

    if v_p1 is not null and v_p2 is not null then
      insert into public.tournament_fixtures(
        tournament_id, round, match_number,
        home_participant_id, away_participant_id,
        status, scheduled_at
      ) values (
        p_tournament_id, v_round, v_match_num,
        v_p1, v_p2, 'scheduled', v_scheduled_at
      );
      v_match_num        := v_match_num + 1;
      v_fixtures_created := v_fixtures_created + 1;
    end if;

    -- Remaining pairs
    for v_i in 1..(v_n/2 - 1) loop
      v_p1 := v_rotated[v_i];
      v_p2 := v_rotated[v_n - 1 - v_i];  -- mirror index in rotated array
      if v_p1 is not null and v_p2 is not null then
        insert into public.tournament_fixtures(
          tournament_id, round, match_number,
          home_participant_id, away_participant_id,
          status, scheduled_at
        ) values (
          p_tournament_id, v_round, v_match_num,
          v_p1, v_p2, 'scheduled', v_scheduled_at
        );
        v_match_num        := v_match_num + 1;
        v_fixtures_created := v_fixtures_created + 1;
      end if;
    end loop;

    -- Rotate (drop first, append last to front)
    v_temp    := v_rotated[1];
    for v_i in 1..(array_length(v_rotated, 1) - 1) loop
      v_rotated[v_i] := v_rotated[v_i + 1];
    end loop;
    v_rotated[array_length(v_rotated, 1)] := v_temp;
  end loop;

  -- Seed standings for all non-BYE participants
  for v_i in 1..array_length(v_participants, 1) loop
    if v_participants[v_i] is not null then
      insert into public.tournament_standings(
        tournament_id, participant_id, played, won, drawn, lost,
        goals_for, goals_against, points
      ) values (
        p_tournament_id, v_participants[v_i],
        0, 0, 0, 0, 0, 0, 0
      ) on conflict (tournament_id, participant_id) do nothing;
    end if;
  end loop;

  -- Post to feed
  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (
    p_tournament_id, 'bracket',
    'Round-robin fixtures generated — ' || v_fixtures_created ||
    ' matches across ' || v_total_rounds || ' rounds.',
    null
  );

  return jsonb_build_object(
    'fixtures_created', v_fixtures_created,
    'rounds',           v_total_rounds,
    'participants',     v_n
  );
end;
$$;

grant execute on function public.generate_round_robin_fixtures(uuid, timestamptz, int)
  to authenticated;

-- ── F3. Generate single-elimination from participants (simpler wrapper) ────────
-- (The existing generate_bracket function covers this; this just adds a check-in bypass)
create or replace function public.generate_fixtures_auto(
  p_tournament_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_tourn record;
  v_result jsonb;
begin
  select * into v_tourn from public.tournaments where id = p_tournament_id;
  if not found then raise exception 'Tournament not found'; end if;

  -- Permission check
  if not (
    v_tourn.created_by = auth.uid()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
  ) then
    raise exception 'Not authorized';
  end if;

  -- Dispatch by tournament type
  if v_tourn.tournament_type in ('round_robin', 'league', 'group_stage') then
    select public.generate_round_robin_fixtures(p_tournament_id) into v_result;
  else
    select public.generate_bracket(p_tournament_id) into v_result;
  end if;

  return v_result;
end;
$$;

grant execute on function public.generate_fixtures_auto(uuid) to authenticated;

-- ── F4. Record fixture result + update standings ───────────────────────────────
create or replace function public.record_fixture_result(
  p_fixture_id  uuid,
  p_home_score  int,
  p_away_score  int
) returns jsonb language plpgsql security definer as $$
declare
  v_fix         record;
  v_home_won    boolean;
  v_away_won    boolean;
  v_drawn       boolean;
  v_home_pts    int;
  v_away_pts    int;
  v_home_form   char;
  v_away_form   char;
begin
  select * into v_fix from public.tournament_fixtures where id = p_fixture_id;
  if not found then raise exception 'Fixture not found'; end if;

  -- Permission check
  if not (
    exists (
      select 1 from public.tournaments t
      where t.id = v_fix.tournament_id and (
        t.created_by = auth.uid()
        or exists (
          select 1 from public.tournament_staff ts
          where ts.tournament_id = t.id and ts.user_id = auth.uid()
            and ts.role in ('host','manager','bracket_manager','reporter','referee')
        )
        or exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.role in ('ADMIN','MODERATOR','SUPER_ADMIN')
        )
      )
    )
  ) then
    raise exception 'Not authorized to record fixture results';
  end if;

  v_home_won := p_home_score > p_away_score;
  v_away_won := p_away_score > p_home_score;
  v_drawn    := p_home_score = p_away_score;
  v_home_pts := case when v_home_won then 3 when v_drawn then 1 else 0 end;
  v_away_pts := case when v_away_won then 3 when v_drawn then 1 else 0 end;
  v_home_form := case when v_home_won then 'W' when v_drawn then 'D' else 'L' end;
  v_away_form := case when v_away_won then 'W' when v_drawn then 'D' else 'L' end;

  -- Update fixture record
  update public.tournament_fixtures set
    home_score  = p_home_score,
    away_score  = p_away_score,
    status      = 'completed',
    played_at   = now(),
    winner_id   = case
      when v_home_won then home_participant_id
      when v_away_won then away_participant_id
      else null
    end
  where id = p_fixture_id;

  -- Update home standings
  if v_fix.home_participant_id is not null then
    insert into public.tournament_standings(
      tournament_id, participant_id,
      played, won, drawn, lost,
      goals_for, goals_against, points, form
    ) values (
      v_fix.tournament_id, v_fix.home_participant_id,
      1,
      case when v_home_won then 1 else 0 end,
      case when v_drawn    then 1 else 0 end,
      case when v_away_won then 1 else 0 end,
      p_home_score, p_away_score,
      v_home_pts,
      array[v_home_form::text]
    )
    on conflict (tournament_id, participant_id) do update set
      played        = tournament_standings.played + 1,
      won           = tournament_standings.won   + case when v_home_won then 1 else 0 end,
      drawn         = tournament_standings.drawn + case when v_drawn    then 1 else 0 end,
      lost          = tournament_standings.lost  + case when v_away_won then 1 else 0 end,
      goals_for     = tournament_standings.goals_for     + p_home_score,
      goals_against = tournament_standings.goals_against + p_away_score,
      points        = tournament_standings.points + v_home_pts,
      form = (
        case
          when array_length(tournament_standings.form, 1) >= 5
            then tournament_standings.form[2:5]
          else tournament_standings.form
        end || array[v_home_form::text]
      ),
      updated_at = now();
  end if;

  -- Update away standings
  if v_fix.away_participant_id is not null then
    insert into public.tournament_standings(
      tournament_id, participant_id,
      played, won, drawn, lost,
      goals_for, goals_against, points, form
    ) values (
      v_fix.tournament_id, v_fix.away_participant_id,
      1,
      case when v_away_won then 1 else 0 end,
      case when v_drawn    then 1 else 0 end,
      case when v_home_won then 1 else 0 end,
      p_away_score, p_home_score,
      v_away_pts,
      array[v_away_form::text]
    )
    on conflict (tournament_id, participant_id) do update set
      played        = tournament_standings.played + 1,
      won           = tournament_standings.won   + case when v_away_won then 1 else 0 end,
      drawn         = tournament_standings.drawn + case when v_drawn    then 1 else 0 end,
      lost          = tournament_standings.lost  + case when v_home_won then 1 else 0 end,
      goals_for     = tournament_standings.goals_for     + p_away_score,
      goals_against = tournament_standings.goals_against + p_home_score,
      points        = tournament_standings.points + v_away_pts,
      form = (
        case
          when array_length(tournament_standings.form, 1) >= 5
            then tournament_standings.form[2:5]
          else tournament_standings.form
        end || array[v_away_form::text]
      ),
      updated_at = now();
  end if;

  return jsonb_build_object(
    'success', true,
    'result',  case when v_home_won then 'home' when v_away_won then 'away' else 'draw' end
  );
end;
$$;

grant execute on function public.record_fixture_result(uuid, int, int) to authenticated;

-- ── F5. Record battle-royale match result ─────────────────────────────────────
create or replace function public.record_br_result(
  p_tournament_id    uuid,
  p_participant_id   uuid,
  p_kills            int,
  p_placement        int,   -- e.g. 1 = winner, 2 = 2nd, etc.
  p_total_players    int default 100
) returns void language plpgsql security definer as $$
declare
  v_placement_pts int;
begin
  -- Permission check
  if not (
    exists (
      select 1 from public.tournaments
      where id = p_tournament_id and created_by = auth.uid()
    ) or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
  ) then
    raise exception 'Not authorized';
  end if;

  -- Standard placement points (PUBG-style)
  v_placement_pts := case
    when p_placement = 1  then 15
    when p_placement = 2  then 12
    when p_placement = 3  then 10
    when p_placement <= 5  then 8
    when p_placement <= 10 then 5
    when p_placement <= 15 then 3
    when p_placement <= 20 then 2
    else 1
  end;

  insert into public.tournament_br_standings(
    tournament_id, participant_id,
    matches_played, total_kills, placement_points,
    chicken_dinners, total_placements
  ) values (
    p_tournament_id, p_participant_id,
    1, p_kills, v_placement_pts,
    case when p_placement = 1 then 1 else 0 end,
    p_placement
  )
  on conflict (tournament_id, participant_id) do update set
    matches_played   = tournament_br_standings.matches_played + 1,
    total_kills      = tournament_br_standings.total_kills + p_kills,
    placement_points = tournament_br_standings.placement_points + v_placement_pts,
    chicken_dinners  = tournament_br_standings.chicken_dinners
                         + case when p_placement = 1 then 1 else 0 end,
    total_placements = tournament_br_standings.total_placements + p_placement,
    updated_at       = now();
end;
$$;

grant execute on function public.record_br_result(uuid, uuid, int, int, int) to authenticated;

-- ── F6. Auto-update tournament status on date change ─────────────────────────
create or replace function public.auto_update_tournament_status()
returns void language plpgsql security definer as $$
begin
  -- Upcoming → mark expired as completed if end_date passed and still ongoing
  update public.tournaments
  set status = 'completed'
  where status = 'ongoing'
    and end_date is not null
    and end_date < now();

  -- Tournaments with start date in past but still upcoming → auto-start
  -- (only if no bracket required, i.e. easy_mode or explicit auto-start)
  update public.tournaments
  set status = 'ongoing'
  where status = 'upcoming'
    and easy_mode = true
    and date < now()
    and (registration_closes is null or registration_closes < now());
end;
$$;

-- ── F7. Send tournament notification to all participants ──────────────────────
create or replace function public.notify_tournament_participants(
  p_tournament_id uuid,
  p_type          text,
  p_title         text,
  p_body          text
) returns int language plpgsql security definer as $$
declare
  v_count int := 0;
  v_row   record;
begin
  -- Permission check
  if not (
    exists (
      select 1 from public.tournaments
      where id = p_tournament_id and created_by = auth.uid()
    ) or exists (
      select 1 from public.profiles
      where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
    )
  ) then
    raise exception 'Not authorized';
  end if;

  for v_row in
    select user_id from public.tournament_participants
    where tournament_id = p_tournament_id
      and status in ('joined','checked_in')
  loop
    insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
    values (v_row.user_id, p_type, p_title, p_body, 'tournament', p_tournament_id);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

grant execute on function public.notify_tournament_participants(uuid, text, text, text)
  to authenticated;

-- ── F8. Get tournament role for a user ────────────────────────────────────────
-- (Safe re-create; already exists in phase1 but may be missing in some envs)
create or replace function public.get_my_tournament_role(
  p_tournament_id uuid
) returns text language plpgsql security definer as $$
declare
  v_profile_role text;
  v_staff_role   text;
begin
  select role into v_profile_role from public.profiles where id = auth.uid();
  if v_profile_role in ('ADMIN','MODERATOR','SUPER_ADMIN') then return 'admin'; end if;

  if exists (
    select 1 from public.tournaments
    where id = p_tournament_id and created_by = auth.uid()
  ) then return 'host'; end if;

  select role into v_staff_role from public.tournament_staff
  where tournament_id = p_tournament_id and user_id = auth.uid();

  return v_staff_role;  -- null if no role
end;
$$;

grant execute on function public.get_my_tournament_role(uuid) to authenticated;

-- ── Realtime for new tables ───────────────────────────────────────────────────
do $$ begin
  alter publication supabase_realtime add table public.tournament_fixtures;
exception when others then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.tournament_standings;
exception when others then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.tournament_br_standings;
exception when others then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null; end $$;

-- ══════════════════════════════════════════════════════════════════════════════
-- Done. Apply with: Supabase Dashboard → SQL Editor → paste → Run
-- ══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_v4_launch_readiness.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay V4 Launch Readiness Migration
-- Focus: Proper Bracket Seeding, Advanced RLS Policies, Dispute Automation
-- ══════════════════════════════════════════════════════════════════════════════

-- ── 1. Fix Bracket Generation Seeding Logic ─────────────────────────────────
-- The previous logic placed players in sequential slots, resulting in Seed 1
-- playing Seed 2 early in the tournament. This updates it to standard folding.
create or replace function public.generate_bracket(p_tournament_id uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_participants  uuid[];
  v_count         int;
  v_rounds        int;
  v_bracket_size  int;
  v_round_id      uuid;
  v_match_id      uuid;
  v_round_num     int := 1;
  v_matches_this_round int;
  v_p1            uuid;
  v_p2            uuid;
  v_slot          int;
  v_seed1         int;
  v_seed2         int;
  v_curr_size     int;
  v_val           int;
  v_seed_order    int[];
  v_new_order     int[];
  v_prev_matches  uuid[];
  v_curr_matches  uuid[];
  v_round_name    text;
  v_match_num     int := 1;
  v_prev_round_matches  uuid[];
  v_curr_round_matches  uuid[];
BEGIN
  -- Validate caller is admin or tournament creator
  if not exists (
    select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR', 'SUPER_ADMIN')
  ) and not exists (
    select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid()
  ) then
    raise exception 'Not authorized to generate bracket';
  end if;

  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Bracket already generated for this tournament';
  end if;

  -- Get checked-in participants ordered by seed (or join time)
  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status = 'checked_in';

  v_count := coalesce(array_length(v_participants, 1), 0);
  if v_count < 2 then
    raise exception 'Need at least 2 checked-in players to generate bracket (got %)', v_count;
  end if;

  -- Calculate bracket size (next power of 2)
  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_rounds := (log(v_bracket_size) / log(2))::int;

  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  -- Generate Standard Seeding Order
  v_seed_order := array[1, 2];
  v_curr_size := 2;
  while v_curr_size < v_bracket_size loop
    v_new_order := '{}';
    for i in 1..array_length(v_seed_order, 1) loop
      v_val := v_seed_order[i];
      v_new_order := array_append(v_new_order, v_val);
      v_new_order := array_append(v_new_order, (v_curr_size * 2 + 1) - v_val);
    end loop;
    v_seed_order := v_new_order;
    v_curr_size := v_curr_size * 2;
  end loop;

  -- Create round 1
  v_round_name := case v_rounds
    when 1 then 'Final'
    when 2 then 'Semi-Final'
    when 3 then 'Quarter-Final'
    else 'Round of ' || v_bracket_size::text
  end;

  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_curr_round_matches := '{}';
  v_matches_this_round := v_bracket_size / 2;

  for v_slot in 1..v_matches_this_round loop
    v_seed1 := v_seed_order[(v_slot * 2) - 1];
    v_seed2 := v_seed_order[v_slot * 2];
    v_p1 := v_participants[v_seed1];
    v_p2 := v_participants[v_seed2];

    -- If both are null, skip
    if v_p1 is null and v_p2 is null then
      continue;
    end if;

    -- Swap so p1 is always the non-null player if only one is null
    if v_p1 is null and v_p2 is not null then
      v_p1 := v_p2;
      v_p2 := null;
    end if;

    insert into public.matches(
      tournament_id, round_id, round, player1_id, player2_id,
      status, is_bye, match_number
    ) values (
      p_tournament_id, v_round_id, 1,
      v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end,
      v_p2 is null,
      v_match_num
    ) returning id into v_match_id;

    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now()
      where id = v_match_id;
    end if;

    v_curr_round_matches := array_append(v_curr_round_matches, v_match_id);
    v_match_num := v_match_num + 1;
  end loop;

  -- Create subsequent rounds
  for v_round_num in 2..v_rounds loop
    v_prev_round_matches := v_curr_round_matches;
    v_curr_round_matches := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;

    v_round_name := case (v_rounds - v_round_num + 1)
      when 1 then 'Final'
      when 2 then 'Semi-Final'
      when 3 then 'Quarter-Final'
      else 'Round of ' || (v_bracket_size / power(2, v_round_num - 1))::int::text
    end;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(
        tournament_id, round_id, round, status, match_number
      ) values (
        p_tournament_id, v_round_id, v_round_num, 'scheduled', v_match_num
      ) returning id into v_match_id;

      v_curr_round_matches := array_append(v_curr_round_matches, v_match_id);
      v_match_num := v_match_num + 1;

      -- Wire previous round matches
      update public.matches set next_match_id = v_match_id, next_match_slot = 1
      where id = v_prev_round_matches[(v_slot * 2) - 1];

      update public.matches set next_match_id = v_match_id, next_match_slot = 2
      where id = v_prev_round_matches[v_slot * 2];
    end loop;
  end loop;

  update public.tournaments set
    bracket_generated = true, total_rounds = v_rounds, current_round = 1, status = 'ongoing'
  where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Bracket has been generated! Round 1 matches are now live.', null);

  return jsonb_build_object('rounds', v_rounds, 'participants', v_count, 'bracket_size', v_bracket_size);
END;
$$;

-- ── 2. Admin Security Rules (RLS Policies) ──────────────────────────────────

-- Enable RLS on core tables
alter table public.tournaments enable row level security;
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.disputes enable row level security;

-- Tournaments Policies
-- Anyone can read public tournaments
drop policy if exists "Tournaments are viewable by everyone" on public.tournaments;
create policy "Tournaments are viewable by everyone" 
on public.tournaments for select using (true);

-- Only Admins/Hosts can create
drop policy if exists "Only admins and hosts can create tournaments" on public.tournaments;
create policy "Only admins and hosts can create tournaments" 
on public.tournaments for insert with check (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'HOST'))
);

-- Only Admins/Creator can update
drop policy if exists "Only admins and creator can update tournaments" on public.tournaments;
create policy "Only admins and creator can update tournaments" 
on public.tournaments for update using (
  exists (select 1 from public.profiles where id = auth.uid() and role in ('SUPER_ADMIN', 'ADMIN', 'MODERATOR'))
  or created_by = auth.uid()
);

-- Profiles Policies
-- Anyone can view profiles
drop policy if exists "Profiles are viewable by everyone" on public.profiles;
create policy "Profiles are viewable by everyone" 
on public.profiles for select using (true);

-- Users can update own profile, Admins can update any
drop policy if exists "Users can update own profile and admins can update any" on public.profiles;
create policy "Users can update own profile and admins can update any" 
on public.profiles for update using (
  id = auth.uid() or 
  exists (select 1 from public.profiles where id = auth.uid() and role in ('SUPER_ADMIN', 'ADMIN', 'MODERATOR'))
);

-- Disputes Policies
drop policy if exists "Users can view own disputes and admins view all" on public.disputes;
create policy "Users can view own disputes and admins view all" 
on public.disputes for select using (
  opened_by = auth.uid() or 
  exists (select 1 from public.profiles where id = auth.uid() and role in ('SUPER_ADMIN', 'ADMIN', 'MODERATOR'))
);

-- ── 3. Stale Dispute Auto-Resolution RPC ────────────────────────────────────
create or replace function public.resolve_stale_disputes()
returns void language plpgsql security definer as $$
begin
  -- Example logic: Find disputes older than 2 hours that are still 'open'
  -- and auto-resolve them in favor of the creator of the dispute if proof exists,
  -- otherwise close them. For now, we will mark them as 'needs_admin' for safety.
  update public.disputes
  set state = 'needs_admin'
  where state = 'open' and created_at < now() - interval '2 hours';
end;
$$;


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_v4_2_permissions.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay V4.2 Granular Permissions in Backend RPCs
-- Ensures that backend RPCs validate the specific permissions configured in the frontend
-- ══════════════════════════════════════════════════════════════════════════════

-- Ensure `has_global_permission` exists (from Phase 1 Core Schema)
create or replace function public.has_global_permission(
  p_user_id uuid,
  p_permission text,
  p_scope_type text default 'global',
  p_scope_id uuid default null
) returns boolean language plpgsql security definer as $$
begin
  return exists (
    select 1 from public.global_permissions
    where user_id = p_user_id
      and permission = p_permission
      and is_active = true
      and (scope_type = p_scope_type or scope_type = 'global')
      and (scope_id = p_scope_id or scope_id is null)
  ) or exists (
    select 1 from public.profiles where id = p_user_id and role in ('ADMIN', 'SUPER_ADMIN')
  );
end;
$$;

-- ── 1. Update generate_bracket to use granular permission ────────────────────
create or replace function public.generate_bracket(p_tournament_id uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_participants  uuid[];
  v_count         int;
  v_rounds        int;
  v_bracket_size  int;
  v_round_id      uuid;
  v_match_id      uuid;
  v_round_num     int := 1;
  v_matches_this_round int;
  v_p1            uuid;
  v_p2            uuid;
  v_slot          int;
  v_seed1         int;
  v_seed2         int;
  v_curr_size     int;
  v_val           int;
  v_seed_order    int[];
  v_new_order     int[];
  v_prev_matches  uuid[];
  v_curr_matches  uuid[];
  v_round_name    text;
  v_match_num     int := 1;
  v_prev_round_matches  uuid[];
  v_curr_round_matches  uuid[];
BEGIN
  -- VALIDATE GRANULAR PERMISSION (tournaments.manage) OR CREATOR
  if not public.has_global_permission(auth.uid(), 'tournaments.manage')
     and not exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid()) then
    raise exception 'Not authorized to generate bracket. Requires tournaments.manage permission.';
  end if;

  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Bracket already generated for this tournament';
  end if;

  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status = 'checked_in';

  v_count := coalesce(array_length(v_participants, 1), 0);
  if v_count < 2 then
    raise exception 'Need at least 2 checked-in players to generate bracket (got %)', v_count;
  end if;

  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_rounds := (log(v_bracket_size) / log(2))::int;

  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  v_seed_order := array[1, 2];
  v_curr_size := 2;
  while v_curr_size < v_bracket_size loop
    v_new_order := '{}';
    for i in 1..array_length(v_seed_order, 1) loop
      v_val := v_seed_order[i];
      v_new_order := array_append(v_new_order, v_val);
      v_new_order := array_append(v_new_order, (v_curr_size * 2 + 1) - v_val);
    end loop;
    v_seed_order := v_new_order;
    v_curr_size := v_curr_size * 2;
  end loop;

  v_round_name := case v_rounds
    when 1 then 'Final'
    when 2 then 'Semi-Final'
    when 3 then 'Quarter-Final'
    else 'Round of ' || v_bracket_size::text
  end;

  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_curr_round_matches := '{}';
  v_matches_this_round := v_bracket_size / 2;

  for v_slot in 1..v_matches_this_round loop
    v_seed1 := v_seed_order[(v_slot * 2) - 1];
    v_seed2 := v_seed_order[v_slot * 2];
    v_p1 := v_participants[v_seed1];
    v_p2 := v_participants[v_seed2];

    if v_p1 is null and v_p2 is null then
      continue;
    end if;

    if v_p1 is null and v_p2 is not null then
      v_p1 := v_p2;
      v_p2 := null;
    end if;

    insert into public.matches(
      tournament_id, round_id, round, player1_id, player2_id,
      status, is_bye, match_number
    ) values (
      p_tournament_id, v_round_id, 1,
      v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end,
      v_p2 is null,
      v_match_num
    ) returning id into v_match_id;

    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now()
      where id = v_match_id;
    end if;

    v_curr_round_matches := array_append(v_curr_round_matches, v_match_id);
    v_match_num := v_match_num + 1;
  end loop;

  for v_round_num in 2..v_rounds loop
    v_prev_round_matches := v_curr_round_matches;
    v_curr_round_matches := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;

    v_round_name := case (v_rounds - v_round_num + 1)
      when 1 then 'Final'
      when 2 then 'Semi-Final'
      when 3 then 'Quarter-Final'
      else 'Round of ' || (v_bracket_size / power(2, v_round_num - 1))::int::text
    end;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(
        tournament_id, round_id, round, status, match_number
      ) values (
        p_tournament_id, v_round_id, v_round_num, 'scheduled', v_match_num
      ) returning id into v_match_id;

      v_curr_round_matches := array_append(v_curr_round_matches, v_match_id);
      v_match_num := v_match_num + 1;

      update public.matches set next_match_id = v_match_id, next_match_slot = 1
      where id = v_prev_round_matches[(v_slot * 2) - 1];

      update public.matches set next_match_id = v_match_id, next_match_slot = 2
      where id = v_prev_round_matches[v_slot * 2];
    end loop;
  end loop;

  update public.tournaments set
    bracket_generated = true, total_rounds = v_rounds, current_round = 1, status = 'ongoing'
  where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Bracket has been generated! Round 1 matches are now live.', null);

  return jsonb_build_object('rounds', v_rounds, 'participants', v_count, 'bracket_size', v_bracket_size);
END;
$$;

-- ── 2. Update advance_match_winner ──────────────────────────────────────────
create or replace function public.advance_match_winner(
  p_match_id uuid,
  p_winner_id uuid
) returns void language plpgsql security definer as $$
declare
  v_match           public.matches%rowtype;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then raise exception 'Match not found'; end if;
  if v_match.winner_id is not null and not v_match.is_bye then
    raise exception 'Match already has a winner';
  end if;

  -- VALIDATE GRANULAR PERMISSION OR PLAYER
  if not public.has_global_permission(auth.uid(), 'matches.resolve')
     and auth.uid() != v_match.player1_id
     and auth.uid() != v_match.player2_id then
    raise exception 'Not authorized to advance this match. Requires matches.resolve permission.';
  end if;

  update public.matches set
    winner_id    = p_winner_id,
    loser_id     = case when p_winner_id = v_match.player1_id then v_match.player2_id else v_match.player1_id end,
    status       = 'settled',
    completed_at = now()
  where id = p_match_id;
end;
$$;


-- ─────────────────────────────────────────────────────────────────────────
-- SOURCE: supabase_v5_bracket_formats.sql
-- ─────────────────────────────────────────────────────────────────────────
-- ══════════════════════════════════════════════════════════════════════════════
-- PulsePlay v5 — Tournament Formats: True Group Stage, Group→Knockout pipeline,
-- Swiss stage, and Double Elimination.
--
-- ⚠️ WRITTEN BUT NOT EXECUTED AGAINST A LIVE DATABASE. Apply and test this in a
-- Supabase dev/staging branch (or `supabase db reset` locally) with several
-- participant counts (4, 6, 8, 16, and a non-power-of-2 like 6 or 10) BEFORE
-- relying on it in production — bracket-progression math is notoriously easy to
-- get subtly wrong, and double-elimination in particular has no automated test
-- coverage here. Run in the Supabase SQL Editor AFTER supabase_v4_launch_readiness.sql.
--
-- This migration is purely additive:
--   - New columns are added with safe defaults; existing rows are unaffected.
--   - generate_bracket() and advance_match_winner() (the working single-elimination
--     path) are NOT modified. Single-elimination tournaments behave exactly as
--     before. New formats use new, separate functions.
-- ══════════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════════
-- SCHEMA ADDITIONS
-- ═══════════════════════════════════════════════════════════════════════════════

-- Distinguish winners/losers/grand-finals matches for double elimination.
-- Existing rows default to 'winners', preserving current single-elim semantics
-- (advance_match_winner already treats every match as if it were 'winners').
alter table public.matches
  add column if not exists bracket_type text not null default 'winners'
    check (bracket_type in ('winners', 'losers', 'grand_finals'));

-- Grand-finals-only: has the losers-bracket champion already forced a bracket
-- reset (won game 1 of grand finals, requiring a decider game 2)?
alter table public.matches
  add column if not exists is_bracket_reset boolean not null default false;

-- Double-elimination only: where a WINNERS-bracket match's LOSER goes. Kept
-- separate from next_match_id/next_match_slot (which continues to mean "where
-- the WINNER goes" for both single- and double-elimination) because a winners-
-- bracket match needs to route two different players to two different
-- destinations simultaneously — a single next_match_id pointer can't do both.
alter table public.matches
  add column if not exists loser_next_match_id   uuid null references public.matches(id),
  add column if not exists loser_next_match_slot int  null check (loser_next_match_slot in (1, 2));

-- True sub-groups for group stage (e.g. "Group A", "Group B"). NULL = no group
-- (flat round robin, existing behavior of generate_round_robin_fixtures).
alter table public.tournament_fixtures
  add column if not exists group_name text null;
alter table public.tournament_standings
  add column if not exists group_name text null;

-- Swiss-stage record tracking, one row per participant per tournament.
create table if not exists public.swiss_standings (
  id              uuid        primary key default gen_random_uuid(),
  tournament_id   uuid        not null references public.tournaments(id) on delete cascade,
  participant_id  uuid        not null references public.profiles(id) on delete cascade,
  wins            int         not null default 0,
  losses          int         not null default 0,
  round_reached   int         not null default 0,
  status          text        not null default 'active'
                              check (status in ('active', 'advanced', 'eliminated')),
  updated_at      timestamptz not null default now(),
  unique (tournament_id, participant_id)
);
alter table public.swiss_standings enable row level security;
drop policy if exists "swiss_standings_public" on public.swiss_standings;
create policy "swiss_standings_public" on public.swiss_standings for select using (true);
drop policy if exists "swiss_standings_staff" on public.swiss_standings;
create policy "swiss_standings_staff" on public.swiss_standings for all using (
  exists (
    select 1 from public.tournaments t
    where t.id = tournament_id and (
      t.created_by = auth.uid()
      or exists (select 1 from public.tournament_staff ts where ts.tournament_id = t.id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    )
  )
);

-- Swiss pairings live in tournament_fixtures too (round = swiss round number,
-- group_name is unused/null for swiss). This keeps result-reporting and match
-- display code (which already queries tournament_fixtures) working unchanged.

create index if not exists idx_swiss_standings_tournament on public.swiss_standings(tournament_id);

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1. TRUE GROUP STAGE (multiple groups, round robin within each)
-- ═══════════════════════════════════════════════════════════════════════════════

create or replace function public.generate_group_stage_fixtures(
  p_tournament_id  uuid,
  p_num_groups     int default 2,
  p_start_date     timestamptz default now(),
  p_interval_hours int default 24
) returns jsonb language plpgsql security definer as $$
declare
  v_participants    uuid[];
  v_n               int;
  v_group_labels    text[];
  v_group_of        uuid[];      -- v_group_of[i] = group label for participant i (snake-seeded)
  v_groups          jsonb := '{}'::jsonb;
  v_g               int;
  v_i               int;
  v_dir             int;
  v_label           text;
  v_group_members   uuid[];
  v_total_fixtures  int := 0;
  -- per-group round robin working vars (mirrors generate_round_robin_fixtures)
  v_gn              int;
  v_total_rounds    int;
  v_round           int;
  v_match_num       int;
  v_p1              uuid;
  v_p2              uuid;
  v_fixed           uuid;
  v_rotated         uuid[];
  v_temp            uuid;
  v_scheduled_at    timestamptz;
begin
  if not (
    exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    or exists (select 1 from public.tournament_staff ts where ts.tournament_id = p_tournament_id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
  ) then
    raise exception 'Not authorized to generate group stage';
  end if;

  if p_num_groups < 2 then
    raise exception 'Need at least 2 groups (got %)', p_num_groups;
  end if;

  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status in ('joined', 'checked_in');

  v_n := coalesce(array_length(v_participants, 1), 0);
  if v_n < p_num_groups * 2 then
    raise exception 'Need at least % participants for % groups (got %)', p_num_groups * 2, p_num_groups, v_n;
  end if;

  delete from public.tournament_fixtures where tournament_id = p_tournament_id;
  delete from public.tournament_standings where tournament_id = p_tournament_id;

  -- Group labels: A, B, C, ...
  v_group_labels := array[]::text[];
  for v_g in 1..p_num_groups loop
    v_group_labels := v_group_labels || chr(64 + v_g); -- 65 = 'A'
  end loop;

  -- Snake seed: 1->A,2->B,...,G->last group, then reverse: G+1->last,...,2G->A, repeat.
  -- This balances seed strength across groups instead of stacking top seeds together.
  v_group_of := array[]::uuid[];
  v_dir := 1;
  v_g := 1;
  for v_i in 1..v_n loop
    v_label := v_group_labels[v_g];
    -- Stash assignment via a temp jsonb map: group_label -> array of participant uuids
    v_groups := jsonb_set(
      v_groups,
      array[v_label],
      coalesce(v_groups -> v_label, '[]'::jsonb) || to_jsonb(v_participants[v_i]::text)
    );
    if v_dir = 1 then
      if v_g = p_num_groups then v_dir := -1; else v_g := v_g + 1; end if;
    else
      if v_g = 1 then v_dir := 1; else v_g := v_g - 1; end if;
    end if;
  end loop;

  -- For each group: round-robin within the group (same circle method as
  -- generate_round_robin_fixtures), tagged with group_name.
  for v_g in 1..p_num_groups loop
    v_label := v_group_labels[v_g];
    select array_agg(elem::uuid) into v_group_members
    from jsonb_array_elements_text(v_groups -> v_label) as elem;

    v_gn := array_length(v_group_members, 1);
    if v_gn < 2 then continue; end if;

    if v_gn % 2 = 1 then
      v_group_members := v_group_members || array[null::uuid];
      v_gn := v_gn + 1;
    end if;

    v_total_rounds := v_gn - 1;
    v_fixed        := v_group_members[1];
    v_rotated      := v_group_members[2:v_gn];
    v_match_num    := 1;

    for v_round in 1..v_total_rounds loop
      v_scheduled_at := p_start_date + ((v_round - 1) * p_interval_hours) * interval '1 hour';

      v_p1 := v_fixed;
      v_p2 := v_rotated[array_length(v_rotated, 1)];
      if v_p1 is not null and v_p2 is not null then
        insert into public.tournament_fixtures(
          tournament_id, round, match_number, group_name,
          home_participant_id, away_participant_id, status, scheduled_at
        ) values (
          p_tournament_id, v_round, v_match_num, v_label,
          v_p1, v_p2, 'scheduled', v_scheduled_at
        );
        v_match_num := v_match_num + 1;
        v_total_fixtures := v_total_fixtures + 1;
      end if;

      for v_i in 1..(v_gn / 2 - 1) loop
        v_p1 := v_rotated[v_i];
        v_p2 := v_rotated[v_gn - 1 - v_i];
        if v_p1 is not null and v_p2 is not null then
          insert into public.tournament_fixtures(
            tournament_id, round, match_number, group_name,
            home_participant_id, away_participant_id, status, scheduled_at
          ) values (
            p_tournament_id, v_round, v_match_num, v_label,
            v_p1, v_p2, 'scheduled', v_scheduled_at
          );
          v_match_num := v_match_num + 1;
          v_total_fixtures := v_total_fixtures + 1;
        end if;
      end loop;

      v_temp := v_rotated[1];
      for v_i in 1..(array_length(v_rotated, 1) - 1) loop
        v_rotated[v_i] := v_rotated[v_i + 1];
      end loop;
      v_rotated[array_length(v_rotated, 1)] := v_temp;
    end loop;

    -- Seed standings for this group's real (non-BYE) participants
    for v_i in 1..array_length(v_group_members, 1) loop
      if v_group_members[v_i] is not null then
        insert into public.tournament_standings(
          tournament_id, participant_id, group_name, played, won, drawn, lost,
          goals_for, goals_against, points
        ) values (
          p_tournament_id, v_group_members[v_i], v_label, 0, 0, 0, 0, 0, 0, 0
        ) on conflict (tournament_id, participant_id) do update set group_name = excluded.group_name;
      end if;
    end loop;
  end loop;

  -- Deliberately does NOT touch tournament_type: it may be 'group_stage'
  -- (groups only, no follow-up) or 'group_knockout' (two-phase — the caller
  -- still needs to know a knockout phase should follow group play).
  update public.tournaments set
    fixtures_generated = true,
    fixtures_count = v_total_fixtures
  where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket',
    'Group stage generated — ' || p_num_groups || ' groups, ' || v_total_fixtures || ' matches.', null);

  return jsonb_build_object('groups', p_num_groups, 'fixtures_created', v_total_fixtures, 'participants', v_n);
end;
$$;

grant execute on function public.generate_group_stage_fixtures(uuid, int, timestamptz, int) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 2. GROUP STAGE → KNOCKOUT ("Copa style": group table feeds a knockout bracket)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Cross-seeds the top N finishers of each group into a knockout bracket, using
-- the same round/match construction as generate_bracket(). Reuses
-- tournament_rounds + matches (bracket_type = 'winners') so the existing
-- FootballBracket.tsx renderer and advance_match_winner() work unchanged —
-- from the knockout stage's perspective this is just a single-elimination
-- bracket whose seed order happens to come from group results instead of
-- raw registration order.
create or replace function public.generate_knockout_from_groups(
  p_tournament_id     uuid,
  p_advance_per_group int default 2
) returns jsonb language plpgsql security definer as $$
declare
  v_groups          text[];
  v_seeded          uuid[] := array[]::uuid[];
  v_group_ranked    uuid[][];  -- v_group_ranked[g] = ordered array of participant uuids for group g, best first
  v_g               int;
  v_slot            int;
  v_count           int;
  v_bracket_size    int;
  v_rounds          int;
  v_round_id        uuid;
  v_match_id        uuid;
  v_round_num       int;
  v_matches_this_round int;
  v_p1              uuid;
  v_p2              uuid;
  v_round_name      text;
  v_match_num       int := 1;
  v_prev_round_matches uuid[];
  v_curr_round_matches uuid[];
begin
  if not (
    exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    or exists (select 1 from public.tournament_staff ts where ts.tournament_id = p_tournament_id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
  ) then
    raise exception 'Not authorized to generate knockout stage';
  end if;

  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Knockout bracket already generated for this tournament';
  end if;

  select array_agg(distinct group_name order by group_name) into v_groups
  from public.tournament_standings
  where tournament_id = p_tournament_id and group_name is not null;

  if v_groups is null or array_length(v_groups, 1) < 2 then
    raise exception 'Need at least 2 completed groups with standings to generate a knockout stage';
  end if;

  -- Rank each group by points desc, goal_difference desc, goals_for desc — same
  -- tie-break order as calculateGroupStandings previously used client-side.
  v_group_ranked := array[]::uuid[][];
  for v_g in 1..array_length(v_groups, 1) loop
    v_group_ranked := v_group_ranked || array[
      (select array_agg(participant_id order by points desc, goal_difference desc, goals_for desc)
       from public.tournament_standings
       where tournament_id = p_tournament_id and group_name = v_groups[v_g])
    ];
  end loop;

  -- Cross-seed: all group winners first (in group order), then all runners-up
  -- (in REVERSE group order), etc. — so a group's 1st-place finisher meets
  -- another group's lower finisher in round 1, not their own group-mate.
  -- e.g. 2 groups, top 2 advance: [1A, 2B, 1B, 2A]
  for v_slot in 1..p_advance_per_group loop
    if v_slot % 2 = 1 then
      for v_g in 1..array_length(v_groups, 1) loop
        if v_group_ranked[v_g][v_slot] is not null then
          v_seeded := v_seeded || v_group_ranked[v_g][v_slot];
        end if;
      end loop;
    else
      for v_g in reverse array_length(v_groups, 1)..1 loop
        if v_group_ranked[v_g][v_slot] is not null then
          v_seeded := v_seeded || v_group_ranked[v_g][v_slot];
        end if;
      end loop;
    end if;
  end loop;

  v_count := array_length(v_seeded, 1);
  if v_count < 2 then
    raise exception 'Not enough qualifiers to build a knockout stage (got %)', v_count;
  end if;

  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_rounds := (log(v_bracket_size) / log(2))::int;

  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  v_round_name := case v_rounds when 1 then 'Final' when 2 then 'Semi-Final' when 3 then 'Quarter-Final' else 'Round of ' || v_bracket_size::text end;
  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_curr_round_matches := '{}';
  v_matches_this_round := v_bracket_size / 2;

  for v_slot in 1..v_matches_this_round loop
    v_p1 := v_seeded[v_slot];
    v_p2 := v_seeded[v_bracket_size + 1 - v_slot];

    if v_p1 is null then continue; end if;

    insert into public.matches(tournament_id, round_id, round, bracket_type, player1_id, player2_id, status, is_bye, match_number)
    values (p_tournament_id, v_round_id, 1, 'winners', v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end, v_p2 is null, v_match_num)
    returning id into v_match_id;

    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now() where id = v_match_id;
    end if;

    v_curr_round_matches := v_curr_round_matches || v_match_id;
    v_match_num := v_match_num + 1;
  end loop;

  for v_round_num in 2..v_rounds loop
    v_prev_round_matches := v_curr_round_matches;
    v_curr_round_matches := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;

    v_round_name := case (v_rounds - v_round_num + 1)
      when 1 then 'Final' when 2 then 'Semi-Final' when 3 then 'Quarter-Final'
      else 'Round of ' || (v_bracket_size / power(2, v_round_num - 1))::int::text
    end;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(tournament_id, round_id, round, bracket_type, status, match_number)
      values (p_tournament_id, v_round_id, v_round_num, 'winners', 'scheduled', v_match_num)
      returning id into v_match_id;

      v_curr_round_matches := v_curr_round_matches || v_match_id;
      v_match_num := v_match_num + 1;

      update public.matches set next_match_id = v_match_id, next_match_slot = 1 where id = v_prev_round_matches[(v_slot * 2) - 1];
      update public.matches set next_match_id = v_match_id, next_match_slot = 2 where id = v_prev_round_matches[v_slot * 2];
    end loop;
  end loop;

  update public.tournaments set
    bracket_generated = true,
    bracket_type = 'single_elimination',
    total_rounds = v_rounds,
    current_round = 1
  where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket',
    'Group stage complete! Knockout bracket generated — top ' || p_advance_per_group || ' from each group advance.', null);

  return jsonb_build_object('rounds', v_rounds, 'qualifiers', v_count, 'bracket_size', v_bracket_size);
end;
$$;

grant execute on function public.generate_knockout_from_groups(uuid, int) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 3. SWISS STAGE (VCT/CS2-style: win-threshold advance, loss-threshold eliminate)
-- ═══════════════════════════════════════════════════════════════════════════════

-- Round 1: seeded "fold" pairing (top half vs bottom half — seed 1 vs seed N/2+1,
-- seed 2 vs seed N/2+2, etc.), the standard Swiss round-1 pairing.
create or replace function public.generate_swiss_round1(
  p_tournament_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_participants uuid[];
  v_n            int;
  v_half         int;
  v_i            int;
  v_match_num    int := 1;
begin
  if not (
    exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    or exists (select 1 from public.tournament_staff ts where ts.tournament_id = p_tournament_id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
  ) then
    raise exception 'Not authorized to generate Swiss stage';
  end if;

  if exists (select 1 from public.swiss_standings where tournament_id = p_tournament_id) then
    raise exception 'Swiss stage already generated for this tournament';
  end if;

  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status in ('joined', 'checked_in');

  v_n := coalesce(array_length(v_participants, 1), 0);
  if v_n < 4 then
    raise exception 'Need at least 4 participants for a Swiss stage (got %)', v_n;
  end if;

  delete from public.tournament_fixtures where tournament_id = p_tournament_id;

  for v_i in 1..v_n loop
    insert into public.swiss_standings(tournament_id, participant_id, wins, losses, round_reached, status)
    values (p_tournament_id, v_participants[v_i], 0, 0, 1, 'active')
    on conflict (tournament_id, participant_id) do nothing;
  end loop;

  v_half := v_n / 2;
  for v_i in 1..v_half loop
    insert into public.tournament_fixtures(
      tournament_id, round, match_number, home_participant_id, away_participant_id, status
    ) values (
      p_tournament_id, 1, v_match_num, v_participants[v_i], v_participants[v_half + v_i], 'scheduled'
    );
    v_match_num := v_match_num + 1;
  end loop;
  -- Odd participant out (if v_n is odd) gets a bye: auto-win, no fixture row.
  if v_n % 2 = 1 then
    update public.swiss_standings set wins = 1 where tournament_id = p_tournament_id and participant_id = v_participants[v_n];
  end if;

  update public.tournaments set tournament_type = 'swiss', fixtures_generated = true where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Swiss stage Round 1 is live — ' || v_half || ' matches.', null);

  return jsonb_build_object('round', 1, 'matches', v_half, 'participants', v_n);
end;
$$;

grant execute on function public.generate_swiss_round1(uuid) to authenticated;

-- Call after every fixture in the current Swiss round has a result. Groups
-- players by identical win/loss record and pairs within each record group
-- (sequential pairing — does not attempt full anti-rematch optimization, which
-- is a reasonable simplification at this platform's scale). Players who reach
-- p_wins_needed are marked 'advanced'; players who reach p_losses_max are
-- marked 'eliminated' and stop receiving new pairings. Returns is_final_round
-- = true once no 'active' players remain.
create or replace function public.advance_swiss_round(
  p_tournament_id  uuid,
  p_wins_needed    int default 3,
  p_losses_max     int default 3
) returns jsonb language plpgsql security definer as $$
declare
  v_current_round   int;
  v_unresolved      int;
  v_rec             record;
  v_records         jsonb := '{}'::jsonb; -- "wins-losses" -> array of participant uuids (active only)
  v_key             text;
  v_pool            uuid[];
  v_i               int;
  v_match_num       int := 1;
  v_matches_made    int := 0;
  v_active_left     int;
begin
  if not (
    exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    or exists (select 1 from public.tournament_staff ts where ts.tournament_id = p_tournament_id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
  ) then
    raise exception 'Not authorized to advance Swiss stage';
  end if;

  select coalesce(max(round), 0) into v_current_round from public.tournament_fixtures where tournament_id = p_tournament_id;
  if v_current_round = 0 then
    raise exception 'Swiss stage has not been started — call generate_swiss_round1 first';
  end if;

  select count(*) into v_unresolved
  from public.tournament_fixtures
  where tournament_id = p_tournament_id and round = v_current_round and status != 'completed';
  if v_unresolved > 0 then
    raise exception 'Round % still has % unresolved match(es)', v_current_round, v_unresolved;
  end if;

  -- Apply this round's results to win/loss records.
  for v_rec in
    select home_participant_id, away_participant_id, winner_id
    from public.tournament_fixtures
    where tournament_id = p_tournament_id and round = v_current_round and winner_id is not null
  loop
    update public.swiss_standings set
      wins = wins + case when participant_id = v_rec.winner_id then 1 else 0 end,
      losses = losses + case when participant_id != v_rec.winner_id then 1 else 0 end,
      round_reached = v_current_round + 1,
      updated_at = now()
    where tournament_id = p_tournament_id
      and participant_id in (v_rec.home_participant_id, v_rec.away_participant_id);
  end loop;

  -- Resolve advance/eliminate thresholds.
  update public.swiss_standings set status = 'advanced'
  where tournament_id = p_tournament_id and status = 'active' and wins >= p_wins_needed;
  update public.swiss_standings set status = 'eliminated'
  where tournament_id = p_tournament_id and status = 'active' and losses >= p_losses_max;

  select count(*) into v_active_left from public.swiss_standings where tournament_id = p_tournament_id and status = 'active';
  if v_active_left = 0 then
    insert into public.tournament_posts(tournament_id, type, content, author_id)
    values (p_tournament_id, 'system', 'Swiss stage complete — all players have advanced or been eliminated.', null);
    return jsonb_build_object('is_final_round', true, 'round', v_current_round);
  end if;

  -- Group remaining active players by "wins-losses" record.
  for v_rec in
    select participant_id, wins, losses from public.swiss_standings
    where tournament_id = p_tournament_id and status = 'active'
    order by wins desc, losses asc, random()
  loop
    v_key := v_rec.wins || '-' || v_rec.losses;
    v_records := jsonb_set(v_records, array[v_key], coalesce(v_records -> v_key, '[]'::jsonb) || to_jsonb(v_rec.participant_id::text));
  end loop;

  for v_key in select jsonb_object_keys(v_records) loop
    select array_agg(elem::uuid) into v_pool from jsonb_array_elements_text(v_records -> v_key) as elem;
    v_i := 1;
    while v_i < array_length(v_pool, 1) loop
      insert into public.tournament_fixtures(
        tournament_id, round, match_number, home_participant_id, away_participant_id, status
      ) values (
        p_tournament_id, v_current_round + 1, v_match_num, v_pool[v_i], v_pool[v_i + 1], 'scheduled'
      );
      v_match_num := v_match_num + 1;
      v_matches_made := v_matches_made + 1;
      v_i := v_i + 2;
    end loop;
    -- Odd one out within a record group: carries a bye (auto-win) for this round.
    if v_i = array_length(v_pool, 1) then
      update public.swiss_standings set wins = wins + 1 where tournament_id = p_tournament_id and participant_id = v_pool[v_i];
    end if;
  end loop;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Swiss Round ' || (v_current_round + 1) || ' is live — ' || v_matches_made || ' matches.', null);

  return jsonb_build_object('is_final_round', false, 'round', v_current_round + 1, 'matches', v_matches_made, 'active_remaining', v_active_left);
end;
$$;

grant execute on function public.advance_swiss_round(uuid, int, int) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 4. DOUBLE ELIMINATION
-- ═══════════════════════════════════════════════════════════════════════════════

-- Builds winners bracket (identical seeding/structure to generate_bracket) plus
-- a losers bracket using the standard alternating pattern: LB round N either
-- consolidates LB survivors against each other, or absorbs the newest winners-
-- bracket dropouts. Pairing within a round is sequential (not full anti-rematch
-- seeding — see the note in advance_swiss_round; same trade-off applies here).
-- Grand finals is winners-bracket champion vs losers-bracket champion; if the
-- LB champion wins game 1, is_bracket_reset flags that a decider (game 2) match
-- is required — the standard double-elimination grand-finals rule.
create or replace function public.generate_bracket_double_elim(
  p_tournament_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_participants     uuid[];
  v_count            int;
  v_bracket_size     int;
  v_wb_rounds        int;
  v_round_id         uuid;
  v_match_id         uuid;
  v_round_num        int;
  v_slot             int;
  v_matches_this_round int;
  v_p1               uuid;
  v_p2               uuid;
  v_round_name       text;
  v_match_num        int := 1;
  v_wb_prev          uuid[];
  v_wb_curr          uuid[];
  v_wb_losers_by_round uuid[][]; -- v_wb_losers_by_round[r] = match ids of WB round r (to read loser_id from later)
  v_lb_round         int := 1;
  v_lb_prev          uuid[];     -- LB survivors from the previous LB round (match ids)
  v_lb_curr          uuid[];
  v_lb_pool          uuid[];     -- participants waiting to be paired this LB round
  v_gf_id            uuid;
  v_lb_final_id      uuid;
  v_wb_final_id      uuid;
  v_i                int;
begin
  if not (
    exists (select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
    or exists (select 1 from public.tournament_staff ts where ts.tournament_id = p_tournament_id and ts.user_id = auth.uid() and ts.role in ('host', 'manager', 'bracket_manager'))
  ) then
    raise exception 'Not authorized to generate bracket';
  end if;

  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Bracket already generated for this tournament';
  end if;

  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id and status = 'checked_in';

  v_count := coalesce(array_length(v_participants, 1), 0);
  if v_count < 4 then
    raise exception 'Need at least 4 checked-in players for double elimination (got %)', v_count;
  end if;

  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_wb_rounds := (log(v_bracket_size) / log(2))::int;

  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  -- ── Winners bracket round 1 ──────────────────────────────────────────────
  v_round_name := 'Winners Round 1';
  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_wb_curr := '{}';
  v_matches_this_round := v_bracket_size / 2;
  for v_slot in 1..v_matches_this_round loop
    v_p1 := v_participants[v_slot];
    v_p2 := v_participants[v_bracket_size + 1 - v_slot];
    if v_p1 is null then continue; end if;

    insert into public.matches(tournament_id, round_id, round, bracket_type, player1_id, player2_id, status, is_bye, match_number)
    values (p_tournament_id, v_round_id, 1, 'winners', v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end, v_p2 is null, v_match_num)
    returning id into v_match_id;

    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now() where id = v_match_id;
    end if;

    v_wb_curr := v_wb_curr || v_match_id;
    v_match_num := v_match_num + 1;
  end loop;
  v_wb_losers_by_round := array[v_wb_curr];

  -- ── Winners bracket rounds 2..v_wb_rounds ────────────────────────────────
  for v_round_num in 2..v_wb_rounds loop
    v_wb_prev := v_wb_curr;
    v_wb_curr := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;
    v_round_name := 'Winners Round ' || v_round_num;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(tournament_id, round_id, round, bracket_type, status, match_number)
      values (p_tournament_id, v_round_id, v_round_num, 'winners', 'scheduled', v_match_num)
      returning id into v_match_id;

      v_wb_curr := v_wb_curr || v_match_id;
      v_match_num := v_match_num + 1;

      update public.matches set next_match_id = v_match_id, next_match_slot = 1 where id = v_wb_prev[(v_slot * 2) - 1];
      update public.matches set next_match_id = v_match_id, next_match_slot = 2 where id = v_wb_prev[v_slot * 2];
    end loop;

    v_wb_losers_by_round := v_wb_losers_by_round || array[v_wb_curr];
  end loop;

  v_wb_final_id := v_wb_curr[1];

  -- ── Losers bracket ────────────────────────────────────────────────────────
  -- LB round 1 = WB round 1 losers paired against each other. Every LB round
  -- after that alternates: absorb the next WB round's losers, or consolidate
  -- (LB survivors play each other). We don't know actual loser_id values yet
  -- (WB matches haven't been played) — LB rounds are created with players
  -- unassigned (both null) and wired via next_match_id/next_match_slot from
  -- both the WB dropout matches and the previous LB round, exactly like WB
  -- rounds 2+ are wired above. advance_match_winner_double_elim (see below)
  -- fills in the actual player as each source match completes.
  v_lb_prev := '{}';
  for v_round_num in 1..(2 * v_wb_rounds - 2) loop
    -- Odd LB round pairs LB survivors together; even LB round absorbs a new WB round of losers.
    if v_round_num = 1 then
      v_matches_this_round := v_bracket_size / 4;
    elsif v_round_num % 2 = 0 then
      -- absorbs WB round (v_round_num/2 + 1) losers against LB round (v_round_num - 1) survivors
      v_matches_this_round := array_length(v_lb_prev, 1);
    else
      v_matches_this_round := greatest(array_length(v_lb_prev, 1) / 2, 1);
    end if;

    exit when v_matches_this_round < 1;

    v_round_name := 'Losers Round ' || v_round_num;
    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_wb_rounds + v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    v_lb_curr := '{}';
    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(tournament_id, round_id, round, bracket_type, status, match_number)
      values (p_tournament_id, v_round_id, v_wb_rounds + v_round_num, 'losers', 'scheduled', v_match_num)
      returning id into v_match_id;
      v_lb_curr := v_lb_curr || v_match_id;
      v_match_num := v_match_num + 1;
    end loop;

    if v_round_num = 1 then
      -- Pair up WB round-1 losers sequentially into LB round 1. These are WB
      -- matches — use loser_next_match_id so their existing next_match_id
      -- (winner -> WB round 2) is left untouched.
      for v_slot in 1..v_matches_this_round loop
        update public.matches set loser_next_match_id = v_lb_curr[v_slot], loser_next_match_slot = 1 where id = v_wb_losers_by_round[1][(v_slot * 2) - 1];
        update public.matches set loser_next_match_id = v_lb_curr[v_slot], loser_next_match_slot = 2 where id = v_wb_losers_by_round[1][v_slot * 2];
      end loop;
    elsif v_round_num % 2 = 0 then
      -- LB survivors (slot 1, an LB match's winner -> next_match_id is correct
      -- here) vs newest WB dropouts (slot 2, a WB match's loser -> must use
      -- loser_next_match_id), 1:1.
      for v_slot in 1..v_matches_this_round loop
        update public.matches set next_match_id = v_lb_curr[v_slot], next_match_slot = 1 where id = v_lb_prev[v_slot];
        if array_length(v_wb_losers_by_round[v_round_num / 2 + 1], 1) >= v_slot then
          update public.matches set loser_next_match_id = v_lb_curr[v_slot], loser_next_match_slot = 2 where id = v_wb_losers_by_round[v_round_num / 2 + 1][v_slot];
        end if;
      end loop;
    else
      -- Consolidation: pair LB survivors against each other.
      for v_slot in 1..v_matches_this_round loop
        update public.matches set next_match_id = v_lb_curr[v_slot], next_match_slot = 1 where id = v_lb_prev[(v_slot * 2) - 1];
        update public.matches set next_match_id = v_lb_curr[v_slot], next_match_slot = 2 where id = v_lb_prev[v_slot * 2];
      end loop;
    end if;

    v_lb_prev := v_lb_curr;
  end loop;

  v_lb_final_id := v_lb_prev[1];

  -- ── Grand finals: WB champion vs LB champion ─────────────────────────────
  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, v_wb_rounds + (2 * v_wb_rounds - 2) + 1, 'Grand Finals', 1, 'pending')
  returning id into v_round_id;

  insert into public.matches(tournament_id, round_id, round, bracket_type, status, match_number)
  values (p_tournament_id, v_round_id, v_wb_rounds + (2 * v_wb_rounds - 2) + 1, 'grand_finals', 'scheduled', v_match_num)
  returning id into v_gf_id;

  update public.matches set next_match_id = v_gf_id, next_match_slot = 1 where id = v_wb_final_id;
  if v_lb_final_id is not null then
    update public.matches set next_match_id = v_gf_id, next_match_slot = 2 where id = v_lb_final_id;
  end if;

  update public.tournaments set
    bracket_generated = true,
    bracket_type = 'double_elimination',
    total_rounds = v_wb_rounds + (2 * v_wb_rounds - 2) + 1,
    current_round = 1
  where id = p_tournament_id;

  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Double-elimination bracket generated! Winners Round 1 is now live.', null);

  return jsonb_build_object('winners_rounds', v_wb_rounds, 'participants', v_count, 'bracket_size', v_bracket_size);
end;
$$;

grant execute on function public.generate_bracket_double_elim(uuid) to authenticated;

-- Double-elimination-aware match advancement. Mirrors advance_match_winner()
-- but: (a) a winners-bracket loser drops into the losers bracket instead of
-- being eliminated, (b) a losers-bracket loser IS eliminated, (c) grand finals
-- applies the bracket-reset rule (LB champion winning game 1 forces a decider).
-- Only call this for tournaments where tournaments.bracket_type =
-- 'double_elimination' — single-elimination tournaments must keep using the
-- existing advance_match_winner().
create or replace function public.advance_match_winner_double_elim(
  p_match_id  uuid,
  p_winner_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_match      public.matches%rowtype;
  v_next       public.matches%rowtype;
  v_loser_id   uuid;
  v_reset_needed boolean := false;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then raise exception 'Match not found'; end if;
  if v_match.winner_id is not null and not v_match.is_bye then
    raise exception 'Match already has a winner';
  end if;

  if not exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR'))
     and auth.uid() != v_match.player1_id and auth.uid() != v_match.player2_id then
    raise exception 'Not authorized to advance this match';
  end if;

  v_loser_id := case when p_winner_id = v_match.player1_id then v_match.player2_id else v_match.player1_id end;

  -- Grand finals bracket reset: if this is the grand finals and the winner
  -- came from the losers bracket (i.e. was seeded into slot 2), and no reset
  -- has happened yet, this win forces a decider game instead of ending the
  -- tournament.
  if v_match.bracket_type = 'grand_finals' and p_winner_id = v_match.player2_id and not v_match.is_bracket_reset then
    update public.matches set
      is_bracket_reset = true,
      player1_score = null, player2_score = null,
      status = 'scheduled'
    where id = p_match_id;
    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system', 'Bracket reset! The losers-bracket champion forced a deciding match.', p_match_id);
    return jsonb_build_object('bracket_reset', true);
  end if;

  update public.matches set
    winner_id = p_winner_id, loser_id = v_loser_id, status = 'settled', completed_at = now()
  where id = p_match_id;

  -- Winner advances via next_match_id (identical mechanism to single-elim).
  if v_match.next_match_id is not null then
    if v_match.next_match_slot = 1 then
      update public.matches set player1_id = p_winner_id where id = v_match.next_match_id;
    else
      update public.matches set player2_id = p_winner_id where id = v_match.next_match_id;
    end if;

    select * into v_next from public.matches where id = v_match.next_match_id;
    if v_next.player1_id is not null and v_next.player2_id is not null then
      update public.matches set status = 'scheduled' where id = v_match.next_match_id;
    end if;
  end if;

  -- Winners-bracket loser drops into their pre-wired losers-bracket match.
  -- Losers-bracket loser is simply eliminated — no further drop.
  if v_match.bracket_type = 'winners' and v_loser_id is not null and v_match.loser_next_match_id is not null then
    if v_match.loser_next_match_slot = 1 then
      update public.matches set player1_id = v_loser_id where id = v_match.loser_next_match_id;
    else
      update public.matches set player2_id = v_loser_id where id = v_match.loser_next_match_id;
    end if;

    select * into v_next from public.matches where id = v_match.loser_next_match_id;
    if v_next.player1_id is not null and v_next.player2_id is not null then
      update public.matches set status = 'scheduled' where id = v_match.loser_next_match_id;
    end if;
  elsif v_loser_id is not null and v_match.bracket_type != 'winners' then
    update public.tournament_participants set status = 'dropped', eliminated_round = v_match.round
    where tournament_id = v_match.tournament_id and user_id = v_loser_id;
  end if;

  if v_match.bracket_type = 'grand_finals' and v_match.next_match_id is null then
    update public.tournaments set
      status = 'completed', winner_id = p_winner_id, completed_at = now()
    where id = v_match.tournament_id;

    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system',
      '🏆 Tournament complete! Champion: ' || (select username from public.profiles where id = p_winner_id), p_match_id);
  end if;

  return jsonb_build_object('bracket_reset', false, 'winner_id', p_winner_id, 'loser_id', v_loser_id);
end;
$$;

grant execute on function public.advance_match_winner_double_elim(uuid, uuid) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 5. WIRING: make the two existing dispatch/entry-point functions format-aware
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- TournamentCreateNew.tsx already lets an organizer pick Double Elimination,
-- Swiss, Round Robin, Group Stage, and Groups+Knockout — tournament_type gets
-- saved correctly. But the two functions that actually GENERATE and PROGRESS
-- a bracket never looked at that value: generate_fixtures_auto always fell
-- through to single-elimination generate_bracket() for anything that wasn't
-- round_robin/league/group_stage, and confirm_match_result (the normal
-- player-facing "opponent confirmed my result" flow — not just the admin
-- force-advance button) unconditionally called the single-elimination-only
-- advance_match_winner(). Both are redefined below to dispatch on the
-- tournament's actual type/bracket_type. Existing single-elimination
-- tournaments are unaffected — bracket_type defaults to 'single_elimination'
-- for every row that predates this migration, so they keep taking the exact
-- branch they always did.

create or replace function public.generate_fixtures_auto(
  p_tournament_id uuid
) returns jsonb language plpgsql security definer as $$
declare
  v_tourn record;
  v_result jsonb;
begin
  select * into v_tourn from public.tournaments where id = p_tournament_id;
  if not found then raise exception 'Tournament not found'; end if;

  if not (
    v_tourn.created_by = auth.uid()
    or exists (select 1 from public.profiles where id = auth.uid() and role in ('ADMIN', 'MODERATOR', 'SUPER_ADMIN'))
  ) then
    raise exception 'Not authorized';
  end if;

  if v_tourn.tournament_type in ('round_robin', 'league') then
    select public.generate_round_robin_fixtures(p_tournament_id) into v_result;
  elsif v_tourn.tournament_type in ('group_stage', 'group_knockout') then
    -- group_knockout is two-phase: this generates the group stage (phase 1).
    -- The organizer calls generate_knockout_from_groups separately once group
    -- play has finished (phase 2) — that can't be auto-triggered here since
    -- the groups haven't been played yet.
    select public.generate_group_stage_fixtures(p_tournament_id) into v_result;
  elsif v_tourn.tournament_type = 'swiss' then
    select public.generate_swiss_round1(p_tournament_id) into v_result;
  elsif v_tourn.tournament_type = 'double_elimination' then
    select public.generate_bracket_double_elim(p_tournament_id) into v_result;
  else
    -- single_elimination, knockout, ladder (no dedicated ladder engine yet —
    -- falls back to single-elimination), and any unrecognized value.
    select public.generate_bracket(p_tournament_id) into v_result;
  end if;

  return v_result;
end;
$$;

grant execute on function public.generate_fixtures_auto(uuid) to authenticated;

create or replace function public.confirm_match_result(
  p_match_id       uuid,
  p_report_id      uuid,
  p_decision       text,  -- 'confirm' or 'dispute'
  p_reason         text default null
) returns jsonb language plpgsql security definer as $$
declare
  v_match    public.matches%rowtype;
  v_report   public.match_reports%rowtype;
  v_winner   uuid;
  v_is_double_elim boolean;
begin
  select * into v_match  from public.matches       where id = p_match_id;
  select * into v_report from public.match_reports where id = p_report_id;

  if not found then raise exception 'Report not found'; end if;

  if auth.uid() = v_report.reporter_id then
    raise exception 'Cannot confirm your own report';
  end if;
  if auth.uid() != v_match.player1_id and auth.uid() != v_match.player2_id then
    raise exception 'Only match participants can confirm results';
  end if;

  insert into public.match_confirmations(match_id, report_id, confirmer_id, decision, reason)
  values (p_match_id, p_report_id, auth.uid(), p_decision, p_reason)
  on conflict (match_id, confirmer_id) do update set
    decision   = excluded.decision,
    reason     = excluded.reason,
    created_at = now();

  if p_decision = 'confirm' then
    if v_report.player1_score > v_report.player2_score then
      v_winner := v_match.player1_id;
    else
      v_winner := v_match.player2_id;
    end if;

    update public.matches set
      player1_score = v_report.player1_score,
      player2_score = v_report.player2_score,
      status = 'verified'
    where id = p_match_id;

    update public.match_reports set status = 'confirmed' where id = p_report_id;

    select (bracket_type = 'double_elimination') into v_is_double_elim
    from public.tournaments where id = v_match.tournament_id;

    if v_is_double_elim then
      perform public.advance_match_winner_double_elim(p_match_id, v_winner);
    else
      perform public.advance_match_winner(p_match_id, v_winner);
    end if;

    insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
    values (v_winner, 'match_start', '✅ Match confirmed', 'Your result was confirmed. You advance!', 'match', p_match_id);

    return jsonb_build_object('status', 'confirmed', 'winner_id', v_winner);

  else
    if p_reason is null then
      raise exception 'Reason is required to open a dispute';
    end if;

    update public.matches set status = 'disputed' where id = p_match_id;
    update public.match_reports set status = 'disputed' where id = p_report_id;

    insert into public.disputes(match_id, opened_by, reason, dispute_type, report_id, due_by)
    values (
      p_match_id, auth.uid(), p_reason, 'score_conflict', p_report_id,
      now() + interval '48 hours'
    )
    on conflict (match_id) do update set
      state    = 'open',
      reason   = excluded.reason,
      due_by   = excluded.due_by,
      opened_by = excluded.opened_by;

    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system', 'A dispute has been opened for Match #' || v_match.match_number || '. Admin review required.', p_match_id);

    return jsonb_build_object('status', 'disputed');
  end if;
end;
$$;

grant execute on function public.confirm_match_result(uuid, uuid, text, text) to authenticated;

