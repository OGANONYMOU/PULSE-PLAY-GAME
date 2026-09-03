-- ============================================================================
-- Phase 2 — Double-entry account ledger
-- ----------------------------------------------------------------------------
-- Implements docs/architecture/financial-ledger.md. Creates the account model,
-- immutable balanced transactions, the balance view, and the internal
-- post_ledger_transaction() helper that every money RPC (Phases 3-5) uses.
--
-- Does NOT switch join_tournament()/withdraw over yet — that happens behind the
-- `use_double_entry` flag after backfill + reconciliation sign-off
-- (docs/architecture/financial-ledger.md §7, docs/runbooks/ledger-reconciliation.md).
--
-- AUTHORED, NOT APPLIED. Apply after 20260904000200_phase1_join_tournament_rpc.sql.
-- ============================================================================

-- ── enums ───────────────────────────────────────────────────────────────────
do $$ begin
  create type public.ledger_account_kind as enum (
    'user_available', 'user_pending', 'tournament_escrow',
    'platform_fee', 'platform_revenue', 'external_clearing',
    'payout_pending', 'refund_clearing', 'promo_liability', 'admin_adjustment'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.ledger_side as enum ('debit', 'credit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.ledger_txn_kind as enum (
    'purchase_pending', 'purchase_completed', 'purchase_failed',
    'entry_fee_debit', 'entry_fee_refund',
    'organizer_funding', 'organizer_funding_return',
    'platform_fee', 'prize_payout', 'settle',
    'withdrawal_reserve', 'withdrawal_debit', 'withdrawal_completed', 'withdrawal_failed',
    'promo_grant', 'admin_adjustment'
  );
exception when duplicate_object then null; end $$;

-- ── accounts ────────────────────────────────────────────────────────────────
create table if not exists public.ledger_accounts (
  id            uuid primary key default gen_random_uuid(),
  kind          public.ledger_account_kind not null,
  normal_side   public.ledger_side not null,
  owner_user_id uuid null references public.profiles(id) on delete restrict,
  tournament_id uuid null references public.tournaments(id) on delete restrict,
  currency      text not null default 'PulsePoints',
  created_at    timestamptz not null default now(),
  -- exactly one scoped account per (kind, scope)
  constraint ledger_accounts_scope_ck check (
    (kind = 'user_available'    and owner_user_id is not null and tournament_id is null) or
    (kind = 'user_pending'      and owner_user_id is not null and tournament_id is null) or
    (kind = 'tournament_escrow' and tournament_id is not null and owner_user_id is null) or
    (kind in ('platform_fee','platform_revenue','external_clearing','payout_pending',
              'refund_clearing','promo_liability','admin_adjustment')
       and owner_user_id is null and tournament_id is null)
  )
);
create unique index if not exists uq_ledger_accounts_user
  on public.ledger_accounts (kind, owner_user_id) where owner_user_id is not null;
create unique index if not exists uq_ledger_accounts_tournament
  on public.ledger_accounts (kind, tournament_id) where tournament_id is not null;
create unique index if not exists uq_ledger_accounts_singleton
  on public.ledger_accounts (kind) where owner_user_id is null and tournament_id is null;

alter table public.ledger_accounts enable row level security;
create policy "ledger_accounts_read_own_or_admin" on public.ledger_accounts for select
  using (owner_user_id = auth.uid() or public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.ledger_accounts from anon, authenticated;

-- seed singletons
insert into public.ledger_accounts (kind, normal_side)
values
  ('platform_fee','credit'), ('platform_revenue','credit'),
  ('external_clearing','debit'), ('payout_pending','credit'),
  ('refund_clearing','debit'), ('promo_liability','credit'),
  ('admin_adjustment','debit')
on conflict do nothing;

-- ── transactions + entries ──────────────────────────────────────────────────
create table if not exists public.ledger_transactions (
  id              uuid primary key default gen_random_uuid(),
  kind            public.ledger_txn_kind not null,
  reference       text null,
  idempotency_key text not null,
  created_by      uuid null references public.profiles(id) on delete set null,
  metadata        jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  constraint ledger_txn_idem_uq unique (idempotency_key),
  -- once-per-business-event for the terminal kinds
  constraint ledger_txn_kind_ref_uq unique (kind, reference)
    deferrable initially immediate,
  constraint ledger_txn_admin_reason_ck check (
    kind <> 'admin_adjustment' or (created_by is not null and metadata ? 'reason')
  )
);
create index if not exists idx_ledger_txn_reference on public.ledger_transactions (reference);
create index if not exists idx_ledger_txn_created_at on public.ledger_transactions (created_at desc);

alter table public.ledger_transactions enable row level security;
create policy "ledger_txn_read_admin" on public.ledger_transactions for select
  using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.ledger_transactions from anon, authenticated;

create table if not exists public.ledger_entries (
  id             uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.ledger_transactions(id) on delete restrict,
  account_id     uuid not null references public.ledger_accounts(id) on delete restrict,
  direction      public.ledger_side not null,
  amount_minor   bigint not null check (amount_minor > 0),
  created_at     timestamptz not null default now()
);
create index if not exists idx_ledger_entries_account on public.ledger_entries (account_id);
create index if not exists idx_ledger_entries_txn on public.ledger_entries (transaction_id);

alter table public.ledger_entries enable row level security;
create policy "ledger_entries_read_own_or_admin" on public.ledger_entries for select
  using (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.ledger_accounts a
               where a.id = ledger_entries.account_id and a.owner_user_id = auth.uid())
  );
revoke insert, update, delete on public.ledger_entries from anon, authenticated;

-- ── immutability ────────────────────────────────────────────────────────────
create or replace function public.ledger_block_mutation()
returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
begin
  raise exception '% is append-only (attempted %)', tg_table_name, tg_op using errcode = '0A000';
end $$;

drop trigger if exists trg_ledger_txn_immutable on public.ledger_transactions;
create trigger trg_ledger_txn_immutable before update or delete on public.ledger_transactions
  for each row execute function public.ledger_block_mutation();

drop trigger if exists trg_ledger_entries_immutable on public.ledger_entries;
create trigger trg_ledger_entries_immutable before update or delete on public.ledger_entries
  for each row execute function public.ledger_block_mutation();

-- ── balance must net to zero per transaction (I1) ───────────────────────────
create or replace function public.ledger_assert_balanced()
returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp as $$
declare
  v_txn uuid := coalesce(new.transaction_id, old.transaction_id);
  v_debit bigint;
  v_credit bigint;
  v_n int;
begin
  select
    coalesce(sum(amount_minor) filter (where direction = 'debit'), 0),
    coalesce(sum(amount_minor) filter (where direction = 'credit'), 0),
    count(*)
  into v_debit, v_credit, v_n
  from public.ledger_entries where transaction_id = v_txn;

  if v_n < 2 then
    raise exception 'ledger transaction % has % entries (need >= 2)', v_txn, v_n using errcode = 'P0001';
  end if;
  if v_debit <> v_credit then
    raise exception 'ledger transaction % unbalanced: debit=% credit=%', v_txn, v_debit, v_credit using errcode = 'P0001';
  end if;
  return null;
end $$;

drop trigger if exists trg_ledger_balanced on public.ledger_entries;
create constraint trigger trg_ledger_balanced
  after insert on public.ledger_entries
  deferrable initially deferred
  for each row execute function public.ledger_assert_balanced();

-- ── balance view + hot-path helpers ────────────────────────────────────────
create or replace view public.ledger_account_balances as
  select a.id as account_id, a.kind, a.owner_user_id, a.tournament_id, a.currency,
         coalesce(sum(case when e.direction = a.normal_side then e.amount_minor
                           else -e.amount_minor end), 0)::bigint as balance_minor
  from public.ledger_accounts a
  left join public.ledger_entries e on e.account_id = a.id
  group by a.id;

-- `use_double_entry` gate: until backfill is signed off, spendable balance is
-- read from the (now locked, append-only) pulsepoints_ledger.
create or replace function public.user_spendable_balance(p_user_id uuid default auth.uid())
returns bigint language plpgsql stable
security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_use_de boolean; v_bal bigint;
begin
  select public.platform_flag('use_double_entry') into v_use_de;
  if coalesce(v_use_de, false) then
    select coalesce(b.balance_minor, 0) into v_bal
    from public.ledger_accounts a
    left join public.ledger_account_balances b on b.account_id = a.id
    where a.kind = 'user_available' and a.owner_user_id = p_user_id;
    return coalesce(v_bal, 0);
  else
    select coalesce(sum(delta), 0) into v_bal
    from public.pulsepoints_ledger where user_id = p_user_id;
    return coalesce(v_bal, 0);
  end if;
end $$;

revoke all on function public.user_spendable_balance(uuid) from public;
grant execute on function public.user_spendable_balance(uuid) to authenticated, service_role;

-- register the new flag (default OFF)
insert into public.platform_flags (key, enabled, description)
values ('use_double_entry', false, 'When true, money RPCs post ledger_transactions and balances read from the double-entry ledger. Flip only after backfill + reconciliation sign-off.')
on conflict (key) do nothing;

-- ── internal: post a balanced transaction ──────────────────────────────────
-- p_legs: jsonb array of {account_id, direction, amount_minor}. Caller resolves
-- account ids via get_or_create_user_account() / get_tournament_escrow() etc.
create or replace function public.post_ledger_transaction(
  p_kind            public.ledger_txn_kind,
  p_idempotency_key text,
  p_legs            jsonb,
  p_reference       text default null,
  p_created_by      uuid default auth.uid(),
  p_metadata        jsonb default '{}'::jsonb
)
returns public.ledger_transactions
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_txn public.ledger_transactions;
  v_leg jsonb;
  v_existing public.ledger_transactions;
  v_dr bigint := 0;
  v_cr bigint := 0;
  v_n  int := 0;
begin
  if p_idempotency_key is null or length(p_idempotency_key) = 0 then
    raise exception 'post_ledger_transaction: idempotency_key is required' using errcode = 'P0001';
  end if;

  -- idempotent replay
  select * into v_existing from public.ledger_transactions where idempotency_key = p_idempotency_key;
  if found then
    return v_existing;
  end if;

  -- Pre-validate the legs so an unbalanced call fails HERE with a clear error
  -- rather than at commit (and can't be confused with an idempotency race).
  for v_leg in select * from jsonb_array_elements(p_legs)
  loop
    v_n := v_n + 1;
    if (v_leg->>'amount_minor')::bigint <= 0 then
      raise exception 'post_ledger_transaction: non-positive leg amount' using errcode = 'P0001';
    end if;
    if (v_leg->>'direction') = 'debit'
      then v_dr := v_dr + (v_leg->>'amount_minor')::bigint;
      else v_cr := v_cr + (v_leg->>'amount_minor')::bigint;
    end if;
  end loop;
  if v_n < 2 then
    raise exception 'post_ledger_transaction: need >= 2 legs, got %', v_n using errcode = 'P0001';
  end if;
  if v_dr <> v_cr then
    raise exception 'post_ledger_transaction: unbalanced (debit=% credit=%)', v_dr, v_cr using errcode = 'P0001';
  end if;

  begin
    insert into public.ledger_transactions (kind, reference, idempotency_key, created_by, metadata)
    values (p_kind, p_reference, p_idempotency_key, p_created_by, coalesce(p_metadata, '{}'::jsonb))
    returning * into v_txn;
  exception
    when unique_violation then
      -- Which unique? If it's the idempotency key, this is a legitimate race —
      -- return the winner. Any OTHER unique (e.g. kind+reference already used)
      -- is a real caller error and MUST propagate.
      select * into v_existing from public.ledger_transactions where idempotency_key = p_idempotency_key;
      if found then
        return v_existing;
      end if;
      raise;   -- (kind, reference) collision or similar — do not swallow
  end;

  for v_leg in select * from jsonb_array_elements(p_legs)
  loop
    insert into public.ledger_entries (transaction_id, account_id, direction, amount_minor)
    values (
      v_txn.id,
      (v_leg->>'account_id')::uuid,
      (v_leg->>'direction')::public.ledger_side,
      (v_leg->>'amount_minor')::bigint
    );
  end loop;

  -- deferred constraint trigger re-checks balance at commit as a backstop.
  return v_txn;
end $$;

revoke all on function public.post_ledger_transaction(public.ledger_txn_kind, text, jsonb, text, uuid, jsonb) from public;
-- service_role only — no direct client access. RPCs call it internally.
grant execute on function public.post_ledger_transaction(public.ledger_txn_kind, text, jsonb, text, uuid, jsonb) to service_role;

create or replace function public.get_or_create_user_account(
  p_user_id uuid, p_kind public.ledger_account_kind
)
returns uuid language plpgsql
security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_id uuid;
begin
  if p_kind not in ('user_available','user_pending') then
    raise exception 'get_or_create_user_account: bad kind %', p_kind;
  end if;
  select id into v_id from public.ledger_accounts where kind = p_kind and owner_user_id = p_user_id;
  if v_id is null then
    insert into public.ledger_accounts (kind, normal_side, owner_user_id)
    values (p_kind, 'credit', p_user_id)
    on conflict (kind, owner_user_id) where owner_user_id is not null do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from public.ledger_accounts where kind = p_kind and owner_user_id = p_user_id;
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.get_tournament_escrow(p_tournament_id uuid)
returns uuid language plpgsql
security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from public.ledger_accounts where kind = 'tournament_escrow' and tournament_id = p_tournament_id;
  if v_id is null then
    insert into public.ledger_accounts (kind, normal_side, tournament_id)
    values ('tournament_escrow', 'credit', p_tournament_id)
    on conflict (kind, tournament_id) where tournament_id is not null do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from public.ledger_accounts where kind = 'tournament_escrow' and tournament_id = p_tournament_id;
    end if;
  end if;
  return v_id;
end $$;

revoke all on function public.get_or_create_user_account(uuid, public.ledger_account_kind) from public;
revoke all on function public.get_tournament_escrow(uuid) from public;
grant execute on function public.get_or_create_user_account(uuid, public.ledger_account_kind) to service_role;
grant execute on function public.get_tournament_escrow(uuid) to service_role;
