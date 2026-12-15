-- ============================================================================
-- Migration: 20261127000008_full_paystack_financial_suite.sql
-- Full Paystack Financial Suite:
--   1. finance_settings (Super Admin configurable NGN<->PP rate, fees, limits)
--   2. ngn_wallet_ledger (append-only NGN cash ledger in kobo)
--   3. user_bank_accounts (Paystack /bank/resolve + /transferrecipient)
--   4. user_virtual_accounts (Paystack Dedicated Virtual Accounts / DVA)
--   5. user_kyc_verifications (Paystack BVN/NIN KYC gate)
--   6. withdrawal_requests (User cashout -> Admin Approval -> Paystack Transfer)
--   7. tournament_payout_queue (Winner auto-queue -> Mandatory Admin Approval)
--   8. internal_transfers (Atomic P2P NGN & PulsePoints transfers)
--   9. payment_disputes (Paystack chargeback/dispute auto-freeze)
--  10. organizer_subaccounts (Paystack Split Payments / Subaccounts)
--  11. user_subscriptions (Paystack VIP / Organizer Pro Plans)
--  12. Seed eFootball Coins + Direct NGN Shop Purchase RPC
-- ============================================================================

-- 1. Super Admin Configurable Finance Settings (singleton id=1)
create table if not exists public.finance_settings (
  id                          int primary key default 1 check (id = 1),
  ngn_per_pp                  numeric(10,2) not null default 10.00 check (ngn_per_pp > 0),
  conversion_fee_bps          int not null default 200 check (conversion_fee_bps >= 0 and conversion_fee_bps <= 2500),
  withdrawal_fee_bps          int not null default 200 check (withdrawal_fee_bps >= 0 and withdrawal_fee_bps <= 2500),
  min_withdrawal_kobo         bigint not null default 100000 check (min_withdrawal_kobo >= 10000),
  kyc_required_above_kobo     bigint not null default 5000000 check (kyc_required_above_kobo >= 0),
  organizer_default_split_pct numeric(5,2) not null default 15.00 check (organizer_default_split_pct >= 0 and organizer_default_split_pct <= 50),
  transfers_enabled           boolean not null default true,
  updated_by                  uuid references auth.users(id),
  updated_at                  timestamptz not null default now()
);

insert into public.finance_settings (id) values (1) on conflict (id) do nothing;

alter table public.finance_settings enable row level security;
drop policy if exists "finance_settings_read_auth" on public.finance_settings;
create policy "finance_settings_read_auth" on public.finance_settings
  for select to authenticated using (true);
drop policy if exists "finance_settings_update_super_admin" on public.finance_settings;
create policy "finance_settings_update_super_admin" on public.finance_settings
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'SUPER_ADMIN'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'SUPER_ADMIN'));

revoke all on public.finance_settings from anon;

-- 2. NGN Cash Wallet Ledger (append-only, amounts in kobo: 100 kobo = ₦1)
create table if not exists public.ngn_wallet_ledger (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  delta_kobo         bigint not null check (delta_kobo <> 0),
  balance_after_kobo bigint not null,
  tx_type            text not null check (tx_type in (
    'paystack_deposit', 'dva_deposit', 'conversion_in', 'conversion_out',
    'p2p_in', 'p2p_out', 'withdrawal_hold', 'withdrawal_refund',
    'prize_payout', 'shop_purchase', 'dispute_freeze', 'dispute_unfreeze',
    'tournament_refund', 'admin_adjustment'
  )),
  ref_type           text,
  ref_id             text,
  description        text not null default '',
  metadata           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

create index if not exists idx_ngn_ledger_user_created on public.ngn_wallet_ledger (user_id, created_at desc);
create unique index if not exists idx_ngn_ledger_idempotent
  on public.ngn_wallet_ledger (ref_type, ref_id)
  where ref_type is not null and ref_id is not null and tx_type in ('paystack_deposit', 'dva_deposit', 'prize_payout', 'tournament_refund');

alter table public.ngn_wallet_ledger enable row level security;
drop policy if exists "ngn_ledger_select_own_or_admin" on public.ngn_wallet_ledger;
create policy "ngn_ledger_select_own_or_admin" on public.ngn_wallet_ledger
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.ngn_wallet_ledger from anon;
revoke insert, update, delete on public.ngn_wallet_ledger from authenticated;

-- 3. Saved & Verified Nigerian Bank Accounts (Paystack /bank/resolve + /transferrecipient)
create table if not exists public.user_bank_accounts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  bank_code      text not null,
  bank_name      text not null,
  account_number text not null,
  account_name   text not null,
  recipient_code text,
  is_default     boolean not null default true,
  verified_at    timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  unique (user_id, bank_code, account_number)
);

alter table public.user_bank_accounts enable row level security;
drop policy if exists "bank_accounts_select_own_or_admin" on public.user_bank_accounts;
create policy "bank_accounts_select_own_or_admin" on public.user_bank_accounts
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
drop policy if exists "bank_accounts_delete_own" on public.user_bank_accounts;
create policy "bank_accounts_delete_own" on public.user_bank_accounts
  for delete to authenticated using (user_id = auth.uid());
