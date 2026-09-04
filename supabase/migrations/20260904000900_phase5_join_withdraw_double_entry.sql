-- ============================================================================
-- Phase 5 (cont.) — wire join / withdraw to the double-entry ledger + escrow
-- ----------------------------------------------------------------------------
-- FIXES a real gap in the earlier phases: with use_double_entry = true,
-- join_tournament() still debited the FLAT pulsepoints_ledger and never funded
-- tournament_escrow, so settle_tournament() would always find an empty escrow.
--
-- This redefinition branches on platform_flag('use_double_entry'):
--   * OFF  -> legacy flat pulsepoints_ledger behaviour (unchanged)
--   * ON   -> entry_fee_debit (user_available -> tournament_escrow) via
--             post_ledger_transaction(); refunds post entry_fee_refund.
--
-- Also folds in the Phase 7 guards (rate_limit_check + require_verified_email
-- for paid joins), which the Phase 7 migration deliberately left un-wired.
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000800_phase7_auth_abuse.sql.
-- ============================================================================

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
  v_uid         uuid := auth.uid();
  v_t           record;
  v_existing    record;
  v_balance     bigint;
  v_fee         integer;
  v_count       integer;
  v_prior       jsonb;
  v_result      jsonb;
  v_reactivated boolean := false;
  v_double      boolean := coalesce(public.platform_flag('use_double_entry'), false);
begin
  if v_uid is null then
    raise exception 'join_tournament: authentication required' using errcode = '42501';
  end if;

  perform public.rate_limit_check('join', 20, interval '1 minute');

  -- 0. Idempotency: replay a completed request verbatim.
  if p_client_request_id is not null then
    select result into v_prior from public.tournament_join_requests
    where client_request_id = p_client_request_id;
    if found then return v_prior; end if;
  end if;

  -- 1. Lock the tournament row.
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'join_tournament: tournament not found' using errcode = 'P0002'; end if;

  -- 2. State / window.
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

  -- 4. Fee (from the DB, never the caller).
  v_fee := coalesce(v_t.entry_fee, 0);
  if v_fee < 0 then raise exception 'join_tournament: invalid entry fee' using errcode = 'P0001'; end if;
  if v_fee > 0 then
    if not public.platform_flag('paid_registration_enabled') then
      raise exception 'join_tournament: paid entry is temporarily unavailable' using errcode = 'P0001';
    end if;
    if p_client_request_id is null then
      raise exception 'join_tournament: client_request_id is required for paid entry' using errcode = 'P0001';
    end if;
    perform public.require_verified_email(v_uid);
    -- organizer may not self-enter a paid event unless explicitly allowed
    if coalesce(v_t.created_by, v_t.organizer_id) = v_uid
       and not coalesce(v_t.allow_organizer_entry, false) then
      raise exception 'join_tournament: the organizer cannot enter their own paid tournament' using errcode = 'P0001';
    end if;
  end if;

  -- 5. Already registered? (row locked)
  select * into v_existing from public.tournament_participants
  where tournament_id = p_tournament_id and user_id = v_uid for update;
  if found and v_existing.status not in ('withdrawn','dropped') then
    raise exception 'join_tournament: already registered' using errcode = '23505';
  end if;

  -- 6. Capacity.
  select count(*) into v_count from public.tournament_participants
  where tournament_id = p_tournament_id and status not in ('withdrawn','dropped');
  if v_count >= coalesce(v_t.max_players, 0) then
    raise exception 'join_tournament: tournament is full' using errcode = 'P0001';
  end if;

  -- 7. Charge the entry fee, exactly once, atomically.
  if v_fee > 0 then
    -- Lock the joining user's row so two concurrent paid joins into DIFFERENT
    -- tournaments cannot both pass the balance check and both debit.
    perform 1 from public.profiles where id = v_uid for update;

    if v_double then
      if public.user_spendable_balance(v_uid) < v_fee then
        raise exception 'join_tournament: insufficient PulsePoints' using errcode = 'P0001';
      end if;
      perform public.post_ledger_transaction(
        'entry_fee_debit',
        'entry:' || p_client_request_id,                 -- idempotent per join attempt
        jsonb_build_array(
          jsonb_build_object('account_id', public.get_or_create_user_account(v_uid,'user_available'),
                             'direction','debit','amount_minor', v_fee),
          jsonb_build_object('account_id', public.get_tournament_escrow(p_tournament_id),
                             'direction','credit','amount_minor', v_fee)
        ),
        null, v_uid,
        jsonb_build_object('tournament_id', p_tournament_id)
      );
    else
      select coalesce(sum(delta),0) into v_balance from public.pulsepoints_ledger where user_id = v_uid;
      if v_balance < v_fee then
        raise exception 'join_tournament: insufficient PulsePoints (have %, need %)', v_balance, v_fee
          using errcode = 'P0001';
      end if;
      insert into public.pulsepoints_ledger
        (user_id, delta, reason, ref_type, ref_id, balance_after, client_request_id)
      values
        (v_uid, -v_fee, 'Entry fee: ' || v_t.name, 'tournament_entry', p_tournament_id,
         v_balance - v_fee, p_client_request_id);
    end if;

    insert into public.tournament_wallet_transactions
      (tournament_id, user_id, type, amount, currency, status, ref_type, ref_id)
    values
      (p_tournament_id, v_uid, 'entry_fee', v_fee, 'PulsePoints', 'completed', 'tournament', p_tournament_id);
  end if;

  -- 8. Seat / re-activate.
  if v_existing.id is not null then
    -- authorise the reinstate guard (trg_tp_block_reinstate) for this txn only
    perform set_config('pulseplay.tp_reinstate_ok', 'on', true);
    update public.tournament_participants
       set status = 'joined',
           in_game_username = coalesce(p_in_game_username, in_game_username),
           checked_in_at = null, joined_at = now()
     where id = v_existing.id;
    perform set_config('pulseplay.tp_reinstate_ok', 'off', true);
    v_reactivated := true;
  else
    insert into public.tournament_participants (tournament_id, user_id, status, in_game_username)
    values (p_tournament_id, v_uid, 'joined', p_in_game_username);
  end if;

  -- 9. Denormalised counter.
  update public.tournaments
     set current_players = (select count(*) from public.tournament_participants
                            where tournament_id = p_tournament_id and status not in ('withdrawn','dropped'))
   where id = p_tournament_id;

  -- 10. Notify.
  insert into public.notifications (user_id, type, title, body, ref_type, ref_id)
  values (v_uid, 'tournament_join', 'Registered',
          'You are registered for ' || v_t.name
            || case when v_fee > 0 then '. ' || v_fee || ' PP entry fee deducted.' else '.' end,
          'tournament', p_tournament_id);

  v_result := jsonb_build_object(
    'success', true, 'tournament_id', p_tournament_id,
    'reactivated', v_reactivated, 'fee_charged', v_fee, 'status', 'joined');

  if p_client_request_id is not null then
    insert into public.tournament_join_requests (client_request_id, user_id, tournament_id, result)
    values (p_client_request_id, v_uid, p_tournament_id, v_result)
    on conflict (client_request_id) do nothing;
  end if;

  return v_result;
