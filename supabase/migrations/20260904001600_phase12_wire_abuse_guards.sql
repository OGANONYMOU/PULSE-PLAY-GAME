-- ============================================================================
-- Phase 12 — wire the Phase-7 abuse guards into the remaining money RPCs (B7)
-- ----------------------------------------------------------------------------
-- rate_limit_check() / require_verified_email() were authored in
-- 20260904000800 and wired into join_tournament in 20260904000900. This file
-- closes B7 by adding them to request_payout, fund_tournament, settle_tournament
-- and (via a trigger) direct dispute creation. Each function body below is a
-- faithful reproduction of its current definition with ONLY the guard lines
-- added — no other behaviour change.
--
-- AUTHORED, NOT APPLIED. Apply after 20260904001500.
-- ============================================================================

-- ── request_payout: + payout rate limit + verified email ───────────────────
create or replace function public.request_payout(
  p_pp_amount     bigint,
  p_bank_code     text,
  p_account_last4 text
)
returns public.payout_requests
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_cfg   jsonb;
  v_bal   bigint;
  v_kobo  bigint;
  v_today bigint;
  v_cnt   int;
  v_kyc   public.kyc_state;
  v_txn   public.ledger_transactions;
  v_row   public.payout_requests;
begin
  if v_uid is null then raise exception 'auth required' using errcode = '42501'; end if;
  if not public.platform_flag('pp_redemption_enabled') then
    raise exception 'redemption is temporarily unavailable' using errcode = 'P0001';
  end if;

  -- B7 guards
  perform public.rate_limit_check('payout', 5, interval '1 hour');
  perform public.require_verified_email(v_uid);

  select value into v_cfg from public.platform_settings where key = 'payout';
  if p_pp_amount < (v_cfg->>'min_pp')::bigint then
    raise exception 'below minimum redemption (% PP)', (v_cfg->>'min_pp') using errcode = 'P0001';
  end if;

  if public.platform_flag('kyc_required_for_payout') then
    select state into v_kyc from public.kyc_status where user_id = v_uid;
    if coalesce(v_kyc, 'not_started') <> 'verified' then
      raise exception 'identity verification required before redemption' using errcode = 'P0001';
    end if;
  end if;

  perform 1 from public.profiles where id = v_uid for update;

  select public.user_spendable_balance(v_uid) into v_bal;
  if v_bal < p_pp_amount then
    raise exception 'insufficient balance (have %, requested %)', v_bal, p_pp_amount using errcode = 'P0001';
  end if;

  select coalesce(sum(pp_amount),0), count(*) into v_today, v_cnt
  from public.payout_requests
  where user_id = v_uid and created_at > now() - interval '24 hours'
    and state not in ('failed','rejected','reversed');
  if v_today + p_pp_amount > (v_cfg->>'max_pp_per_day')::bigint then
    raise exception 'daily redemption limit exceeded' using errcode = 'P0001';
  end if;
  if v_cnt + 1 > (v_cfg->>'max_requests_per_day')::int then
    raise exception 'daily redemption request count exceeded' using errcode = 'P0001';
  end if;

  v_kobo := p_pp_amount * (v_cfg->>'kobo_per_pp')::bigint;

  v_txn := public.post_ledger_transaction(
    'withdrawal_reserve',
    'payout_reserve:' || v_uid || ':' || extract(epoch from now())::bigint,
    jsonb_build_array(
      jsonb_build_object('account_id', public.get_or_create_user_account(v_uid,'user_available'),
                         'direction','debit','amount_minor', p_pp_amount),
      jsonb_build_object('account_id', public.get_or_create_user_account(v_uid,'user_pending'),
                         'direction','credit','amount_minor', p_pp_amount)
    ),
    null, v_uid, '{}'::jsonb
  );

  insert into public.payout_requests
    (user_id, state, pp_amount, amount_kobo, bank_code, account_number, reserve_txn_id)
  values
    (v_uid, 'validation_pending', p_pp_amount, v_kobo, p_bank_code, right(p_account_last4, 4), v_txn.id)
  returning * into v_row;

  return v_row;
end $$;

revoke all on function public.request_payout(bigint, text, text) from public;
grant execute on function public.request_payout(bigint, text, text) to authenticated;

