-- ============================================================================
-- Phase 1c (DB half) — Canonical atomic tournament-join RPC
-- ----------------------------------------------------------------------------
-- Replaces the two divergent client join paths (Tournaments.tsx raw insert,
-- TournamentDetail.tsx deduct_entry_fee + insert) with ONE server-authoritative,
-- atomic, idempotent operation. Closes P0-4 and P0-5.
--
-- Money model note (interim): the entry-fee debit is written to
-- pulsepoints_ledger with ref_type='tournament_entry', ref_id=<tournament>.
-- Per-tournament escrow = sum of those rows. Phase 2 replaces this with a
-- real double-entry account + escrow ledger; join_tournament() is upgraded
-- there. Until platform_flag('paid_registration_enabled') is true, paid joins
-- are refused here regardless of balance.
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000100_phase1_lock_financial_tables.sql.
-- ============================================================================

-- Idempotency ledger for join requests.
create table if not exists public.tournament_join_requests (
  client_request_id uuid        primary key,
  user_id           uuid        not null references public.profiles(id) on delete cascade,
  tournament_id     uuid        not null references public.tournaments(id) on delete cascade,
  result            jsonb       not null,
  created_at        timestamptz not null default now()
);
alter table public.tournament_join_requests enable row level security;
drop policy if exists "tjr_select_own" on public.tournament_join_requests;
create policy "tjr_select_own"
  on public.tournament_join_requests for select
  using (auth.uid() = user_id);
revoke insert, update, delete on public.tournament_join_requests from anon, authenticated;

-- ----------------------------------------------------------------------------
create or replace function public.join_tournament(
  p_tournament_id     uuid,
  p_in_game_username  text default null,
  p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid        uuid := auth.uid();
  v_t          record;
  v_existing   record;
  v_balance    bigint;
  v_fee        integer;
  v_count      integer;
  v_prior      jsonb;
  v_result     jsonb;
  v_reactivated boolean := false;
begin
  if v_uid is null then
    raise exception 'join_tournament: authentication required' using errcode = '42501';
  end if;

  -- 0. Idempotency: replay a completed request verbatim.
  if p_client_request_id is not null then
    select result into v_prior
    from public.tournament_join_requests
    where client_request_id = p_client_request_id;
    if found then
      return v_prior;
    end if;
  end if;

  -- 1. Lock the tournament row for the duration of the txn.
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'join_tournament: tournament not found' using errcode = 'P0002';
  end if;

  -- 2. State / window checks.
  if v_t.status <> 'upcoming' then
    raise exception 'join_tournament: registration is closed (status %)', v_t.status using errcode = 'P0001';
  end if;
  if v_t.registration_closes is not null and now() > v_t.registration_closes then
    raise exception 'join_tournament: registration has closed' using errcode = 'P0001';
  end if;

  -- 3. Eligibility.
  if exists (select 1 from public.profiles where id = v_uid and is_banned) then
    raise exception 'join_tournament: account is not permitted to participate' using errcode = '42501';
  end if;

  -- 4. Fee. Trust the DB, not the caller.
  v_fee := coalesce(v_t.entry_fee, 0);
  if v_fee < 0 then
    raise exception 'join_tournament: invalid entry fee configuration' using errcode = 'P0001';
  end if;
  if v_fee > 0 and not public.platform_flag('paid_registration_enabled') then
    raise exception 'join_tournament: paid entry is temporarily unavailable' using errcode = 'P0001';
  end if;

  -- 5. Already registered?  (row is locked so capacity check below is race-free)
  select * into v_existing
  from public.tournament_participants
  where tournament_id = p_tournament_id and user_id = v_uid
  for update;

  if found and v_existing.status not in ('withdrawn', 'dropped') then
    raise exception 'join_tournament: already registered' using errcode = '23505';
  end if;

  -- 6. Capacity (count only active participants).
  select count(*) into v_count
  from public.tournament_participants
  where tournament_id = p_tournament_id and status not in ('withdrawn', 'dropped');
  if v_count >= coalesce(v_t.max_players, 0) then
    raise exception 'join_tournament: tournament is full' using errcode = 'P0001';
  end if;

  -- 7. Balance check + atomic debit (fee > 0 only).
  if v_fee > 0 then
    select coalesce(sum(delta), 0) into v_balance
    from public.pulsepoints_ledger
    where user_id = v_uid;

    if v_balance < v_fee then
      raise exception 'join_tournament: insufficient PulsePoints (have %, need %)', v_balance, v_fee
        using errcode = 'P0001';
    end if;

    insert into public.pulsepoints_ledger
      (user_id, delta, reason, ref_type, ref_id, balance_after, client_request_id)
    values
      (v_uid, -v_fee, 'Entry fee: ' || v_t.name, 'tournament_entry', p_tournament_id,
       v_balance - v_fee, p_client_request_id);

    insert into public.tournament_wallet_transactions
      (tournament_id, user_id, type, amount, currency, status, ref_type, ref_id)
    values
      (p_tournament_id, v_uid, 'entry_fee', v_fee, 'PulsePoints', 'completed', 'tournament', p_tournament_id);
  end if;

  -- 8. Seat: insert or re-activate.
  if v_existing.id is not null then
    update public.tournament_participants
       set status = 'joined',
           in_game_username = coalesce(p_in_game_username, in_game_username),
           checked_in_at = null,
           joined_at = now()
     where id = v_existing.id;
    v_reactivated := true;
  else
    insert into public.tournament_participants
      (tournament_id, user_id, status, in_game_username)
    values
      (p_tournament_id, v_uid, 'joined', p_in_game_username);
  end if;

  -- 9. Keep the denormalised counter honest.
  update public.tournaments
     set current_players = (
       select count(*) from public.tournament_participants
       where tournament_id = p_tournament_id and status not in ('withdrawn', 'dropped')
     )
   where id = p_tournament_id;

  -- 10. Notify.
  insert into public.notifications (user_id, type, title, body, ref_type, ref_id)
  values (v_uid, 'tournament_join', 'Registered',
          'You are registered for ' || v_t.name
            || case when v_fee > 0 then '. ' || v_fee || ' PP entry fee deducted.' else '.' end,
          'tournament', p_tournament_id);

  v_result := jsonb_build_object(
    'success', true,
    'tournament_id', p_tournament_id,
    'reactivated', v_reactivated,
    'fee_charged', v_fee,
    'status', 'joined'
  );

  -- 11. Record idempotency outcome.
  if p_client_request_id is not null then
    insert into public.tournament_join_requests (client_request_id, user_id, tournament_id, result)
    values (p_client_request_id, v_uid, p_tournament_id, v_result)
    on conflict (client_request_id) do nothing;
  end if;

  return v_result;
end;
$$;

revoke all on function public.join_tournament(uuid, text, uuid) from public;
grant execute on function public.join_tournament(uuid, text, uuid) to authenticated;

comment on function public.join_tournament(uuid, text, uuid) is
  'Canonical atomic tournament join. Locks the tournament row, validates state/window/eligibility/capacity, charges the entry fee from pulsepoints_ledger exactly once, seats the participant, and is idempotent on p_client_request_id. Supersedes deduct_entry_fee + direct participant insert.';