revoke all on public.user_bank_accounts from anon;

-- 4. Paystack Dedicated Virtual Accounts (DVA)
create table if not exists public.user_virtual_accounts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null unique references auth.users(id) on delete cascade,
  customer_code  text,
  bank_name      text not null,
  account_number text not null unique,
  account_name   text not null,
  dva_id         text,
  mode           text not null default 'test' check (mode in ('test', 'live')),
  status         text not null default 'active' check (status in ('active', 'inactive')),
  created_at     timestamptz not null default now()
);

alter table public.user_virtual_accounts enable row level security;
drop policy if exists "dva_select_own_or_admin" on public.user_virtual_accounts;
create policy "dva_select_own_or_admin" on public.user_virtual_accounts
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.user_virtual_accounts from anon;

-- 5. KYC / Customer Identification (BVN/NIN Gate)
create table if not exists public.user_kyc_verifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null unique references auth.users(id) on delete cascade,
  id_type      text not null check (id_type in ('bvn', 'nin')),
  id_last4     text not null,
  full_name    text not null,
  status       text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  provider_ref text,
  admin_notes  text,
  verified_at  timestamptz,
  created_at   timestamptz not null default now()
);

alter table public.user_kyc_verifications enable row level security;
drop policy if exists "kyc_select_own_or_admin" on public.user_kyc_verifications;
create policy "kyc_select_own_or_admin" on public.user_kyc_verifications
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.user_kyc_verifications from anon;

-- 6. Withdrawal Requests (Pending Admin Approval -> Paystack Transfer)
create table if not exists public.withdrawal_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  bank_account_id uuid not null references public.user_bank_accounts(id),
  gross_kobo      bigint not null check (gross_kobo > 0),
  fee_kobo        bigint not null default 0 check (fee_kobo >= 0),
  net_kobo        bigint not null check (net_kobo > 0),
  status          text not null default 'pending_approval'
                  check (status in ('pending_approval', 'approved', 'processing', 'paid', 'rejected', 'reversed')),
  reference       text not null unique,
  transfer_code   text,
  reviewed_by     uuid references auth.users(id),
  reviewed_at     timestamptz,
  admin_notes     text,
  created_at      timestamptz not null default now()
);

create index if not exists idx_withdrawals_user_status on public.withdrawal_requests (user_id, status, created_at desc);

alter table public.withdrawal_requests enable row level security;
drop policy if exists "withdrawals_select_own_or_admin" on public.withdrawal_requests;
create policy "withdrawals_select_own_or_admin" on public.withdrawal_requests
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.withdrawal_requests from anon;
revoke insert, update, delete on public.withdrawal_requests from authenticated;

-- 7. Automated Tournament Winner Payout Queue (ALWAYS requires Admin Approval before disbursement)
create table if not exists public.tournament_payout_queue (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid references public.tournaments(id) on delete set null,
  tournament_name text not null default '',
  winner_user_id  uuid not null references auth.users(id) on delete cascade,
  placement       int not null default 1 check (placement >= 1),
  gross_kobo      bigint not null check (gross_kobo > 0),
  fee_kobo        bigint not null default 0 check (fee_kobo >= 0),
  net_kobo        bigint not null check (net_kobo > 0),
  payout_channel  text not null default 'wallet' check (payout_channel in ('wallet', 'bank')),
  status          text not null default 'pending_approval'
                  check (status in ('pending_approval', 'processing', 'paid', 'rejected', 'reversed')),
  reference       text not null unique,
  transfer_code   text,
  approved_by     uuid references auth.users(id),
  approved_at     timestamptz,
  admin_notes     text,
  created_at      timestamptz not null default now()
);

create index if not exists idx_winner_payouts_status on public.tournament_payout_queue (status, created_at desc);

