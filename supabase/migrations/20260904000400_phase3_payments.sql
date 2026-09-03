-- ============================================================================
-- Phase 3/4 — Payments (Paystack purchase) & payouts (Paystack transfers)
-- ----------------------------------------------------------------------------
-- Tables + RPCs called by the Edge Functions in supabase/functions/. All value
-- movement goes through post_ledger_transaction() (Phase 2). No client writes.
--
-- EXTERNAL DEPENDENCIES (cannot be satisfied in code):
--   * Paystack account + secret key (PAYSTACK_SECRET_KEY) set as an Edge
--     Function secret, never in the client bundle.
--   * KYC/identity vendor decision for payouts (see kyc_status).
--   * Legal/compliance sign-off before pp_redemption_enabled is turned on.
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000300_phase2_accounts_ledger.sql.
-- ============================================================================

-- ── purchases ───────────────────────────────────────────────────────────────
do $$ begin
  create type public.payment_status as enum ('pending','completed','failed','abandoned');
exception when duplicate_object then null; end $$;

create table if not exists public.payments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete restrict,
  provider           text not null default 'paystack',
  provider_reference text not null,                 -- our reference, sent to Paystack
  status             public.payment_status not null default 'pending',
  amount_kobo        bigint not null check (amount_kobo > 0),   -- NGN minor units
  pp_amount          bigint not null check (pp_amount > 0),     -- PulsePoints to credit
  currency           text not null default 'NGN',
  pending_txn_id     uuid null references public.ledger_transactions(id),
  completed_txn_id   uuid null references public.ledger_transactions(id),
  metadata           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint payments_provider_ref_uq unique (provider, provider_reference)
);
create index if not exists idx_payments_user on public.payments (user_id, created_at desc);
create index if not exists idx_payments_status on public.payments (status) where status = 'pending';

