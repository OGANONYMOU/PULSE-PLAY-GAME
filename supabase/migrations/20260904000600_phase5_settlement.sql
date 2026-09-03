-- ============================================================================
-- Phase 5 — Tournament funding, settlement, refunds
-- ----------------------------------------------------------------------------
-- Implements docs/architecture/tournament-economy.md §2-4. All value moves via
-- post_ledger_transaction(). No typed prize amounts at settlement — payouts are
-- escrow_balance × prize_distribution bps.
--
-- Gated by platform_flag('real_money_enabled') AND ('use_double_entry').
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000450_phase4_payout_rpcs.sql.
-- ============================================================================

do $$ begin
  create type public.tournament_financial_state as enum (
    'draft','funding_pending','funded','registration_open','locked',
    'settlement_pending','settled','cancelled','refund_pending','refunded'
  );
exception when duplicate_object then null; end $$;

alter table public.tournaments
  add column if not exists financial_state public.tournament_financial_state not null default 'draft',
  add column if not exists funding_model    text not null default 'organizer'
    check (funding_model in ('organizer','entry_fee','hybrid')),
  add column if not exists platform_fee_bps int not null default 1000 check (platform_fee_bps between 0 and 3000),
  add column if not exists min_participants int not null default 4 check (min_participants >= 2),
  add column if not exists prize_distribution jsonb not null default
    '[{"place":1,"bps":7000},{"place":2,"bps":2000},{"place":3,"bps":1000}]'::jsonb,
  add column if not exists allow_organizer_entry boolean not null default false,
  add column if not exists settled_at timestamptz null,
  add column if not exists result_dispute_window interval not null default interval '48 hours';

-- only advance_tournament_financial_state() may write financial_state
create or replace function public.tf_state_guard()
returns trigger language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.financial_state is distinct from old.financial_state
     and current_setting('pulseplay.allow_fs_write', true) is distinct from 'on' then
    raise exception 'financial_state may only change via advance_tournament_financial_state()'
      using errcode = '0A000';
  end if;
  return new;
end $$;
drop trigger if exists trg_tf_state_guard on public.tournaments;
create trigger trg_tf_state_guard before update on public.tournaments
  for each row execute function public.tf_state_guard();

create or replace function public.advance_tournament_financial_state(
  p_tournament_id uuid, p_to public.tournament_financial_state
)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_from public.tournament_financial_state;
  v_ok boolean := false;
begin
  select financial_state into v_from from public.tournaments where id = p_tournament_id for update;
  -- allowed transitions
  v_ok := (v_from, p_to) in (
    ('draft','funding_pending'),('funding_pending','funded'),('funding_pending','cancelled'),
    ('funded','registration_open'),('registration_open','locked'),('registration_open','cancelled'),
    ('locked','settlement_pending'),('locked','cancelled'),
    ('settlement_pending','settled'),
    ('registration_open','refund_pending'),('locked','refund_pending'),('funded','refund_pending'),
    ('cancelled','refund_pending'),('refund_pending','refunded')
  );
  if not v_ok then
    raise exception 'illegal financial_state transition % -> %', v_from, p_to using errcode = 'P0001';
  end if;
  perform set_config('pulseplay.allow_fs_write','on', true);
  update public.tournaments set financial_state = p_to where id = p_tournament_id;
  perform set_config('pulseplay.allow_fs_write','off', true);
end $$;

-- ── fund_tournament (organizer / hybrid) ───────────────────────────────────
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

-- ── settle_tournament ─────────────────────────────────────────────────────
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
  v_present jsonb := '[]'::jsonb;   -- [{place,bps,winner}]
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

  -- Authorization: platform admin, or the tournament's organizer/host staff.
  if not (
    public.is_platform_admin(auth.uid())
    or coalesce(v_t.created_by, v_t.organizer_id) = auth.uid()
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = p_tournament_id and s.user_id = auth.uid()
                 and s.role in ('host','manager'))
  ) then
    raise exception 'settle_tournament: not authorized for this tournament' using errcode = '42501';
  end if;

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

  -- Pass 1: which distribution places actually have a finisher?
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

  -- No eligible finisher at all: do not sweep the whole pool to the platform.
  -- Send it to refund and let refund_tournament return entry fees.
  if v_present_bps = 0 then
    raise exception 'settle_tournament: no eligible finishers for the prize distribution — use refund_tournament'
      using errcode = 'P0001';
  end if;

  -- platform fee leg
  if v_fee > 0 then
    v_legs := v_legs
      || jsonb_build_object('account_id', v_escrow, 'direction','debit','amount_minor', v_fee)
      || jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='platform_fee'),
                            'direction','credit','amount_minor', v_fee);
    v_alloc := v_alloc + v_fee;
  end if;

  -- Pass 2: allocate the pool across PRESENT places, re-normalised so a missing
  -- 3rd place (say) redistributes to the players who did finish, not the house.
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

  -- rounding dust -> platform_revenue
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