-- ── fund_tournament: + create-tournament rate limit + verified email ───────
create or replace function public.fund_tournament(p_tournament_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_t record; v_uid uuid := auth.uid(); v_need bigint; v_bal bigint;
begin
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'not found'; end if;
  if coalesce(v_t.created_by, v_t.organizer_id) is distinct from v_uid and not public.is_platform_admin(v_uid) then
    raise exception 'only the organizer may fund' using errcode = '42501';
  end if;

  -- B7 guards
  perform public.rate_limit_check('fund_tournament', 15, interval '1 hour');
  perform public.require_verified_email(v_uid);

  if v_t.funding_model = 'entry_fee' then
    perform public.advance_tournament_financial_state(p_tournament_id, 'funding_pending');
    perform public.advance_tournament_financial_state(p_tournament_id, 'funded');
    return jsonb_build_object('funded', true, 'amount', 0);
  end if;

  v_need := coalesce(v_t.prize_amount,0) + floor(coalesce(v_t.prize_amount,0) * v_t.platform_fee_bps / 10000.0)::bigint;
  if v_need <= 0 then raise exception 'prize_amount must be > 0 for organizer funding'; end if;

  perform public.advance_tournament_financial_state(p_tournament_id, 'funding_pending');

  if public.platform_flag('use_double_entry') then
    select public.user_spendable_balance(v_uid) into v_bal;
    if v_bal < v_need then raise exception 'insufficient balance to fund prize (need %, have %)', v_need, v_bal; end if;
    perform public.post_ledger_transaction(
      'organizer_funding',
      'fund:' || p_tournament_id,
      jsonb_build_array(
        jsonb_build_object('account_id', public.get_or_create_user_account(v_uid,'user_available'),
                           'direction','debit','amount_minor', v_need),
        jsonb_build_object('account_id', public.get_tournament_escrow(p_tournament_id),
                           'direction','credit','amount_minor', v_need)
      ),
      'tournament:' || p_tournament_id, v_uid, jsonb_build_object('prize_amount', v_t.prize_amount)
    );
  end if;

  perform public.advance_tournament_financial_state(p_tournament_id, 'funded');
  return jsonb_build_object('funded', true, 'amount', v_need);
end $$;

revoke all on function public.fund_tournament(uuid) from public;
grant execute on function public.fund_tournament(uuid) to authenticated;

-- ── settle_tournament: + rate limit (already authz-gated) ──────────────────
create or replace function public.settle_tournament(
  p_tournament_id uuid, p_idempotency_key text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_t record;
  v_escrow uuid;
  v_escrow_bal bigint;
  v_fee bigint;
  v_pool bigint;
  v_leg jsonb;
  v_legs jsonb := '[]'::jsonb;
  v_winner uuid;
  v_place int;
  v_bps int;
  v_amt bigint;
  v_paid jsonb := '[]'::jsonb;
  v_alloc bigint := 0;
  v_present jsonb := '[]'::jsonb;
  v_present_bps int := 0;
begin
  if p_idempotency_key is null or length(p_idempotency_key) = 0 then
    raise exception 'settle_tournament: idempotency_key required' using errcode = 'P0001';
  end if;
  if not public.platform_flag('real_money_enabled') or not public.platform_flag('use_double_entry') then
    raise exception 'settlement is not enabled' using errcode = 'P0001';
  end if;

  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'not found'; end if;

  if not (
    public.is_platform_admin(auth.uid())
    or coalesce(v_t.created_by, v_t.organizer_id) = auth.uid()
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = p_tournament_id and s.user_id = auth.uid()
                 and s.role in ('host','manager'))
  ) then
    raise exception 'settle_tournament: not authorized for this tournament' using errcode = '42501';
  end if;

  -- B7 guard (defends a compromised organizer/admin session)
  perform public.rate_limit_check('settle', 30, interval '1 hour');

  if v_t.financial_state = 'settled' then
    return jsonb_build_object('settled', true, 'note', 'already settled');
  end if;
  if v_t.financial_state <> 'settlement_pending' then
    raise exception 'tournament not in settlement_pending (is %)', v_t.financial_state using errcode = 'P0001';
  end if;
  if exists (select 1 from public.disputes d
             where d.tournament_id = p_tournament_id and d.status not in ('resolved','rejected','closed')) then
    raise exception 'open disputes block settlement' using errcode = 'P0001';
  end if;

  v_escrow := public.get_tournament_escrow(p_tournament_id);
  select balance_minor into v_escrow_bal from public.ledger_account_balances where account_id = v_escrow;
  if coalesce(v_escrow_bal,0) <= 0 then raise exception 'escrow is empty'; end if;

  v_fee  := floor(v_escrow_bal * v_t.platform_fee_bps / 10000.0)::bigint;
  v_pool := v_escrow_bal - v_fee;

  for v_leg in select * from jsonb_array_elements(coalesce(v_t.prize_distribution, '[]'::jsonb))
  loop
    v_place := (v_leg->>'place')::int;
    v_bps   := (v_leg->>'bps')::int;
    select user_id into v_winner
      from public.leaderboard_entries
      where tournament_id = p_tournament_id and placement = v_place
      limit 1;
    if v_winner is not null and v_bps > 0 then
      v_present := v_present || jsonb_build_object('place', v_place, 'bps', v_bps, 'winner', v_winner);
      v_present_bps := v_present_bps + v_bps;
    end if;
  end loop;

  if v_present_bps = 0 then
    raise exception 'settle_tournament: no eligible finishers for the prize distribution — use refund_tournament'
      using errcode = 'P0001';
  end if;

  if v_fee > 0 then
    v_legs := v_legs
      || jsonb_build_object('account_id', v_escrow, 'direction','debit','amount_minor', v_fee)
      || jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='platform_fee'),
                            'direction','credit','amount_minor', v_fee);
    v_alloc := v_alloc + v_fee;
  end if;

  for v_leg in select * from jsonb_array_elements(v_present)
  loop
    v_place  := (v_leg->>'place')::int;
    v_bps    := (v_leg->>'bps')::int;
    v_winner := (v_leg->>'winner')::uuid;
    v_amt    := floor(v_pool::numeric * v_bps / v_present_bps)::bigint;
    if v_amt <= 0 then continue; end if;

    v_legs := v_legs
      || jsonb_build_object('account_id', v_escrow, 'direction','debit','amount_minor', v_amt)
      || jsonb_build_object('account_id', public.get_or_create_user_account(v_winner,'user_available'),
                            'direction','credit','amount_minor', v_amt);
    v_alloc := v_alloc + v_amt;
    v_paid := v_paid || jsonb_build_object('place', v_place, 'user_id', v_winner, 'amount', v_amt);
  end loop;

  if v_escrow_bal - v_alloc > 0 then
    v_legs := v_legs
      || jsonb_build_object('account_id', v_escrow, 'direction','debit','amount_minor', v_escrow_bal - v_alloc)
      || jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='platform_revenue'),
                            'direction','credit','amount_minor', v_escrow_bal - v_alloc);
  end if;

  perform public.post_ledger_transaction(
    'settle', p_idempotency_key, v_legs,
    'tournament:' || p_tournament_id || ':settle', auth.uid(),
    jsonb_build_object('escrow', v_escrow_bal, 'fee', v_fee, 'payouts', v_paid)
  );

  perform public.advance_tournament_financial_state(p_tournament_id, 'settled');
  update public.tournaments set settled_at = now() where id = p_tournament_id;

  insert into public.outbox_events (topic, payload)
  select 'tournament.settled',
         jsonb_build_object('tournament_id', p_tournament_id, 'payouts', v_paid)
  where exists (select 1 from information_schema.tables
               where table_schema='public' and table_name='outbox_events');

  return jsonb_build_object('settled', true, 'escrow', v_escrow_bal, 'platform_fee', v_fee, 'payouts', v_paid);
