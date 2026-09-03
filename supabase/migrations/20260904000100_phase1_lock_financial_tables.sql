-- ============================================================================
-- Phase 1b — Lock down financial & integrity tables; harden SECURITY DEFINER
-- ----------------------------------------------------------------------------
-- Closes baseline-audit findings P0-1, P0-2, P0-3, P0-9, P0-10 and the
-- table-level half of P0-4 / P0-5. The canonical atomic join RPC (P0-4/P0-5
-- application half) ships in 20260904000200_phase1_join_tournament_rpc.sql;
-- apply that one in the same batch as this file.
--
-- AUTHORED, NOT APPLIED. Review and run against a disposable environment first
-- (see docs/database/migration-strategy.md). Order:
--   20260904000000_platform_kill_switch.sql
--   20260904000100_phase1_lock_financial_tables.sql   <-- this file
--   20260904000200_phase1_join_tournament_rpc.sql
--
-- This migration is defensive and idempotent: every DROP POLICY uses IF EXISTS,
-- every REVOKE is safe to re-run, and table/column guards tolerate the schema
-- drift documented in the audit (pulsepoints_balances view-vs-table,
-- audit_log vs audit_logs).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Defensive: users must not be able to create objects in `public`
--    (prevents search_path shadowing regardless of the setting below).
-- ----------------------------------------------------------------------------
revoke create on schema public from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Hardened role helpers (SECURITY DEFINER, pinned search_path).
--    Distinct from is_admin_or_moderator() which intentionally includes
--    MODERATOR — these do NOT.
-- ----------------------------------------------------------------------------
create or replace function public.is_platform_admin(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id and role in ('ADMIN', 'SUPER_ADMIN')
  );
$$;

create or replace function public.is_platform_super_admin(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id and role = 'SUPER_ADMIN'
  );
$$;

revoke all on function public.is_platform_admin(uuid) from public;
revoke all on function public.is_platform_super_admin(uuid) from public;
grant execute on function public.is_platform_admin(uuid) to anon, authenticated, service_role;
grant execute on function public.is_platform_super_admin(uuid) to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Pin search_path on EVERY existing SECURITY DEFINER function in `public`.
--    pg_catalog first => built-ins cannot be shadowed. `public` retained so
--    the (largely public.-qualified) bodies keep resolving without a rewrite.
--    Phase 6 tightens this to '' + fully-qualified identifiers after the
--    migration set is consolidated and testable.
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.oid::regprocedure::text not like 'public.platform_flag(%'
      and p.oid::regprocedure::text not like 'public.set_platform_flag(%'
      and p.oid::regprocedure::text not like 'public.is_platform_admin(%'
      and p.oid::regprocedure::text not like 'public.is_platform_super_admin(%'
  loop
    execute format('alter function %s set search_path = pg_catalog, public, pg_temp', r.sig);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 3. pulsepoints_ledger — append-only, system-write-only. (P0-1)
-- ----------------------------------------------------------------------------
-- Drop every historical write/permissive policy.
drop policy if exists "Authenticated can insert ledger entries" on public.pulsepoints_ledger;
drop policy if exists "System insert only"                      on public.pulsepoints_ledger;
drop policy if exists "Own ledger select"                       on public.pulsepoints_ledger;
drop policy if exists "Users see own ledger"                    on public.pulsepoints_ledger;
drop policy if exists "Admin read ledger"                       on public.pulsepoints_ledger;
drop policy if exists "Admins read all ledger"                  on public.pulsepoints_ledger;

alter table public.pulsepoints_ledger enable row level security;

-- Read: owner or platform admin. NO client write policy => INSERT/UPDATE/DELETE
-- are denied for anon + authenticated. SECURITY DEFINER functions (owned by a
-- BYPASSRLS role) continue to write.
create policy "ledger_select_own_or_admin"
  on public.pulsepoints_ledger for select
  using (auth.uid() = user_id or public.is_platform_admin(auth.uid()));

revoke insert, update, delete on public.pulsepoints_ledger from anon, authenticated;
revoke usage, select on sequence public.pulsepoints_ledger_id_seq from anon, authenticated;