-- ── refund_tournament ─────────────────────────────────────────────────────
create or replace function public.refund_tournament(
  p_tournament_id uuid, p_reason text, p_idempotency_key text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_t record; v_escrow uuid; v_p record; v_refunded int := 0; v_bal bigint;
begin
  if not public.is_platform_admin(auth.uid()) then
    raise exception 'admin required' using errcode = '42501';
  end if;
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'not found'; end if;

  if v_t.financial_state not in ('refund_pending') then
    perform public.advance_tournament_financial_state(p_tournament_id, 'refund_pending');
  end if;
  v_escrow := public.get_tournament_escrow(p_tournament_id);

  if public.platform_flag('use_double_entry') then
    for v_p in
      select tp.user_id
      from public.tournament_participants tp
      where tp.tournament_id = p_tournament_id
        and tp.status not in ('withdrawn')      -- withdrawers were already refunded
    loop
      -- idempotent per (tournament, user) via kind/reference unique
      begin
        perform public.post_ledger_transaction(
          'entry_fee_refund',
          'refund:' || p_tournament_id || ':' || v_p.user_id,
          jsonb_build_array(
            jsonb_build_object('account_id', v_escrow, 'direction','debit',
                               'amount_minor', coalesce(v_t.entry_fee,0)),
            jsonb_build_object('account_id', public.get_or_create_user_account(v_p.user_id,'user_available'),
                               'direction','credit','amount_minor', coalesce(v_t.entry_fee,0))
          ),
          'tournament:' || p_tournament_id || ':refund:' || v_p.user_id, auth.uid(),
          jsonb_build_object('reason', p_reason)
        );
        v_refunded := v_refunded + 1;
      exception when unique_violation then null;  -- already refunded
      end;
    end loop;

    -- organizer funding return (remaining escrow)
    select balance_minor into v_bal from public.ledger_account_balances where account_id = v_escrow;
    if coalesce(v_bal,0) > 0 and v_t.funding_model <> 'entry_fee' then
      perform public.post_ledger_transaction(
        'organizer_funding_return',
        'fund_return:' || p_tournament_id,
        jsonb_build_array(
          jsonb_build_object('account_id', v_escrow, 'direction','debit','amount_minor', v_bal),
          jsonb_build_object('account_id', public.get_or_create_user_account(
                               coalesce(v_t.created_by, v_t.organizer_id),'user_available'),
                             'direction','credit','amount_minor', v_bal)
        ),
        'tournament:' || p_tournament_id || ':fund_return', auth.uid(), '{}'::jsonb
      );
    end if;
  end if;

  select balance_minor into v_bal from public.ledger_account_balances where account_id = v_escrow;
  if coalesce(v_bal,0) = 0 then
    perform public.advance_tournament_financial_state(p_tournament_id, 'refunded');
  end if;

  return jsonb_build_object('refunded_participants', v_refunded, 'escrow_remaining', coalesce(v_bal,0));
end $$;

revoke all on function public.advance_tournament_financial_state(uuid, public.tournament_financial_state) from public;
revoke all on function public.fund_tournament(uuid) from public;
revoke all on function public.settle_tournament(uuid, text) from public;
revoke all on function public.refund_tournament(uuid, text, text) from public;
grant execute on function public.fund_tournament(uuid) to authenticated;
grant execute on function public.settle_tournament(uuid, text) to authenticated;  -- body enforces: platform admin OR tournament organizer/host/manager staff
grant execute on function public.refund_tournament(uuid, text, text) to authenticated;
grant execute on function public.advance_tournament_financial_state(uuid, public.tournament_financial_state) to service_role;