end $$;

revoke all on function public.join_tournament(uuid, text, uuid) from public;
grant execute on function public.join_tournament(uuid, text, uuid) to authenticated;

-- ── withdraw_from_tournament: search_path + double-entry refund ─────────────
create or replace function public.withdraw_from_tournament(p_tournament_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_t      record;
  v_part   record;
  v_double boolean := coalesce(public.platform_flag('use_double_entry'), false);
  v_bal    bigint;
begin
  if v_uid is null then raise exception 'auth required' using errcode = '42501'; end if;

  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournament not found' using errcode = 'P0002'; end if;
  if v_t.status = 'ongoing'   then raise exception 'Cannot withdraw: tournament has already started'; end if;
  if v_t.status = 'completed' then raise exception 'Cannot withdraw: tournament is already completed'; end if;
  if v_t.status = 'cancelled' then raise exception 'Tournament is cancelled'; end if;

  select * into v_part from public.tournament_participants
  where tournament_id = p_tournament_id and user_id = v_uid for update;
  if not found then raise exception 'Registration not found'; end if;
  if v_part.status in ('withdrawn','dropped') then
    raise exception 'You have already withdrawn from this tournament';
  end if;

  update public.tournament_participants set status = 'withdrawn'
  where id = v_part.id;

  update public.tournaments
     set current_players = greatest(0, (select count(*) from public.tournament_participants
                                        where tournament_id = p_tournament_id and status not in ('withdrawn','dropped')))
   where id = p_tournament_id;

  if coalesce(v_t.entry_fee,0) > 0 then
    if v_double then
      perform public.post_ledger_transaction(
        'entry_fee_refund',
        'withdraw_refund:' || v_part.id || ':' || extract(epoch from now())::bigint,
        jsonb_build_array(
          jsonb_build_object('account_id', public.get_tournament_escrow(p_tournament_id),
                             'direction','debit','amount_minor', v_t.entry_fee),
          jsonb_build_object('account_id', public.get_or_create_user_account(v_uid,'user_available'),
                             'direction','credit','amount_minor', v_t.entry_fee)
        ),
        null, v_uid, jsonb_build_object('tournament_id', p_tournament_id, 'reason','withdrawal')
      );
    else
      select coalesce(sum(delta),0) into v_bal from public.pulsepoints_ledger where user_id = v_uid;
      insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after)
      values (v_uid, v_t.entry_fee, 'Refund: withdrew from ' || v_t.name,
              'tournament_refund', p_tournament_id, v_bal + v_t.entry_fee);
    end if;

    insert into public.tournament_wallet_transactions (tournament_id, user_id, type, amount, currency, status)
    values (p_tournament_id, v_uid, 'refund', v_t.entry_fee, 'PulsePoints', 'completed');
  end if;

  insert into public.notifications (user_id, type, title, body, ref_type, ref_id)
  values (v_uid, 'info', 'Withdrawal confirmed',
          'You have withdrawn from ' || v_t.name
            || case when coalesce(v_t.entry_fee,0) > 0
                    then '. ' || v_t.entry_fee || ' PP entry fee refunded.' else '.' end,
          'tournament', p_tournament_id);

  return jsonb_build_object('success', true, 'refunded', coalesce(v_t.entry_fee,0) > 0, 'amount', coalesce(v_t.entry_fee,0));
end $$;

revoke all on function public.withdraw_from_tournament(uuid) from public;
grant execute on function public.withdraw_from_tournament(uuid) to authenticated;