alter table public.tournament_payout_queue enable row level security;
drop policy if exists "winner_payouts_select_own_or_admin" on public.tournament_payout_queue;
create policy "winner_payouts_select_own_or_admin" on public.tournament_payout_queue
  for select to authenticated
  using (
    winner_user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.tournament_payout_queue from anon;
revoke insert, update, delete on public.tournament_payout_queue from authenticated;

-- 8. Internal P2P Transfers (Both NGN Cash & PulsePoints)
create table if not exists public.internal_transfers (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  asset_type   text not null check (asset_type in ('ngn', 'pp')),
  amount       bigint not null check (amount > 0), -- kobo if ngn, PP if pp
  note         text not null default '',
  created_at   timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

alter table public.internal_transfers enable row level security;
drop policy if exists "internal_transfers_select_participant_or_admin" on public.internal_transfers;
create policy "internal_transfers_select_participant_or_admin" on public.internal_transfers
  for select to authenticated
  using (
    sender_id = auth.uid()
    or recipient_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.internal_transfers from anon;
revoke insert, update, delete on public.internal_transfers from authenticated;

-- 9. Payment Disputes / Chargebacks (Auto-Freeze via Paystack Webhook)
create table if not exists public.payment_disputes (
  id               uuid primary key default gen_random_uuid(),
  payment_order_id uuid references public.payment_orders(id) on delete set null,
  user_id          uuid references auth.users(id) on delete set null,
  dispute_id       text not null unique,
  reference        text,
  amount_kobo      bigint not null default 0,
  frozen_kobo      bigint not null default 0,
  status           text not null default 'open' check (status in ('open', 'resolved', 'lost')),
  reason           text not null default '',
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz
);

alter table public.payment_disputes enable row level security;
drop policy if exists "disputes_select_own_or_admin" on public.payment_disputes;
create policy "disputes_select_own_or_admin" on public.payment_disputes
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.payment_disputes from anon;

-- 10. Organizer Subaccounts (Paystack Revenue Split)
create table if not exists public.organizer_subaccounts (
  id                uuid primary key default gen_random_uuid(),
  organizer_id      uuid references public.organizers(id) on delete cascade,
  owner_user_id     uuid not null references auth.users(id) on delete cascade,
  business_name     text not null,
  bank_code         text not null,
  bank_name         text not null default '',
  account_number    text not null,
  percentage_charge numeric(5,2) not null default 15.00,
  subaccount_code   text not null unique,
  status            text not null default 'active' check (status in ('active', 'inactive')),
  created_at        timestamptz not null default now()
);

alter table public.organizer_subaccounts enable row level security;
drop policy if exists "subaccounts_select_owner_or_admin" on public.organizer_subaccounts;
create policy "subaccounts_select_owner_or_admin" on public.organizer_subaccounts
  for select to authenticated
  using (
    owner_user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.organizer_subaccounts from anon;

-- 11. User Subscriptions (Paystack Plans: PulsePlay VIP / Organizer Pro)
create table if not exists public.user_subscriptions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  plan_slug         text not null check (plan_slug in ('vip_monthly', 'organizer_pro_monthly')),
  plan_name         text not null,
  plan_code         text,
  subscription_code text,
  amount_kobo       bigint not null,
  interval          text not null default 'monthly',
  status            text not null default 'active' check (status in ('pending', 'active', 'cancelled', 'expired')),
  next_payment_date timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.user_subscriptions enable row level security;
drop policy if exists "subscriptions_select_own_or_admin" on public.user_subscriptions;
create policy "subscriptions_select_own_or_admin" on public.user_subscriptions
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('ADMIN', 'SUPER_ADMIN'))
  );
revoke all on public.user_subscriptions from anon;

-- Extend payment_orders with purpose column so paystack-webhook can route deposits vs tokens vs subscriptions
alter table public.payment_orders
  add column if not exists purpose text not null default 'entry_tokens';

-- Seed eFootball Coins into reward_shop_items so all 4 game families have in-game coin top-ups
insert into public.reward_shop_items
  (slug, title, description, category, game_tag, cost_pp, min_gamercred, stock_count, is_active, requires_delivery_id, delivery_id_label)
values
  ('efootball-500-coins', 'eFootball 500 Coins', 'Official 500 eFootball Coins delivered to your Konami ID.', 'game_topup', 'eFootball', 500, 0, null, true, true, 'Konami ID / Owner ID'),
  ('efootball-1040-coins', 'eFootball 1,040 Coins', 'Official 1,040 eFootball Coins delivered to your Konami ID.', 'game_topup', 'eFootball', 1000, 0, null, true, true, 'Konami ID / Owner ID')
on conflict (slug) do nothing;

-- ============================================================================
-- ATOMIC SECURITY DEFINER RPCs
-- ============================================================================

-- Helper: Get NGN wallet balance (kobo)
create or replace function public.get_ngn_balance(p_user_id uuid default auth.uid())
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_bal bigint;
begin
  if v_caller is not null and p_user_id <> v_caller then
    if not exists (select 1 from public.profiles where id = v_caller and role in ('ADMIN', 'SUPER_ADMIN')) then
      raise exception 'Forbidden' using errcode = '42501';
    end if;
  end if;

  select coalesce(sum(delta_kobo), 0) into v_bal
    from public.ngn_wallet_ledger
   where user_id = p_user_id;
  return v_bal;
end;
$$;

grant execute on function public.get_ngn_balance(uuid) to authenticated, service_role;
revoke execute on function public.get_ngn_balance(uuid) from anon;

-- A. Service-role-only idempotent NGN credit (Paystack deposits, DVA transfers, transfer reversals)
create or replace function public.credit_ngn_wallet(
  p_user_id     uuid,
  p_amount_kobo bigint,
  p_tx_type     text,
  p_ref_type    text,
  p_ref_id      text,
  p_description text default '',
  p_metadata    jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bal bigint;
  v_existing uuid;
begin
  if p_amount_kobo <= 0 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || p_user_id::text));

  if p_ref_type is not null and p_ref_id is not null then
    select id into v_existing
      from public.ngn_wallet_ledger
     where ref_type = p_ref_type and ref_id = p_ref_id and tx_type = p_tx_type
     limit 1;
    if found then
      select coalesce(sum(delta_kobo), 0) into v_bal from public.ngn_wallet_ledger where user_id = p_user_id;
      return jsonb_build_object('already_settled', true, 'balance_kobo', v_bal);
    end if;
  end if;

  select coalesce(sum(delta_kobo), 0) into v_bal from public.ngn_wallet_ledger where user_id = p_user_id;

  insert into public.ngn_wallet_ledger
    (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description, metadata)
  values
    (p_user_id, p_amount_kobo, v_bal + p_amount_kobo, p_tx_type, p_ref_type, p_ref_id, p_description, coalesce(p_metadata, '{}'::jsonb));

  return jsonb_build_object(
    'already_settled', false,
    'credited_kobo', p_amount_kobo,
    'balance_kobo', v_bal + p_amount_kobo
  );
end;
$$;

revoke all on function public.credit_ngn_wallet(uuid, bigint, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.credit_ngn_wallet(uuid, bigint, text, text, text, text, jsonb) to service_role;

-- B. Convert NGN Cash -> PulsePoints (uses finance_settings: default ₦10 = 1 PP, 2% fee)
create or replace function public.convert_ngn_to_pp(
  p_amount_kobo   bigint,
  p_target_bucket text default 'credits'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.finance_settings%rowtype;
  v_ngn_bal bigint;
  v_pp_bal numeric;
  v_fee_kobo bigint;
  v_net_kobo bigint;
  v_pp_credited bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_target_bucket not in ('credits', 'entry_tokens') then
    raise exception 'Target bucket must be credits or entry_tokens' using errcode = '22023';
  end if;
  if p_amount_kobo < 10000 then
    raise exception 'Minimum conversion is ₦100' using errcode = '22023';
  end if;

  select * into v_cfg from public.finance_settings where id = 1;
  v_fee_kobo := floor(p_amount_kobo * v_cfg.conversion_fee_bps / 10000.0);
  v_net_kobo := p_amount_kobo - v_fee_kobo;
  -- 1 PP = ngn_per_pp * 100 kobo (default 1000 kobo = ₦10)
  v_pp_credited := floor(v_net_kobo / (v_cfg.ngn_per_pp * 100.0));
  if v_pp_credited <= 0 then
    raise exception 'Amount too small to produce at least 1 PP at current rate' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_uid::text));
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_uid::text));

  select coalesce(sum(delta_kobo), 0) into v_ngn_bal from public.ngn_wallet_ledger where user_id = v_uid;
  if v_ngn_bal < p_amount_kobo then
    raise exception 'Insufficient NGN wallet balance' using errcode = 'P0001';
  end if;

  select coalesce(sum(delta), 0) into v_pp_bal from public.pulsepoints_ledger where user_id = v_uid;

  insert into public.ngn_wallet_ledger
    (user_id, delta_kobo, balance_after_kobo, tx_type, description, metadata)
  values
    (v_uid, -p_amount_kobo, v_ngn_bal - p_amount_kobo, 'conversion_out',
     'Converted ₦' || round(p_amount_kobo / 100.0, 2) || ' to ' || v_pp_credited || ' PP (' || p_target_bucket || ')',
     jsonb_build_object('fee_kobo', v_fee_kobo, 'pp_credited', v_pp_credited, 'rate_ngn_per_pp', v_cfg.ngn_per_pp));

  insert into public.pulsepoints_ledger
    (user_id, delta, reason, ref_type, balance_after, bucket)
  values
    (v_uid, v_pp_credited,
     'Converted from NGN Cash (rate ₦' || v_cfg.ngn_per_pp || '/PP, fee ' || round(v_cfg.conversion_fee_bps / 100.0, 2) || '%)',
     'ngn_conversion', v_pp_bal + v_pp_credited, p_target_bucket);

  return jsonb_build_object(
    'debited_kobo', p_amount_kobo,
    'fee_kobo', v_fee_kobo,
    'pp_credited', v_pp_credited,
    'ngn_balance_kobo', v_ngn_bal - p_amount_kobo,
    'pp_balance', v_pp_bal + v_pp_credited
  );
