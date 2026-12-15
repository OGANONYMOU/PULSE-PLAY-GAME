-- Phase 3: Multi-Stage Tournaments, Circuits, Custom Registration Questions,
-- Team Invite Links & Branded Organizer Spaces
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── 1. Multi-Stage Tournament Engine ──────────────────────────────────────────
create table if not exists public.tournament_stages (
  id            uuid        primary key default gen_random_uuid(),
  tournament_id uuid        not null references public.tournaments(id) on delete cascade,
  stage_order   int         not null check (stage_order >= 1),
  name          text        not null,
  format        text        not null check (format in (
                              'group_stage', 'swiss', 'single_elimination',
                              'double_elimination', 'gsl', 'round_robin', 'br_lobby'
                            )),
  advance_count int         null check (advance_count is null or advance_count >= 1),
  status        text        not null default 'pending'
                            check (status in ('pending', 'active', 'completed')),
  config        jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  unique (tournament_id, stage_order)
);

create index if not exists idx_tournament_stages_tid
  on public.tournament_stages (tournament_id, stage_order);

alter table public.tournament_stages enable row level security;

drop policy if exists "Public can view tournament stages" on public.tournament_stages;
create policy "Public can view tournament stages"
  on public.tournament_stages for select using (true);

drop policy if exists "Tournament managers manage stages" on public.tournament_stages;
create policy "Tournament managers manage stages"
  on public.tournament_stages for all to authenticated
  using (public.can_manage_tournament(tournament_id))
  with check (public.can_manage_tournament(tournament_id));

-- ── 2. Competition Circuits (Multi-Tournament Seasons) ────────────────────────
create table if not exists public.circuits (
  id           uuid        primary key default gen_random_uuid(),
  organizer_id uuid        null references public.organizers(id) on delete set null,
  slug         text        not null unique,
  name         text        not null,
  description  text        not null default '',
  season_label text        not null default 'Season 1',
  points_table jsonb       not null default '[100, 75, 50, 35, 25, 15, 10, 5]'::jsonb,
  is_active    boolean     not null default true,
  created_by   uuid        null references public.profiles(id),
  created_at   timestamptz not null default now()
);

