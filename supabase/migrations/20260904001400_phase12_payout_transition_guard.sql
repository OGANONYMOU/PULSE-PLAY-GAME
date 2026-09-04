-- ============================================================================
-- Phase 12 — formal payout state machine + DB-enforced transition guard
-- ----------------------------------------------------------------------------
-- PART H. The payout RPCs already check state before acting, but nothing
-- stopped a stray UPDATE from doing an illegal jump (completed -> processing,
-- failed -> paid, etc.). This adds a single authority for legal transitions and
-- a BEFORE UPDATE trigger that rejects anything else.
--
-- Allowed transitions:
--   requested          -> validation_pending | rejected
--   validation_pending -> review_required | approved | rejected
--   review_required    -> approved | rejected
--   approved           -> processing | rejected
--   processing         -> paid | failed | reversed
--   failed             -> (terminal; a NEW payout_request is required to retry)
--   reversed           -> (terminal)
--   paid               -> reversed        (chargeback / clawback only)
--   rejected           -> (terminal)
--
-- Terminal: paid* , failed, reversed, rejected      (*paid can still -> reversed)
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

create or replace function public.payout_transition_ok(p_from public.payout_state, p_to public.payout_state)
returns boolean
language sql
immutable
as $$
  select (p_from, p_to) in (
    ('requested','validation_pending'), ('requested','rejected'),
    ('validation_pending','review_required'), ('validation_pending','approved'), ('validation_pending','rejected'),
    ('review_required','approved'), ('review_required','rejected'),
    ('approved','processing'), ('approved','rejected'),
    ('processing','paid'), ('processing','failed'), ('processing','reversed'),
    ('paid','reversed')
  );
$$;

create or replace function public.payout_state_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.state is distinct from old.state
     and not public.payout_transition_ok(old.state, new.state) then
    raise exception 'illegal payout_requests transition % -> % (id %)', old.state, new.state, old.id
      using errcode = '0A000';
  end if;
  -- once money has been reserved, pp_amount / amount_kobo / user_id are frozen
  if old.state <> 'requested' then
    if new.pp_amount   is distinct from old.pp_amount   then raise exception 'pp_amount is frozen after request'; end if;
    if new.amount_kobo is distinct from old.amount_kobo then raise exception 'amount_kobo is frozen after request'; end if;
    if new.user_id     is distinct from old.user_id     then raise exception 'user_id is frozen'; end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_payout_state_guard on public.payout_requests;
create trigger trg_payout_state_guard
  before update on public.payout_requests
  for each row execute function public.payout_state_guard();

-- Also freeze the amount columns on the *reserve* txn linkage: once
-- reserve_txn_id is set it must not change (it ties the money to the ledger).
create or replace function public.payout_txn_link_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if old.reserve_txn_id is not null and new.reserve_txn_id is distinct from old.reserve_txn_id then
    raise exception 'reserve_txn_id is immutable once set';
  end if;
  if old.debit_txn_id is not null and new.debit_txn_id is distinct from old.debit_txn_id then
    raise exception 'debit_txn_id is immutable once set';
  end if;
  if old.settle_txn_id is not null and new.settle_txn_id is distinct from old.settle_txn_id then
    raise exception 'settle_txn_id is immutable once set';
  end if;
  return new;
end $$;

drop trigger if exists trg_payout_txn_link_guard on public.payout_requests;
create trigger trg_payout_txn_link_guard
  before update on public.payout_requests
  for each row execute function public.payout_txn_link_guard();
