-- ============================================================================
-- Phase 12 — explicit server-authoritative operating mode
-- ----------------------------------------------------------------------------
-- We now have substantial payment/payout code that has NEVER been integration
-- tested. Money must fail closed at more than one independent gate so that
-- flipping a single flag in an unsafe environment cannot enable real money.
--
--   Gate 1: operating_mode_real_money   (this migration; default FALSE)
--   Gate 2: real_money_enabled          (Phase 0; default FALSE)
--   Gate 3: the specific capability flag (pp_purchase_enabled, etc.)
--
-- A money-movement capability is live ONLY when all three are true.
-- platform_flag() enforces this centrally; require_real_money_mode() is a
-- one-line guard for RPC/function bodies.
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

insert into public.platform_flags (key, enabled, description) values
  ('operating_mode_real_money', false,
   'MASTER operating mode. FALSE = PLAY_MONEY: no purchase, redemption, paid entry, escrow funding, settlement payout, or payout transfer, regardless of any other flag. Set TRUE only after the full staging money lifecycle passes and compliance sign-off is recorded.')
on conflict (key) do nothing;

-- Recreate platform_flag(): money-movement keys now require BOTH
-- operating_mode_real_money AND real_money_enabled AND the specific key.
create or replace function public.platform_flag(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_key in ('pp_purchase_enabled', 'pp_redemption_enabled',
                   'paid_registration_enabled', 'payout_processing_enabled',
                   'use_double_entry')
      then coalesce((select f.enabled from public.platform_flags f where f.key = 'operating_mode_real_money'), false)
        and coalesce((select f.enabled from public.platform_flags f where f.key = 'real_money_enabled'), false)
        and coalesce((select f.enabled from public.platform_flags f where f.key = p_key), false)
    else coalesce((select f.enabled from public.platform_flags f where f.key = p_key), false)
  end;
$$;

comment on function public.platform_flag(text) is
  'Capability gate. Money-movement keys (purchase/redemption/paid-entry/payout/use_double_entry) require operating_mode_real_money AND real_money_enabled AND the key itself.';

-- One-line guard for function bodies that must never run in PLAY_MONEY mode.
create or replace function public.require_real_money_mode()
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not coalesce((select enabled from public.platform_flags where key = 'operating_mode_real_money'), false)
     or not coalesce((select enabled from public.platform_flags where key = 'real_money_enabled'), false)
  then
    raise exception 'operation requires REAL_MONEY operating mode (currently PLAY_MONEY)'
      using errcode = 'P0001', hint = 'play_money_mode';
  end if;
end $$;

revoke all on function public.require_real_money_mode() from public;
grant execute on function public.require_real_money_mode() to authenticated, service_role;

-- Server-side block: no paid / cash-prize tournament may be created while in
-- PLAY_MONEY mode. tournaments has no create-RPC (the client inserts directly),
-- so enforce with a trigger — RLS can't see "would this insert imply real money"
-- cleanly across the column set.
create or replace function public.tournaments_block_paid_in_play_money()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if (coalesce(new.entry_fee, 0) <> 0 or coalesce(new.prize_amount, 0) <> 0)
     and not (
       coalesce((select enabled from public.platform_flags where key = 'operating_mode_real_money'), false)
       and coalesce((select enabled from public.platform_flags where key = 'real_money_enabled'), false)
     )
  then
    raise exception 'paid-entry / cash-prize tournaments are disabled in PLAY_MONEY mode (entry_fee=%, prize_amount=%)',
      new.entry_fee, new.prize_amount
      using errcode = 'P0001', hint = 'play_money_mode';
  end if;
  return new;
end $$;

drop trigger if exists trg_tournaments_block_paid on public.tournaments;
create trigger trg_tournaments_block_paid
  before insert or update of entry_fee, prize_amount on public.tournaments
  for each row execute function public.tournaments_block_paid_in_play_money();
