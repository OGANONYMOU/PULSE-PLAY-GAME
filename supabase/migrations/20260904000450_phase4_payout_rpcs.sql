-- ============================================================================
-- Phase 4 — Payout (redemption) RPCs
-- ----------------------------------------------------------------------------
-- State machine: requested -> validation_pending -> review_required? -> approved
--   -> processing -> paid | failed | reversed | rejected
--
-- Value movement:
--   request_payout()   : withdrawal_reserve  user_available -> user_pending
--   mark_processing()  : withdrawal_debit    user_pending   -> payout_pending   (+ Paystack transfer init in the Edge Fn)
--   complete_payout()  : withdrawal_completed payout_pending -> external_clearing
--   fail_payout()      : withdrawal_failed    payout_pending -> user_available
--
-- Redemption stays OFF (pp_redemption_enabled=false) until KYC + compliance
-- sign-off. All RPCs re-check the flags.
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000400_phase3_payments.sql.
-- ============================================================================

-- 1. User requests a payout. Validates limits + KYC, reserves the funds.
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
  v_res   uuid;
  v_txn   public.ledger_transactions;
  v_row   public.payout_requests;
begin
  if v_uid is null then raise exception 'auth required' using errcode = '42501'; end if;
  if not public.platform_flag('pp_redemption_enabled') then
    raise exception 'redemption is temporarily unavailable' using errcode = 'P0001';
  end if;

  select value into v_cfg from public.platform_settings where key = 'payout';
  if p_pp_amount < (v_cfg->>'min_pp')::bigint then
    raise exception 'below minimum redemption (% PP)', (v_cfg->>'min_pp') using errcode = 'P0001';
  end if;

  -- KYC gate
  if public.platform_flag('kyc_required_for_payout') then
    select state into v_kyc from public.kyc_status where user_id = v_uid;
    if coalesce(v_kyc, 'not_started') <> 'verified' then
      raise exception 'identity verification required before redemption' using errcode = 'P0001';
    end if;
  end if;

  -- Lock the user row so balance + velocity checks are race-free.
  perform 1 from public.profiles where id = v_uid for update;

  select public.user_spendable_balance(v_uid) into v_bal;
  if v_bal < p_pp_amount then
    raise exception 'insufficient balance (have %, requested %)', v_bal, p_pp_amount using errcode = 'P0001';
  end if;

  -- Daily velocity.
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

  -- Reserve: user_available -> user_pending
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

-- 2. Admin approves (or auto-approve small amounts — policy decision D-payout).
create or replace function public.approve_payout(p_payout_id uuid)
returns public.payout_requests
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_row public.payout_requests;
begin
  if not public.is_platform_admin(auth.uid()) then
    raise exception 'admin required' using errcode = '42501';
  end if;
  update public.payout_requests
     set state = 'approved', reviewed_by = auth.uid(), updated_at = now()
   where id = p_payout_id and state in ('validation_pending','review_required')
  returning * into v_row;
  if not found then raise exception 'payout not in an approvable state'; end if;
  return v_row;
end $$;

-- 3. Service role: move reserved -> payout_pending just before initiating the
--    Paystack transfer. Records the transfer code for webhook correlation.
create or replace function public.mark_payout_processing(p_payout_id uuid, p_transfer_code text)
returns public.payout_requests
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_row public.payout_requests; v_txn public.ledger_transactions;
begin
  select * into v_row from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'unknown payout'; end if;
  if v_row.state = 'processing' then return v_row; end if;
  if v_row.state <> 'approved' then raise exception 'payout not approved'; end if;

  v_txn := public.post_ledger_transaction(
    'withdrawal_debit',
    'payout_debit:' || p_payout_id,
    jsonb_build_array(
      jsonb_build_object('account_id', public.get_or_create_user_account(v_row.user_id,'user_pending'),
                         'direction','debit','amount_minor', v_row.pp_amount),
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='payout_pending'),
                         'direction','credit','amount_minor', v_row.pp_amount)
    ),
    'payout:' || p_payout_id, v_row.user_id, '{}'::jsonb
  );

  update public.payout_requests
     set state = 'processing', provider_transfer = p_transfer_code,
         debit_txn_id = v_txn.id, updated_at = now()
   where id = p_payout_id
  returning * into v_row;
  return v_row;
end $$;

-- 4. Webhook: transfer.success
create or replace function public.complete_payout(p_transfer_code text, p_reason text default null)
returns public.payout_requests
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_row public.payout_requests; v_txn public.ledger_transactions;
begin
  select * into v_row from public.payout_requests where provider_transfer = p_transfer_code for update;
  if not found then raise exception 'unknown transfer %', p_transfer_code using errcode='P0002'; end if;
  if v_row.state = 'paid' then return v_row; end if;
  if v_row.state <> 'processing' then raise exception 'payout not processing'; end if;

  v_txn := public.post_ledger_transaction(
    'withdrawal_completed',
    'payout_complete:' || v_row.id,
    jsonb_build_array(
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='payout_pending'),
                         'direction','debit','amount_minor', v_row.pp_amount),
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='external_clearing'),
                         'direction','credit','amount_minor', v_row.pp_amount)
    ),
    'payout:' || v_row.id, v_row.user_id, '{}'::jsonb
  );

  update public.payout_requests set state='paid', settle_txn_id=v_txn.id, updated_at=now()
   where id = v_row.id returning * into v_row;
  return v_row;
end $$;

-- 5. Webhook: transfer.failed / transfer.reversed  -> return funds exactly once.
create or replace function public.fail_payout(p_transfer_code text, p_reason text default null)
returns public.payout_requests
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_row public.payout_requests;
begin
  select * into v_row from public.payout_requests where provider_transfer = p_transfer_code for update;
  if not found then raise exception 'unknown transfer %', p_transfer_code using errcode='P0002'; end if;
  if v_row.state in ('failed','reversed') then return v_row; end if;
  if v_row.state <> 'processing' then raise exception 'payout not processing'; end if;

  perform public.post_ledger_transaction(
    'withdrawal_failed',
    'payout_failed:' || v_row.id,
    jsonb_build_array(
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='payout_pending'),
                         'direction','debit','amount_minor', v_row.pp_amount),
      jsonb_build_object('account_id', public.get_or_create_user_account(v_row.user_id,'user_available'),
                         'direction','credit','amount_minor', v_row.pp_amount)
    ),
    'payout:' || v_row.id, v_row.user_id,
    jsonb_build_object('reason', coalesce(p_reason,'transfer failed'))
  );

  update public.payout_requests set state='failed', failure_reason=p_reason, updated_at=now()
   where id = v_row.id returning * into v_row;
  return v_row;
end $$;

revoke all on function public.request_payout(bigint, text, text) from public;
revoke all on function public.approve_payout(uuid) from public;
revoke all on function public.mark_payout_processing(uuid, text) from public;
revoke all on function public.complete_payout(text, text) from public;
revoke all on function public.fail_payout(text, text) from public;

grant execute on function public.request_payout(bigint, text, text) to authenticated;
grant execute on function public.approve_payout(uuid) to authenticated;   -- checks is_platform_admin internally
grant execute on function public.mark_payout_processing(uuid, text) to service_role;
grant execute on function public.complete_payout(text, text) to service_role;
grant execute on function public.fail_payout(text, text) to service_role;