alter table public.payments enable row level security;
create policy "payments_read_own_or_admin" on public.payments for select
  using (user_id = auth.uid() or public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.payments from anon, authenticated;

-- ── provider events (webhook receipts) — replay-safe ───────────────────────
create table if not exists public.payment_events (
  id                uuid primary key default gen_random_uuid(),
  provider          text not null default 'paystack',
  provider_event_id text not null,                  -- Paystack event id / dedupe key
  event_type        text not null,
  payment_id        uuid null references public.payments(id),
  payout_id         uuid null,
  signature_valid   boolean not null,
  processed_at      timestamptz null,
  raw               jsonb not null,
  created_at        timestamptz not null default now(),
  constraint payment_events_provider_event_uq unique (provider, provider_event_id)
);
alter table public.payment_events enable row level security;
create policy "payment_events_admin_read" on public.payment_events for select
  using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.payment_events from anon, authenticated;

-- ── KYC ─────────────────────────────────────────────────────────────────────
do $$ begin
  create type public.kyc_state as enum ('not_started','pending','verified','rejected','needs_review','expired');
exception when duplicate_object then null; end $$;

create table if not exists public.kyc_status (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  state         public.kyc_state not null default 'not_started',
  provider      text null,
  provider_ref  text null,
  dob           date null,                          -- for the 18+ gate
  age_verified  boolean not null default false,
  bank_verified boolean not null default false,
  reviewed_by   uuid null references public.profiles(id),
  updated_at    timestamptz not null default now()
);
alter table public.kyc_status enable row level security;
create policy "kyc_read_own_or_admin" on public.kyc_status for select
  using (user_id = auth.uid() or public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.kyc_status from anon, authenticated;

-- ── payout requests ─────────────────────────────────────────────────────────
do $$ begin
  create type public.payout_state as enum
    ('requested','validation_pending','review_required','approved','processing','paid','failed','reversed','rejected');
exception when duplicate_object then null; end $$;

create table if not exists public.payout_requests (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete restrict,
  state              public.payout_state not null default 'requested',
  pp_amount          bigint not null check (pp_amount > 0),
  amount_kobo        bigint not null check (amount_kobo > 0),
  bank_code          text null,
  account_number     text null,           -- store last4 only after verification; full value never logged
  provider_recipient text null,
  provider_transfer  text null,
  reserve_txn_id     uuid null references public.ledger_transactions(id),
  debit_txn_id       uuid null references public.ledger_transactions(id),
  settle_txn_id      uuid null references public.ledger_transactions(id),
  failure_reason     text null,
  reviewed_by        uuid null references public.profiles(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists idx_payout_user on public.payout_requests (user_id, created_at desc);
create index if not exists idx_payout_state on public.payout_requests (state)
  where state in ('requested','validation_pending','review_required','approved','processing');

alter table public.payout_requests enable row level security;
create policy "payout_read_own_or_admin" on public.payout_requests for select
  using (user_id = auth.uid() or public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.payout_requests from anon, authenticated;

-- link payment_events.payout_id now that the table exists
alter table public.payment_events
  drop constraint if exists payment_events_payout_fk;
alter table public.payment_events
  add  constraint payment_events_payout_fk
  foreign key (payout_id) references public.payout_requests(id);

-- ── velocity / limits config ────────────────────────────────────────────────
insert into public.platform_flags (key, enabled, description) values
  ('purchase_min_kobo',   true, 'informational flag; numeric limits live in platform_settings'),
  ('kyc_required_for_payout', true, 'payout requires kyc_status.state = verified')
on conflict (key) do nothing;

create table if not exists public.platform_settings (
  key   text primary key,
  value jsonb not null,
  updated_by uuid null references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
create policy "settings_public_read" on public.platform_settings for select using (true);
revoke insert, update, delete on public.platform_settings from anon, authenticated;

insert into public.platform_settings (key, value) values
  ('purchase',  '{"min_kobo": 100000, "max_kobo": 50000000, "pp_per_kobo": 0.01}'::jsonb),
  ('payout',    '{"min_pp": 500, "max_pp_per_day": 200000, "max_requests_per_day": 3, "kobo_per_pp": 100}'::jsonb),
  ('platform',  '{"platform_fee_bps": 1000}'::jsonb),
  ('prize_distribution_default', '[{"place":1,"bps":7000},{"place":2,"bps":2000},{"place":3,"bps":1000}]'::jsonb)
on conflict (key) do nothing;

-- ══════════════════════════════════════════════════════════════════════════════
-- RPCs — called ONLY by Edge Functions running with the service role.
-- ══════════════════════════════════════════════════════════════════════════════

-- 1. Create a pending purchase + its purchase_pending ledger txn.
create or replace function public.create_pending_purchase(
  p_user_id uuid, p_amount_kobo bigint, p_reference text
)
returns public.payments
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_cfg      jsonb;
  v_pp       bigint;
  v_pay      public.payments;
  v_txn      public.ledger_transactions;
  v_ext      uuid;
  v_pending  uuid;
begin
  if not public.platform_flag('pp_purchase_enabled') then
    raise exception 'purchases are disabled' using errcode = 'P0001';
  end if;
  select value into v_cfg from public.platform_settings where key = 'purchase';
  if p_amount_kobo < (v_cfg->>'min_kobo')::bigint or p_amount_kobo > (v_cfg->>'max_kobo')::bigint then
    raise exception 'amount out of range' using errcode = 'P0001';
  end if;
  v_pp := floor(p_amount_kobo * (v_cfg->>'pp_per_kobo')::numeric)::bigint;
  if v_pp <= 0 then raise exception 'computed pp <= 0' using errcode = 'P0001'; end if;

  select id into v_ext from public.ledger_accounts where kind = 'external_clearing';
  select public.get_or_create_user_account(p_user_id, 'user_pending') into v_pending;

  v_txn := public.post_ledger_transaction(
    'purchase_pending',
    'purchase_pending:' || p_reference,
    jsonb_build_array(
      jsonb_build_object('account_id', v_ext,     'direction','debit',  'amount_minor', v_pp),
      jsonb_build_object('account_id', v_pending, 'direction','credit', 'amount_minor', v_pp)
    ),
    'purchase:' || p_reference, p_user_id,
    jsonb_build_object('amount_kobo', p_amount_kobo)
  );

  insert into public.payments (user_id, provider_reference, amount_kobo, pp_amount, pending_txn_id)
  values (p_user_id, p_reference, p_amount_kobo, v_pp, v_txn.id)
  returning * into v_pay;

  return v_pay;
end $$;

-- 2. Mark a purchase completed (idempotent) — moves user_pending -> user_available.
create or replace function public.complete_purchase(p_reference text)
returns public.payments
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_pay     public.payments;
  v_avail   uuid;
  v_pending uuid;
  v_txn     public.ledger_transactions;
begin
  select * into v_pay from public.payments where provider_reference = p_reference for update;
  if not found then raise exception 'unknown reference %', p_reference using errcode = 'P0002'; end if;
  if v_pay.status = 'completed' then return v_pay; end if;   -- idempotent
  if v_pay.status = 'failed' then raise exception 'payment already failed'; end if;

  select public.get_or_create_user_account(v_pay.user_id, 'user_available') into v_avail;
  select public.get_or_create_user_account(v_pay.user_id, 'user_pending')   into v_pending;

  v_txn := public.post_ledger_transaction(
    'purchase_completed',
    'purchase_completed:' || p_reference,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pending, 'direction','debit',  'amount_minor', v_pay.pp_amount),
      jsonb_build_object('account_id', v_avail,   'direction','credit', 'amount_minor', v_pay.pp_amount)
    ),
    'purchase:' || p_reference, v_pay.user_id, '{}'::jsonb
  );

  update public.payments
     set status = 'completed', completed_txn_id = v_txn.id, updated_at = now()
   where id = v_pay.id
  returning * into v_pay;
  return v_pay;
end $$;

-- 3. Mark a purchase failed (idempotent) — reverses the pending hold.
create or replace function public.fail_purchase(p_reference text, p_reason text default null)
returns public.payments
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_pay     public.payments;
  v_ext     uuid;
  v_pending uuid;
begin
  select * into v_pay from public.payments where provider_reference = p_reference for update;
  if not found then raise exception 'unknown reference %', p_reference using errcode = 'P0002'; end if;
  if v_pay.status in ('failed','abandoned') then return v_pay; end if;
  if v_pay.status = 'completed' then raise exception 'cannot fail a completed payment'; end if;

  select id into v_ext from public.ledger_accounts where kind = 'external_clearing';
  select public.get_or_create_user_account(v_pay.user_id, 'user_pending') into v_pending;

  perform public.post_ledger_transaction(
    'purchase_failed',
    'purchase_failed:' || p_reference,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pending, 'direction','debit',  'amount_minor', v_pay.pp_amount),
      jsonb_build_object('account_id', v_ext,     'direction','credit', 'amount_minor', v_pay.pp_amount)
    ),
    'purchase:' || p_reference, v_pay.user_id,
    jsonb_build_object('reason', coalesce(p_reason,'unspecified'))
  );

  update public.payments set status = 'failed', updated_at = now(),
         metadata = metadata || jsonb_build_object('failure_reason', p_reason)
   where id = v_pay.id
  returning * into v_pay;
  return v_pay;
end $$;

revoke all on function public.create_pending_purchase(uuid, bigint, text) from public;
revoke all on function public.complete_purchase(text) from public;
revoke all on function public.fail_purchase(text, text) from public;
grant execute on function public.create_pending_purchase(uuid, bigint, text) to service_role;
grant execute on function public.complete_purchase(text) to service_role;
grant execute on function public.fail_purchase(text, text) to service_role;