end;
$$;

grant execute on function public.convert_ngn_to_pp(bigint, text) to authenticated;
revoke execute on function public.convert_ngn_to_pp(bigint, text) from anon;

-- C. Convert PulsePoints -> NGN Cash (from prize or credits bucket)
create or replace function public.convert_pp_to_ngn(
  p_amount_pp     bigint,
  p_source_bucket text default 'prize'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.finance_settings%rowtype;
  v_bucket_bal numeric;
  v_pp_bal numeric;
  v_ngn_bal bigint;
  v_gross_kobo bigint;
  v_fee_kobo bigint;
  v_net_kobo bigint;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_source_bucket not in ('prize', 'credits') then
    raise exception 'Only Prize Balance or Credits can be converted to NGN Cash' using errcode = '22023';
  end if;
  if p_amount_pp < 10 then
    raise exception 'Minimum conversion is 10 PP' using errcode = '22023';
  end if;

  select * into v_cfg from public.finance_settings where id = 1;
  v_gross_kobo := floor(p_amount_pp * v_cfg.ngn_per_pp * 100.0);
  v_fee_kobo := floor(v_gross_kobo * v_cfg.conversion_fee_bps / 10000.0);
  v_net_kobo := v_gross_kobo - v_fee_kobo;

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_uid::text));
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_uid::text));

  select coalesce(sum(delta), 0) into v_bucket_bal
    from public.pulsepoints_ledger
   where user_id = v_uid and bucket = p_source_bucket;
  if v_bucket_bal < p_amount_pp then
    raise exception 'Insufficient % balance (have % PP)', p_source_bucket, v_bucket_bal using errcode = 'P0001';
  end if;

  select coalesce(sum(delta), 0) into v_pp_bal from public.pulsepoints_ledger where user_id = v_uid;
  select coalesce(sum(delta_kobo), 0) into v_ngn_bal from public.ngn_wallet_ledger where user_id = v_uid;

  insert into public.pulsepoints_ledger
    (user_id, delta, reason, ref_type, balance_after, bucket)
  values
    (v_uid, -p_amount_pp,
     'Converted ' || p_amount_pp || ' PP to NGN Cash',
     'pp_conversion', v_pp_bal - p_amount_pp, p_source_bucket);

  insert into public.ngn_wallet_ledger
    (user_id, delta_kobo, balance_after_kobo, tx_type, description, metadata)
  values
    (v_uid, v_net_kobo, v_ngn_bal + v_net_kobo, 'conversion_in',
     'Converted ' || p_amount_pp || ' PP (' || p_source_bucket || ') to ₦' || round(v_net_kobo / 100.0, 2),
     jsonb_build_object('gross_kobo', v_gross_kobo, 'fee_kobo', v_fee_kobo, 'pp_debited', p_amount_pp));

  return jsonb_build_object(
    'pp_debited', p_amount_pp,
    'gross_kobo', v_gross_kobo,
    'fee_kobo', v_fee_kobo,
    'net_kobo', v_net_kobo,
    'ngn_balance_kobo', v_ngn_bal + v_net_kobo,
    'pp_balance', v_pp_bal - p_amount_pp
  );
