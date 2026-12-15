-- Phase 5 (Online-First): Verified Gaming IDs (Anti-Smurfing), Skill Divisions,
-- and Organizer Webhooks / Discord Outbox Subscriptions
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── 1. Verified Gaming IDs (user_game_accounts) ───────────────────────────────
create table if not exists public.user_game_accounts (
  id                  uuid        primary key default gen_random_uuid(),
  user_id             uuid        not null references public.profiles(id) on delete cascade,
  game_slug           text        not null check (game_slug in (
                                    'efootball', 'fc_mobile', 'codm', 'pubg', 'free_fire', 'valorant', 'brawl_stars'
                                  )),
  in_game_uid         text        not null check (length(trim(in_game_uid)) between 3 and 64),
  in_game_name        text        not null check (length(trim(in_game_name)) between 2 and 64),
  region              text        not null default 'Africa',
  verification_status text        not null default 'pending'
                                  check (verification_status in ('pending', 'verified', 'flagged')),
  verified_at         timestamptz null,
  verified_by         uuid        null references public.profiles(id),
  created_at          timestamptz not null default now(),
  unique (user_id, game_slug)
);

-- Anti-smurfing constraint: the same in-game UID cannot be bound to two PulsePlay accounts
create unique index if not exists uq_user_game_accounts_game_uid
  on public.user_game_accounts (game_slug, lower(trim(in_game_uid)));

alter table public.user_game_accounts enable row level security;

drop policy if exists "Public can view linked game accounts" on public.user_game_accounts;
create policy "Public can view linked game accounts"
  on public.user_game_accounts for select using (true);

drop policy if exists "Users link own game accounts as pending" on public.user_game_accounts;
create policy "Users link own game accounts as pending"
  on public.user_game_accounts for insert to authenticated
  with check (
    auth.uid() = user_id
    and verification_status = 'pending'
    and verified_at is null
    and verified_by is null
  );

drop policy if exists "Users update own unverified game account" on public.user_game_accounts;
create policy "Users update own unverified game account"
  on public.user_game_accounts for update to authenticated
  using (auth.uid() = user_id or public.is_staff())
  with check (
    public.is_staff()
    or (
      auth.uid() = user_id
      and verification_status = 'pending'
      and verified_at is null
      and verified_by is null
    )
  );

drop policy if exists "Users or staff unlink game account" on public.user_game_accounts;
create policy "Users or staff unlink game account"
  on public.user_game_accounts for delete to authenticated
  using (auth.uid() = user_id or public.is_staff());

-- Staff verification RPC
create or replace function public.verify_game_account(
  p_account_id uuid,
  p_status     text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.user_game_accounts%rowtype;
begin
  if not public.is_staff() then
    raise exception 'Staff privileges required' using errcode = '42501';
  end if;

  if p_status not in ('verified', 'flagged', 'pending') then
    raise exception 'Invalid verification status: %', p_status using errcode = '22023';
  end if;

  update public.user_game_accounts
     set verification_status = p_status,
         verified_at         = case when p_status = 'verified' then now() else null end,
         verified_by         = case when p_status = 'verified' then auth.uid() else null end
   where id = p_account_id
  returning * into v_row;

  if not found then
    raise exception 'Game account not found' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'game_slug', v_row.game_slug,
    'verification_status', v_row.verification_status
  );
end;
$$;

revoke all on function public.verify_game_account(uuid, text) from public, anon;
grant execute on function public.verify_game_account(uuid, text) to authenticated, service_role;

-- ── 2. Skill Divisions (Anti-Smurfing Competitive Tiers) ──────────────────────
create table if not exists public.skill_divisions (
  user_id         uuid        not null references public.profiles(id) on delete cascade,
  game_slug       text        not null,
  division        text        not null default 'bronze'
                              check (division in ('bronze', 'silver', 'gold', 'platinum', 'pro')),
  rating          int         not null default 1000 check (rating between 100 and 5000),
  matches_counted int         not null default 0 check (matches_counted >= 0),
  updated_at      timestamptz not null default now(),
  primary key (user_id, game_slug)
);

alter table public.skill_divisions enable row level security;

drop policy if exists "Public can view skill divisions" on public.skill_divisions;
create policy "Public can view skill divisions"
  on public.skill_divisions for select using (true);

drop policy if exists "Staff manage skill divisions" on public.skill_divisions;
create policy "Staff manage skill divisions"
  on public.skill_divisions for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- ── 3. Organizer Webhooks & Discord Outbox Subscriptions ──────────────────────
create table if not exists public.organizer_webhooks (
  id             uuid        primary key default gen_random_uuid(),
  organizer_id   uuid        not null references public.organizers(id) on delete cascade,
  target_url     text        not null check (target_url ~ '^https://'),
  channel_type   text        not null default 'webhook'
                             check (channel_type in ('webhook', 'discord')),
  events         text[]      not null default array['match.settled', 'tournament.started', 'dispute.opened'],
  signing_secret text        not null default md5(gen_random_uuid()::text || gen_random_uuid()::text),
  is_active      boolean     not null default true,
  created_by     uuid        not null references public.profiles(id),
  created_at     timestamptz not null default now()
);

create index if not exists idx_organizer_webhooks_org
  on public.organizer_webhooks (organizer_id) where is_active = true;

alter table public.organizer_webhooks enable row level security;

drop policy if exists "Organizer owners and staff manage webhooks" on public.organizer_webhooks;
create policy "Organizer owners and staff manage webhooks"
  on public.organizer_webhooks for all to authenticated
  using (
    public.is_staff()
    or exists (select 1 from public.organizers o where o.id = organizer_id and o.owner_id = auth.uid())
  )
  with check (
    public.is_staff()
    or (
      auth.uid() = created_by
      and exists (select 1 from public.organizers o where o.id = organizer_id and o.owner_id = auth.uid())
    )
  );

commit;