-- Integrity constraints.
alter table public.pulsepoints_ledger
  drop constraint if exists pulsepoints_ledger_delta_nonzero;
alter table public.pulsepoints_ledger
  add  constraint pulsepoints_ledger_delta_nonzero check (delta <> 0);

alter table public.pulsepoints_ledger
  add column if not exists client_request_id uuid;
create unique index if not exists uq_pp_ledger_client_request
  on public.pulsepoints_ledger (client_request_id)
  where client_request_id is not null;

-- One credit per (ref_type, ref_id) for the terminal, must-not-double types.
create unique index if not exists uq_pp_ledger_once_per_ref
  on public.pulsepoints_ledger (user_id, ref_type, ref_id)
  where ref_type in ('tournament_win', 'tournament_refund', 'purchase', 'payout');

-- Append-only: block UPDATE/DELETE even for privileged callers, so history is
-- immutable. Corrections are made with compensating rows.
create or replace function public.pp_ledger_block_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  raise exception 'pulsepoints_ledger is append-only (attempted %)', tg_op
    using errcode = '0A000';
  return null;
end;
$$;

drop trigger if exists trg_pp_ledger_no_update on public.pulsepoints_ledger;
create trigger trg_pp_ledger_no_update
  before update or delete on public.pulsepoints_ledger
  for each row execute function public.pp_ledger_block_mutation();

-- ----------------------------------------------------------------------------
-- 4. pulsepoints_balances — the mutable TABLE variant is a second, conflicting
--    source of truth AND a direct write surface (P0-2). Neutralise it: no
--    client writes, read-only. Phase 6 removes the table entirely and keeps
--    only the ledger-sum view.
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'pulsepoints_balances' and c.relkind = 'r'
  ) then
    execute 'drop policy if exists "pp_own" on public.pulsepoints_balances';
    execute 'drop policy if exists "pp_select" on public.pulsepoints_balances';
    execute 'alter table public.pulsepoints_balances enable row level security';
    execute 'create policy "ppbal_select_own_or_admin" on public.pulsepoints_balances
             for select using (auth.uid() = user_id or public.is_platform_admin(auth.uid()))';
    execute 'revoke insert, update, delete on public.pulsepoints_balances from anon, authenticated';
    execute $c$comment on table public.pulsepoints_balances is
      'DEPRECATED / read-only. Authoritative balance = sum(delta) from pulsepoints_ledger. Scheduled for removal in Phase 6.'$c$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. tournament_wallet_transactions — server-written projection only. (P0-3)
-- ----------------------------------------------------------------------------
drop policy if exists "System insert transactions"   on public.tournament_wallet_transactions;
drop policy if exists "Own txns"                      on public.tournament_wallet_transactions;
drop policy if exists "Users see own transactions"    on public.tournament_wallet_transactions;
drop policy if exists "Admin all txns"                on public.tournament_wallet_transactions;
drop policy if exists "Admins view all transactions"  on public.tournament_wallet_transactions;

alter table public.tournament_wallet_transactions enable row level security;

create policy "twt_select_own_or_admin"
  on public.tournament_wallet_transactions for select
  using (auth.uid() = user_id or public.is_platform_admin(auth.uid()));

revoke insert, update, delete on public.tournament_wallet_transactions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. tournament_participants — a user may no longer seat / re-seat / update
--    THEMSELVES (that path is join_tournament() / withdraw_from_tournament()).
--    Tournament staff and platform admins keep direct management rights for
--    brackets, seeding, and disqualifications. (P0-4, P0-5)
-- ----------------------------------------------------------------------------
drop policy if exists "Users can join tournaments"         on public.tournament_participants;
drop policy if exists "Users can leave tournaments"        on public.tournament_participants;
drop policy if exists "Users can update own participation"  on public.tournament_participants;
drop policy if exists "Users can see participants"          on public.tournament_participants;
drop policy if exists "Public view participants"            on public.tournament_participants;
drop policy if exists "Admins manage participants"          on public.tournament_participants;

alter table public.tournament_participants enable row level security;

create policy "tp_select_public"
  on public.tournament_participants for select
  using (true);