end;
$$;

grant execute on function public.convert_pp_to_ngn(bigint, text) to authenticated;
revoke execute on function public.convert_pp_to_ngn(bigint, text) from anon;

-- D. Internal P2P Transfer: NGN Cash
create or replace function public.internal_transfer_ngn(
  p_recipient_username text,
  p_amount_kobo        bigint,
  p_note               text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid := auth.uid();
  v_recipient uuid;
  v_sender_name text;
  v_recipient_name text;
  v_sender_bal bigint;
  v_recip_bal bigint;
  v_tx_id uuid;
  v_lock_a text;
  v_lock_b text;
begin
  if v_sender is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_amount_kobo < 10000 then raise exception 'Minimum transfer is ₦100' using errcode = '22023'; end if;

  if not (select transfers_enabled from public.finance_settings where id = 1) then
    raise exception 'Internal transfers are temporarily paused' using errcode = 'P0001';
  end if;

  select id, username into v_recipient, v_recipient_name
    from public.profiles
   where lower(username) = lower(trim(coalesce(p_recipient_username, '')))
   limit 1;
  if v_recipient is null then
    raise exception 'Recipient @% not found', p_recipient_username using errcode = '22023';
  end if;
  if v_recipient = v_sender then
    raise exception 'Cannot transfer to yourself' using errcode = '22023';
  end if;

  select username into v_sender_name from public.profiles where id = v_sender;

  -- Deterministic lock order to prevent deadlocks
  v_lock_a := least(v_sender::text, v_recipient::text);
  v_lock_b := greatest(v_sender::text, v_recipient::text);
  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_lock_a));
  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_lock_b));

  select coalesce(sum(delta_kobo), 0) into v_sender_bal from public.ngn_wallet_ledger where user_id = v_sender;
  if v_sender_bal < p_amount_kobo then
    raise exception 'Insufficient NGN wallet balance' using errcode = 'P0001';
  end if;
  select coalesce(sum(delta_kobo), 0) into v_recip_bal from public.ngn_wallet_ledger where user_id = v_recipient;

  insert into public.internal_transfers (sender_id, recipient_id, asset_type, amount, note)
  values (v_sender, v_recipient, 'ngn', p_amount_kobo, left(coalesce(p_note, ''), 200))
  returning id into v_tx_id;

  insert into public.ngn_wallet_ledger (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
  values (v_sender, -p_amount_kobo, v_sender_bal - p_amount_kobo, 'p2p_out', 'internal_transfer', v_tx_id::text,
          'Transfer to @' || coalesce(v_recipient_name, 'player') || case when length(trim(coalesce(p_note,''))) > 0 then ': ' || left(trim(p_note), 80) else '' end);

  insert into public.ngn_wallet_ledger (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
  values (v_recipient, p_amount_kobo, v_recip_bal + p_amount_kobo, 'p2p_in', 'internal_transfer', v_tx_id::text,
          'Transfer from @' || coalesce(v_sender_name, 'player') || case when length(trim(coalesce(p_note,''))) > 0 then ': ' || left(trim(p_note), 80) else '' end);

  return jsonb_build_object('transfer_id', v_tx_id, 'recipient', v_recipient_name, 'amount_kobo', p_amount_kobo, 'balance_kobo', v_sender_bal - p_amount_kobo);
end;
$$;

grant execute on function public.internal_transfer_ngn(text, bigint, text) to authenticated;
revoke execute on function public.internal_transfer_ngn(text, bigint, text) from anon;

-- E. Internal P2P Transfer: PulsePoints (credits bucket)
create or replace function public.internal_transfer_pp(
  p_recipient_username text,
  p_amount_pp          bigint,
  p_note               text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid := auth.uid();
  v_recipient uuid;
  v_sender_name text;
  v_recipient_name text;
  v_sender_credits numeric;
  v_sender_total numeric;
  v_recip_total numeric;
  v_tx_id uuid;
  v_lock_a text;
  v_lock_b text;
begin
  if v_sender is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_amount_pp < 5 then raise exception 'Minimum transfer is 5 PP' using errcode = '22023'; end if;

  select id, username into v_recipient, v_recipient_name
    from public.profiles
   where lower(username) = lower(trim(coalesce(p_recipient_username, '')))
   limit 1;
  if v_recipient is null then
    raise exception 'Recipient @% not found', p_recipient_username using errcode = '22023';
  end if;
  if v_recipient = v_sender then
    raise exception 'Cannot transfer to yourself' using errcode = '22023';
  end if;

  select username into v_sender_name from public.profiles where id = v_sender;

  v_lock_a := least(v_sender::text, v_recipient::text);
  v_lock_b := greatest(v_sender::text, v_recipient::text);
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_lock_a));
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_lock_b));

  select coalesce(sum(delta), 0) into v_sender_credits from public.pulsepoints_ledger where user_id = v_sender and bucket = 'credits';
  if v_sender_credits < p_amount_pp then
    raise exception 'Insufficient Credits balance (have % PP)', v_sender_credits using errcode = 'P0001';
  end if;

  select coalesce(sum(delta), 0) into v_sender_total from public.pulsepoints_ledger where user_id = v_sender;
  select coalesce(sum(delta), 0) into v_recip_total from public.pulsepoints_ledger where user_id = v_recipient;

  insert into public.internal_transfers (sender_id, recipient_id, asset_type, amount, note)
  values (v_sender, v_recipient, 'pp', p_amount_pp, left(coalesce(p_note, ''), 200))
  returning id into v_tx_id;

  insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after, bucket)
  values (v_sender, -p_amount_pp, 'PP transfer to @' || coalesce(v_recipient_name, 'player'), 'p2p_transfer', v_tx_id, v_sender_total - p_amount_pp, 'credits');

  insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after, bucket)
  values (v_recipient, p_amount_pp, 'PP transfer from @' || coalesce(v_sender_name, 'player'), 'p2p_transfer', v_tx_id, v_recip_total + p_amount_pp, 'credits');

  return jsonb_build_object('transfer_id', v_tx_id, 'recipient', v_recipient_name, 'amount_pp', p_amount_pp, 'pp_balance', v_sender_total - p_amount_pp);