end $$;

revoke all on function public.settle_tournament(uuid, text) from public;
grant execute on function public.settle_tournament(uuid, text) to authenticated;

-- ── disputes: rate-limit direct creation via a BEFORE INSERT trigger ──────
-- disputes are inserted directly by the client (RLS: auth.uid() = opened_by),
-- so a trigger is the least invasive place to add the guard.
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = 'disputes') then

    execute $fn$
      create or replace function public.disputes_rate_limit()
      returns trigger language plpgsql
      security definer set search_path = pg_catalog, public, pg_temp
      as $body$
      begin
        perform public.rate_limit_check('dispute', 10, interval '1 hour',
                                        coalesce(new.opened_by, new.initiator_id)::text);
        return new;
      end $body$;
    $fn$;

    execute 'drop trigger if exists trg_disputes_rate_limit on public.disputes';
    execute 'create trigger trg_disputes_rate_limit before insert on public.disputes
             for each row execute function public.disputes_rate_limit()';
  end if;
end $$;

-- ── B14: tournament_participants — staff cannot re-instate a withdrawn/dropped
-- participant via a direct UPDATE (that would put a paid entrant back in without
-- re-charging). Re-joining must go through join_tournament(). Platform admins
-- may still override for support.
create or replace function public.tp_block_reinstate()
returns trigger language plpgsql
security definer set search_path = pg_catalog, public, pg_temp
as $$
begin
  -- join_tournament() sets this txn-local flag right before its own
  -- re-activation UPDATE; every other path (direct staff UPDATE) does not.
  if current_setting('pulseplay.tp_reinstate_ok', true) = 'on' then
    return new;
  end if;
  if old.status in ('withdrawn', 'dropped')
     and new.status not in ('withdrawn', 'dropped')
     and not public.is_platform_admin(auth.uid())
  then
    raise exception 'tournament_participants: a withdrawn/dropped entrant must re-join via join_tournament()'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_tp_block_reinstate on public.tournament_participants;
create trigger trg_tp_block_reinstate
  before update of status on public.tournament_participants
  for each row execute function public.tp_block_reinstate();
