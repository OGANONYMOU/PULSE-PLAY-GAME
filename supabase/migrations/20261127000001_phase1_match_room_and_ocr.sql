-- Phase 1: Live Match Room, Client-Side OCR Proof Pre-Verification & Match Chat
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── 1. Ensure player participant references exist on matches ──────────────────
alter table public.matches
  add column if not exists player1_id uuid null references public.profiles(id),
  add column if not exists player2_id uuid null references public.profiles(id),
  add column if not exists winner_id  uuid null references public.profiles(id);

create index if not exists idx_matches_player1 on public.matches (player1_id) where player1_id is not null;
create index if not exists idx_matches_player2 on public.matches (player2_id) where player2_id is not null;
create index if not exists idx_matches_status  on public.matches (status);

-- ── 2. OCR metadata columns on evidence_objects ───────────────────────────────
alter table public.evidence_objects
  add column if not exists ocr_game_family      text         null,
  add column if not exists ocr_raw_text         text         null,
  add column if not exists ocr_extracted        jsonb        null,
  add column if not exists ocr_confidence       numeric(5,2) null,
  add column if not exists ocr_mismatch_flagged boolean      not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'evidence_objects_ocr_game_family_check'
  ) then
    alter table public.evidence_objects
      add constraint evidence_objects_ocr_game_family_check
      check (ocr_game_family is null or ocr_game_family in ('efootball','codm','pubg','free_fire','generic'));
  end if;
end $$;

create index if not exists idx_evidence_objects_mismatch
  on public.evidence_objects (match_id)
  where ocr_mismatch_flagged = true;

-- ── 3. Match Room access helper (strict participant + staff/host isolation) ───
create or replace function public.can_access_match_room(p_match_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.matches m
    where m.id = p_match_id
      and (
        public.is_staff()
        or public.can_manage_tournament(m.tournament_id, true)
        or m.player1_id = auth.uid()
        or m.player2_id = auth.uid()
        or (
          m.player1_id is null
          and m.player2_id is null
          and exists (
            select 1
            from public.tournament_participants tp
            where tp.tournament_id = m.tournament_id
              and tp.user_id = auth.uid()
              and tp.status in ('joined', 'checked_in')
          )
        )
      )
  )
$$;

revoke all on function public.can_access_match_room(uuid) from public, anon;
grant execute on function public.can_access_match_room(uuid) to authenticated, service_role;

-- ── 4. Private Match Room Messages (append-only, RLS-isolated) ────────────────
create table if not exists public.match_room_messages (
  id         uuid        primary key default gen_random_uuid(),
  match_id   uuid        not null references public.matches(id) on delete cascade,
  sender_id  uuid        not null references public.profiles(id) on delete cascade,
  body       text        not null check (length(trim(body)) between 1 and 1000),
  kind       text        not null default 'chat'
                         check (kind in ('chat','system','proof_submitted','dispute_opened','ruling')),
  created_at timestamptz not null default now()
);

create index if not exists idx_match_room_messages_match_created
  on public.match_room_messages (match_id, created_at asc);

alter table public.match_room_messages enable row level security;

drop policy if exists "Match room members can read messages" on public.match_room_messages;
create policy "Match room members can read messages"
  on public.match_room_messages
  for select
  to authenticated
  using (public.can_access_match_room(match_id));

drop policy if exists "Match room members can post messages" on public.match_room_messages;
create policy "Match room members can post messages"
  on public.match_room_messages
  for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and public.can_access_match_room(match_id)
    and (
      kind in ('chat', 'proof_submitted', 'dispute_opened')
      or public.is_staff()
      or exists (
        select 1 from public.matches m
        where m.id = match_id
          and public.can_manage_tournament(m.tournament_id, true)
      )
    )
  );

-- Allow opponents in the same match room to view each other's submitted evidence
drop policy if exists "Match room members can view match evidence" on public.evidence_objects;
create policy "Match room members can view match evidence"
  on public.evidence_objects
  for select
  to authenticated
  using (public.can_access_match_room(match_id));

commit;