end;
$$;

grant execute on function public.internal_transfer_pp(text, bigint, text) to authenticated;
revoke execute on function public.internal_transfer_pp(text, bigint, text) from anon;

-- F. Direct NGN Purchase of In-Game Coins / Shop Items (PUBG UC, FF Diamonds, CODM CP, eFootball Coins, Airtime)
create or replace function public.buy_shop_item_with_ngn(
  p_item_id         uuid,
  p_delivery_target text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.reward_shop_items%rowtype;
  v_cfg public.finance_settings%rowtype;
  v_cost_kobo bigint;
  v_ngn_bal bigint;
  v_redemption_id uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;

  select * into v_item from public.reward_shop_items where id = p_item_id and is_active = true for update;
  if not found then raise exception 'Shop item not available' using errcode = '22023'; end if;
  if v_item.stock_count is not null and v_item.stock_count <= 0 then
    raise exception 'Item out of stock' using errcode = 'P0001';
  end if;

  select * into v_cfg from public.finance_settings where id = 1;
  v_cost_kobo := floor(v_item.cost_pp * v_cfg.ngn_per_pp * 100.0);

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_uid::text));
  select coalesce(sum(delta_kobo), 0) into v_ngn_bal from public.ngn_wallet_ledger where user_id = v_uid;
  if v_ngn_bal < v_cost_kobo then
    raise exception 'Insufficient NGN balance (need ₦%)', round(v_cost_kobo / 100.0, 2) using errcode = 'P0001';
  end if;

  if v_item.stock_count is not null then
    update public.reward_shop_items set stock_count = stock_count - 1 where id = v_item.id;
  end if;

  insert into public.reward_redemptions (user_id, item_id, cost_pp, delivery_target, status, admin_notes)
  values (v_uid, v_item.id, v_item.cost_pp, left(trim(coalesce(p_delivery_target, 'account')), 120), 'pending', 'Paid via NGN Cash Wallet (₦' || round(v_cost_kobo / 100.0, 2) || ')')
  returning id into v_redemption_id;

  insert into public.ngn_wallet_ledger (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
  values (v_uid, -v_cost_kobo, v_ngn_bal - v_cost_kobo, 'shop_purchase', 'reward_redemption', v_redemption_id::text,
          'Purchased ' || v_item.title || ' for ' || left(trim(coalesce(p_delivery_target, '')), 60));

  return jsonb_build_object('redemption_id', v_redemption_id, 'cost_kobo', v_cost_kobo, 'ngn_balance_kobo', v_ngn_bal - v_cost_kobo);
end;
$$;

grant execute on function public.buy_shop_item_with_ngn(uuid, text) to authenticated;
revoke execute on function public.buy_shop_item_with_ngn(uuid, text) from anon;

-- G. User Withdrawal Request (locks funds -> pending_approval for Admin)
create or replace function public.request_withdrawal(
  p_bank_account_id uuid,
  p_amount_kobo     bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.finance_settings%rowtype;
  v_bank public.user_bank_accounts%rowtype;
  v_kyc_status text;
  v_ngn_bal bigint;
  v_fee_kobo bigint;
  v_net_kobo bigint;
  v_ref text;
  v_req_id uuid;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into v_cfg from public.finance_settings where id = 1;

  if p_amount_kobo < v_cfg.min_withdrawal_kobo then
    raise exception 'Minimum withdrawal is ₦%', round(v_cfg.min_withdrawal_kobo / 100.0, 2) using errcode = '22023';
  end if;

  select * into v_bank from public.user_bank_accounts where id = p_bank_account_id and user_id = v_uid;
  if not found then
    raise exception 'Bank account not found or does not belong to you' using errcode = '22023';
  end if;

  if p_amount_kobo > v_cfg.kyc_required_above_kobo then
    select status into v_kyc_status from public.user_kyc_verifications where user_id = v_uid;
    if coalesce(v_kyc_status, '') <> 'verified' then
      raise exception 'KYC verification (BVN/NIN) is required for withdrawals above ₦%', round(v_cfg.kyc_required_above_kobo / 100.0, 2) using errcode = 'P0001';
    end if;
  end if;

  v_fee_kobo := floor(p_amount_kobo * v_cfg.withdrawal_fee_bps / 10000.0);
  v_net_kobo := p_amount_kobo - v_fee_kobo;
  v_ref := 'WD-' || upper(substr(md5(gen_random_uuid()::text), 1, 14));

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_uid::text));
  select coalesce(sum(delta_kobo), 0) into v_ngn_bal from public.ngn_wallet_ledger where user_id = v_uid;
  if v_ngn_bal < p_amount_kobo then
    raise exception 'Insufficient NGN wallet balance' using errcode = 'P0001';
  end if;

  insert into public.withdrawal_requests
    (user_id, bank_account_id, gross_kobo, fee_kobo, net_kobo, status, reference)
  values
    (v_uid, v_bank.id, p_amount_kobo, v_fee_kobo, v_net_kobo, 'pending_approval', v_ref)
  returning id into v_req_id;

  insert into public.ngn_wallet_ledger
    (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
  values
    (v_uid, -p_amount_kobo, v_ngn_bal - p_amount_kobo, 'withdrawal_hold', 'withdrawal_request', v_req_id::text,
     'Withdrawal hold to ' || v_bank.bank_name || ' (' || right(v_bank.account_number, 4) || ')');

  return jsonb_build_object(
    'withdrawal_id', v_req_id,
    'reference', v_ref,
    'gross_kobo', p_amount_kobo,
    'fee_kobo', v_fee_kobo,
    'net_kobo', v_net_kobo,
    'status', 'pending_approval'
  );
end;
$$;

grant execute on function public.request_withdrawal(uuid, bigint) to authenticated;
revoke execute on function public.request_withdrawal(uuid, bigint) from anon;

-- H. Admin Reject Withdrawal (atomically refunds held NGN back to user)
create or replace function public.admin_reject_withdrawal(
  p_request_id uuid,
  p_notes      text default 'Rejected by admin'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_req public.withdrawal_requests%rowtype;
  v_bal bigint;
begin
  if not exists (select 1 from public.profiles where id = v_admin and role in ('ADMIN', 'SUPER_ADMIN')) then
    raise exception 'Admin role required' using errcode = '42501';
  end if;

  select * into v_req from public.withdrawal_requests where id = p_request_id for update;
  if not found then raise exception 'Withdrawal request not found' using errcode = '22023'; end if;
  if v_req.status <> 'pending_approval' then
    raise exception 'Withdrawal already processed (status: %)', v_req.status using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_req.user_id::text));
  select coalesce(sum(delta_kobo), 0) into v_bal from public.ngn_wallet_ledger where user_id = v_req.user_id;

  update public.withdrawal_requests
     set status = 'rejected', reviewed_by = v_admin, reviewed_at = now(), admin_notes = left(coalesce(p_notes, ''), 300)
   where id = v_req.id;

  insert into public.ngn_wallet_ledger
    (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
  values
    (v_req.user_id, v_req.gross_kobo, v_bal + v_req.gross_kobo, 'withdrawal_refund', 'withdrawal_request', v_req.id::text,
     'Refund for rejected withdrawal ' || v_req.reference);

  return jsonb_build_object('withdrawal_id', v_req.id, 'status', 'rejected', 'refunded_kobo', v_req.gross_kobo);
end;
$$;

grant execute on function public.admin_reject_withdrawal(uuid, text) to authenticated;
revoke execute on function public.admin_reject_withdrawal(uuid, text) from anon;

-- I. Queue Automated Tournament Winner Payout (ALWAYS pending_approval — NEVER auto-pays without Admin approval!)
create or replace function public.queue_tournament_winner_payout(
  p_tournament_id   uuid,
  p_tournament_name text,
  p_winner_user_id  uuid,
  p_placement       int,
  p_gross_kobo      bigint,
  p_payout_channel  text default 'wallet'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller uuid := auth.uid();
  v_ref text;
  v_id uuid;
begin
  if v_caller is not null then
    if not exists (select 1 from public.profiles where id = v_caller and role in ('ADMIN', 'SUPER_ADMIN', 'MODERATOR')) then
      raise exception 'Staff role required to queue winner payout' using errcode = '42501';
    end if;
  end if;
  if p_gross_kobo <= 0 then raise exception 'Prize amount must be positive' using errcode = '22023'; end if;

  v_ref := 'PRZ-' || upper(substr(md5(gen_random_uuid()::text), 1, 14));

  insert into public.tournament_payout_queue
    (tournament_id, tournament_name, winner_user_id, placement, gross_kobo, fee_kobo, net_kobo, payout_channel, status, reference)
  values
    (p_tournament_id, coalesce(p_tournament_name, 'Tournament Prize'), p_winner_user_id, greatest(p_placement, 1),
     p_gross_kobo, 0, p_gross_kobo, case when p_payout_channel = 'bank' then 'bank' else 'wallet' end,
     'pending_approval', v_ref)
  returning id into v_id;

  return jsonb_build_object('payout_id', v_id, 'reference', v_ref, 'status', 'pending_approval');
end;
$$;

grant execute on function public.queue_tournament_winner_payout(uuid, text, uuid, int, bigint, text) to authenticated, service_role;
revoke execute on function public.queue_tournament_winner_payout(uuid, text, uuid, int, bigint, text) from anon;

-- J. Admin Approve Winner Payout to User NGN Wallet (or Reject)
create or replace function public.admin_decide_winner_payout(
  p_payout_id uuid,
  p_decision  text, -- 'approve_wallet' | 'reject'
  p_notes     text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_row public.tournament_payout_queue%rowtype;
  v_bal bigint;
begin
  if not exists (select 1 from public.profiles where id = v_admin and role in ('ADMIN', 'SUPER_ADMIN')) then
    raise exception 'Admin role required to approve winner payouts' using errcode = '42501';
  end if;

  select * into v_row from public.tournament_payout_queue where id = p_payout_id for update;
  if not found then raise exception 'Payout record not found' using errcode = '22023'; end if;
  if v_row.status <> 'pending_approval' then
    raise exception 'Payout already decided (status: %)', v_row.status using errcode = 'P0001';
  end if;

  if p_decision = 'reject' then
    update public.tournament_payout_queue
       set status = 'rejected', approved_by = v_admin, approved_at = now(), admin_notes = left(coalesce(p_notes, ''), 300)
     where id = v_row.id;
    return jsonb_build_object('payout_id', v_row.id, 'status', 'rejected');
  elsif p_decision = 'approve_wallet' then
    perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || v_row.winner_user_id::text));
    select coalesce(sum(delta_kobo), 0) into v_bal from public.ngn_wallet_ledger where user_id = v_row.winner_user_id;

    update public.tournament_payout_queue
       set status = 'paid', payout_channel = 'wallet', approved_by = v_admin, approved_at = now(), admin_notes = left(coalesce(p_notes, 'Approved to NGN wallet'), 300)
     where id = v_row.id;

    insert into public.ngn_wallet_ledger
      (user_id, delta_kobo, balance_after_kobo, tx_type, ref_type, ref_id, description)
    values
      (v_row.winner_user_id, v_row.net_kobo, v_bal + v_row.net_kobo, 'prize_payout', 'tournament_payout', v_row.id::text,
       'Tournament Prize #' || v_row.placement || ' — ' || v_row.tournament_name);

    return jsonb_build_object('payout_id', v_row.id, 'status', 'paid', 'credited_kobo', v_row.net_kobo);
  else
    raise exception 'Invalid decision: %', p_decision using errcode = '22023';
  end if;
end;
$$;

grant execute on function public.admin_decide_winner_payout(uuid, text, text) to authenticated;
revoke execute on function public.admin_decide_winner_payout(uuid, text, text) from anon;

-- K. Reload PostgREST schema cache
notify pgrst, 'reload schema';