-- Staff / admin management only. Regular participants have NO write policy, so
-- self-service inserts/updates are denied; they must call the RPCs.
create policy "tp_staff_write"
  on public.tournament_participants for all
  using (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = tournament_participants.tournament_id and s.user_id = auth.uid())
    or exists (select 1 from public.tournaments t
               where t.id = tournament_participants.tournament_id
                 and coalesce(t.created_by, t.organizer_id) = auth.uid())
  )
  with check (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = tournament_participants.tournament_id and s.user_id = auth.uid())
    or exists (select 1 from public.tournaments t
               where t.id = tournament_participants.tournament_id
                 and coalesce(t.created_by, t.organizer_id) = auth.uid())
  );

-- Remove the exploitable +10-PP-per-insert loyalty trigger. Loyalty is
-- reintroduced in Phase 2 with per-user / per-tournament caps and only from
-- inside join_tournament().
drop trigger if exists trg_award_join_points on public.tournament_participants;

-- ----------------------------------------------------------------------------
-- 7. br_game_results — only tournament staff / admins may write. (P0-9)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname='public' and c.relname='br_game_results') then
    execute 'drop policy if exists "bgr_insert" on public.br_game_results';
    execute 'drop policy if exists "bgr_update" on public.br_game_results';
    execute 'drop policy if exists "bgr_read"   on public.br_game_results';
    execute 'alter table public.br_game_results enable row level security';
    execute 'create policy "bgr_read" on public.br_game_results for select using (true)';
    execute $c$create policy "bgr_write_staff" on public.br_game_results for all
      using (
        public.is_platform_admin(auth.uid())
        or exists (select 1 from public.tournament_staff s
                   where s.tournament_id = br_game_results.tournament_id and s.user_id = auth.uid())
      )
      with check (
        public.is_platform_admin(auth.uid())
        or exists (select 1 from public.tournament_staff s
                   where s.tournament_id = br_game_results.tournament_id and s.user_id = auth.uid())
      )$c$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 8. gamercred_scores — system-written only (P0-9). Reads stay public.
-- ----------------------------------------------------------------------------
drop policy if exists "gs_own"    on public.gamercred_scores;
drop policy if exists "gs_select" on public.gamercred_scores;
drop policy if exists "GamerCred scores are public" on public.gamercred_scores;
drop policy if exists "Platform admins manage cred" on public.gamercred_scores;

alter table public.gamercred_scores enable row level security;
create policy "gs_select" on public.gamercred_scores for select using (true);
create policy "gs_admin_write" on public.gamercred_scores for all
  using (public.is_platform_admin(auth.uid()))
  with check (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.gamercred_scores from anon, authenticated;

-- gamercred_events, if present, likewise.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
             where n.nspname='public' and c.relname='gamercred_events') then
    execute 'drop policy if exists "gc_insert" on public.gamercred_events';
    execute 'revoke insert, update, delete on public.gamercred_events from anon, authenticated';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 9. audit_log / audit_logs — never client-writable. (P0-9)
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['audit_log', 'audit_logs'] loop
    if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
               where n.nspname='public' and c.relname=t) then
      execute format('drop policy if exists %I on public.%I',
                     'Authenticated can insert audit', t);
      execute format('drop policy if exists %I on public.%I', 'audit_insert_any', t);
      -- historical unnamed policies vary; revoke the grant regardless.
      execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
      -- keep whatever admin/own SELECT policy already exists; add one if none.
      if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and cmd='SELECT') then
        execute format($c$create policy "%s_select_admin" on public.%I for select
                         using (public.is_platform_admin(auth.uid()))$c$, t, t);
      end if;
    end if;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 10. Backward-compat shims during the frontend transition (Phase 1c).
--     deduct_entry_fee stays executable but is now redundant — join_tournament
--     supersedes it. It will be REVOKEd from authenticated in Phase 2 once no
--     client calls it.
-- ----------------------------------------------------------------------------
comment on function public.deduct_entry_fee(uuid, uuid) is
  'DEPRECATED. Superseded by join_tournament(). Kept executable only until the frontend stops calling it (Phase 1c). Do not add new callers.';
