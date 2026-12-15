-- Paystack Sandbox/Live Entry-Token Deposit Infrastructure
-- Strictly server-settled via HMAC-SHA512 verified Edge Function webhook.
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── 1. payment_orders table (strictly server-mutated) ─────────────────────────
create table if not exists public.payment_orders (
  id                uuid        primary key default gen_random_uuid(),
  user_id           uuid        not null references public.profiles(id) on delete cascade,
  provider          text        not null default 'paystack'
                                check (provider in ('paystack')),
  mode              text        not null default 'test'
                                check (mode in ('test', 'live')),
  reference         text        not null unique,
  amount_kobo       bigint      not null check (amount_kobo >= 10000 and amount_kobo <= 50000000),
  currency          text        not null default 'NGN'
                                check (currency in ('NGN', 'GHS', 'KES', 'ZAR', 'USD')),
  tokens_credited   int         not null check (tokens_credited > 0),
  status            text        not null default 'pending'
                                check (status in ('pending', 'processing', 'succeeded', 'failed', 'abandoned', 'refunded')),
  authorization_url text        null,
  provider_event_id text        null,
  metadata          jsonb       not null default '{}'::jsonb,
  paid_at           timestamptz null,
  created_at        timestamptz not null default now()
);

create index if not exists idx_payment_orders_user_created
  on public.payment_orders (user_id, created_at desc);
create index if not exists idx_payment_orders_status
  on public.payment_orders (status);

alter table public.payment_orders enable row level security;

-- Defense-in-depth: anon gets zero access; authenticated can ONLY SELECT own rows (never INSERT/UPDATE/DELETE)
revoke all on public.payment_orders from anon;
revoke insert, update, delete on public.payment_orders from authenticated;

drop policy if exists "Users view own payment orders and staff view all" on public.payment_orders;
create policy "Users view own payment orders and staff view all"
  on public.payment_orders
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_staff());

-- ── 2. service_role-ONLY Idempotent Settlement RPC ────────────────────────────
-- Called exclusively by the HMAC-SHA512 verified `paystack-webhook` Edge Function.
create or replace function public.credit_paystack_order(
  p_reference         text,
  p_amount_kobo       bigint,
  p_provider_event_id text  default null,
  p_raw_meta          jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.payment_orders%rowtype;
  v_bal   numeric;
begin
  select * into v_order
    from public.payment_orders
   where reference = trim(coalesce(p_reference, ''))
   for update;

  if not found then
    raise exception 'Payment order not found for reference %', p_reference using errcode = '22023';
  end if;

  -- Idempotency guard: never double-credit if Paystack retries the webhook
  if v_order.status = 'succeeded' then
    return jsonb_build_object(
      'order_id',        v_order.id,
      'reference',       v_order.reference,
      'already_settled', true,
      'tokens_credited', 0
    );
  end if;

  -- Anti-tampering guard: paid amount from Paystack must match expected order amount exactly
  if p_amount_kobo is distinct from v_order.amount_kobo then
    raise exception 'Amount mismatch for %: expected % kobo, received % kobo',
      v_order.reference, v_order.amount_kobo, p_amount_kobo using errcode = '23514';
  end if;

  -- Serialize per-user wallet credits
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_order.user_id::text));

  select coalesce(sum(delta), 0) into v_bal
    from public.pulsepoints_ledger
   where user_id = v_order.user_id;

  update public.payment_orders
     set status            = 'succeeded',
         provider_event_id = coalesce(p_provider_event_id, provider_event_id),
         metadata          = coalesce(metadata, '{}'::jsonb) || coalesce(p_raw_meta, '{}'::jsonb),
         paid_at           = now()
   where id = v_order.id;

  -- Credit the Entry Tokens bucket (non-withdrawable tournament entry tokens)
  insert into public.pulsepoints_ledger
    (user_id, delta, reason, ref_type, ref_id, balance_after, bucket)
  values
    (v_order.user_id, v_order.tokens_credited,
     'Paystack deposit (' || upper(v_order.mode) || '): ' || v_order.reference,
     'entry_token_deposit', v_order.id,
     v_bal + v_order.tokens_credited, 'entry_tokens');

  return jsonb_build_object(
    'order_id',        v_order.id,
    'reference',       v_order.reference,
    'already_settled', false,
    'tokens_credited', v_order.tokens_credited,
    'balance_after',   v_bal + v_order.tokens_credited
  );
end;
$$;

revoke all on function public.credit_paystack_order(text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.credit_paystack_order(text, bigint, text, jsonb) to service_role;

commit;