create table if not exists public.circuit_tournaments (
  circuit_id    uuid not null references public.circuits(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  weight        numeric(4,2) not null default 1.0,
  primary key (circuit_id, tournament_id)
);

alter table public.circuits enable row level security;
alter table public.circuit_tournaments enable row level security;

drop policy if exists "Public can view circuits" on public.circuits;
create policy "Public can view circuits" on public.circuits for select using (true);

drop policy if exists "Staff or owner manage circuits" on public.circuits;
create policy "Staff or owner manage circuits"
  on public.circuits for all to authenticated
  using (
    public.is_staff()
    or created_by = auth.uid()
    or exists (select 1 from public.organizers o where o.id = organizer_id and o.owner_id = auth.uid())
  )
  with check (
    public.is_staff()
    or created_by = auth.uid()
    or exists (select 1 from public.organizers o where o.id = organizer_id and o.owner_id = auth.uid())
  );

drop policy if exists "Public can view circuit tournaments" on public.circuit_tournaments;
create policy "Public can view circuit tournaments" on public.circuit_tournaments for select using (true);

drop policy if exists "Circuit owners manage circuit tournaments" on public.circuit_tournaments;
create policy "Circuit owners manage circuit tournaments"
  on public.circuit_tournaments for all to authenticated
  using (public.is_staff() or public.can_manage_tournament(tournament_id))
  with check (public.is_staff() or public.can_manage_tournament(tournament_id));

-- ── 3. Custom Registration Questions & Answers ────────────────────────────────
alter table public.tournaments
  add column if not exists registration_questions jsonb not null default '[]'::jsonb;

alter table public.tournament_participants
  add column if not exists registration_answers jsonb not null default '{}'::jsonb;

-- ── 4. Branded Organizer Space Columns on organizers ──────────────────────────
alter table public.organizers
  add column if not exists slug         text null,
  add column if not exists name         text null,
  add column if not exists tagline      text null,
  add column if not exists accent_color text not null default '#06b6d4';

-- ── 5. Team Invite Links (Frictionless WhatsApp Squad Onboarding) ─────────────
create table if not exists public.team_invites (
  id            uuid        primary key default gen_random_uuid(),
  tournament_id uuid        not null references public.tournaments(id) on delete cascade,
  captain_id    uuid        not null references public.profiles(id) on delete cascade,
  team_name     text        not null check (length(trim(team_name)) between 2 and 60),
  token         text        not null unique,
  max_uses      int         not null default 4 check (max_uses between 1 and 20),
  uses_count    int         not null default 0 check (uses_count >= 0),
  expires_at    timestamptz not null default (now() + interval '7 days'),
  created_at    timestamptz not null default now()
);

create table if not exists public.team_invite_members (
  invite_id  uuid        not null references public.team_invites(id) on delete cascade,
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (invite_id, user_id)
);

alter table public.team_invites enable row level security;
alter table public.team_invite_members enable row level security;

drop policy if exists "Authenticated can view team invites by token or membership" on public.team_invites;
create policy "Authenticated can view team invites by token or membership"
  on public.team_invites for select to authenticated using (true);

drop policy if exists "Captains create own team invites" on public.team_invites;
create policy "Captains create own team invites"
  on public.team_invites for insert to authenticated
  with check (auth.uid() = captain_id);

drop policy if exists "Captains or staff delete team invites" on public.team_invites;
create policy "Captains or staff delete team invites"
  on public.team_invites for delete to authenticated
  using (auth.uid() = captain_id or public.is_staff());

drop policy if exists "Team members and staff view roster" on public.team_invite_members;
create policy "Team members and staff view roster"
  on public.team_invite_members for select to authenticated
  using (
    auth.uid() = user_id
    or public.is_staff()
    or exists (select 1 from public.team_invites ti where ti.id = invite_id and ti.captain_id = auth.uid())
  );

-- Atomic RPC to accept a team invite link
create or replace function public.accept_team_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_banned boolean;
  v_inv    public.team_invites%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select coalesce(is_banned, false) into v_banned from public.profiles where id = v_uid;
  if v_banned then
    raise exception 'Banned accounts cannot join teams' using errcode = '42501';
  end if;

  select * into v_inv
    from public.team_invites
   where token = trim(coalesce(p_token, ''))
   for update;

  if not found then
    raise exception 'Invite link is invalid' using errcode = '22023';
  end if;

  if v_inv.expires_at < now() then
    raise exception 'Invite link has expired' using errcode = '23514';
  end if;

  if v_inv.captain_id = v_uid then
    raise exception 'You are already the captain of this squad' using errcode = '23514';
  end if;

  if exists (select 1 from public.team_invite_members where invite_id = v_inv.id and user_id = v_uid) then
    return jsonb_build_object(
      'invite_id', v_inv.id,
      'tournament_id', v_inv.tournament_id,
      'team_name', v_inv.team_name,
      'already_member', true
    );
  end if;

  if v_inv.uses_count >= v_inv.max_uses then
    raise exception 'Squad roster is full' using errcode = '23514';
  end if;

  insert into public.team_invite_members (invite_id, user_id) values (v_inv.id, v_uid);
  update public.team_invites set uses_count = uses_count + 1 where id = v_inv.id;

  return jsonb_build_object(
    'invite_id', v_inv.id,
    'tournament_id', v_inv.tournament_id,
    'team_name', v_inv.team_name,
    'already_member', false
  );
end;
$$;

revoke all on function public.accept_team_invite(text) from public, anon;
grant execute on function public.accept_team_invite(text) to authenticated, service_role;

commit;
