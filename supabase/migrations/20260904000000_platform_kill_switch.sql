-- ============================================================================
-- Phase 0 — Platform kill switch (server-enforced feature flags)
-- ----------------------------------------------------------------------------
-- Adds a single source of truth for enabling/disabling real-money capabilities.
-- Every financial RPC / Edge Function added in Phases 2-5 MUST call
-- public.platform_flag(<key>) and refuse the operation when it returns false.
--
-- This migration is ADDITIVE and non-destructive: it creates one table and two
-- functions. It does not alter existing tables, policies, or data.
--
-- Apply order: run this BEFORE the Phase 1 hardening migration. Safe to run on
-- production as-is.
-- ============================================================================

create table if not exists public.platform_flags (
  key         text        primary key,
  enabled     boolean     not null default false,
  description text        not null default '',
  updated_by  uuid        null references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

comment on table public.platform_flags is
  'Server-enforced platform capability switches. Default deny. Toggled only by SUPER_ADMIN via set_platform_flag().';

alter table public.platform_flags enable row level security;

-- Anyone (including anon) may READ flag state so the UI can render the correct
-- "temporarily unavailable" surface. No client may write.
drop policy if exists "platform_flags_public_read" on public.platform_flags;
create policy "platform_flags_public_read"
  on public.platform_flags for select
  using (true);

-- No INSERT / UPDATE / DELETE policy is defined => writes are denied for anon
-- and authenticated. Writes happen only through set_platform_flag() (definer).

revoke insert, update, delete on public.platform_flags from anon, authenticated;

-- ----------------------------------------------------------------------------
-- Seed: every real-money capability OFF.
-- ----------------------------------------------------------------------------
insert into public.platform_flags (key, enabled, description) values
  ('real_money_enabled',        false, 'Master switch. When false, all PP purchase / redemption / paid entry is refused server-side regardless of the more specific flags.'),
  ('pp_purchase_enabled',       false, 'Allow buying PulsePoints via Paystack.'),
  ('pp_redemption_enabled',     false, 'Allow redeeming PulsePoints to a bank account via Paystack transfers.'),
  ('paid_registration_enabled', false, 'Allow joining tournaments that have entry_fee > 0.'),
  ('payout_processing_enabled', false, 'Allow the payout worker / reconciliation job to move money out.')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- Read helper — used by RPCs, Edge Functions, and the client.
-- real_money_enabled acts as a master gate for the money-movement flags.
-- ----------------------------------------------------------------------------
create or replace function public.platform_flag(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_key in ('pp_purchase_enabled', 'pp_redemption_enabled',
                   'paid_registration_enabled', 'payout_processing_enabled')
      then coalesce((select f.enabled from public.platform_flags f where f.key = 'real_money_enabled'), false)
        and coalesce((select f.enabled from public.platform_flags f where f.key = p_key), false)
    else coalesce((select f.enabled from public.platform_flags f where f.key = p_key), false)
  end;
$$;

comment on function public.platform_flag(text) is
  'Returns whether a platform capability is enabled. Money-movement flags are additionally gated by real_money_enabled.';

revoke all on function public.platform_flag(text) from public;
grant execute on function public.platform_flag(text) to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Write helper — SUPER_ADMIN only. Records who flipped the flag and when.
-- ----------------------------------------------------------------------------
create or replace function public.set_platform_flag(p_key text, p_enabled boolean)
returns public.platform_flags
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_row  public.platform_flags;
begin
  select p.role into v_role from public.profiles p where p.id = auth.uid();
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'set_platform_flag: SUPER_ADMIN required (caller role: %)', coalesce(v_role, 'anon')
      using errcode = '42501';
  end if;

  update public.platform_flags
     set enabled = p_enabled,
         updated_by = auth.uid(),
         updated_at = now()
   where key = p_key
  returning * into v_row;

  if not found then
    raise exception 'set_platform_flag: unknown flag %', p_key using errcode = 'P0002';
  end if;

  -- Best-effort audit trail. Table name differs across historical migrations;
  -- guard so a missing table never blocks an emergency toggle.
  begin
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata, created_at)
    values (auth.uid(), 'platform_flag.set', 'platform_flag', p_key,
            jsonb_build_object('enabled', p_enabled), now());
  exception when undefined_table or undefined_column then
    null;
  end;

  return v_row;
end;
$$;

comment on function public.set_platform_flag(text, boolean) is
  'SUPER_ADMIN-only toggle for platform_flags. Records updated_by / updated_at and best-effort audit row.';

revoke all on function public.set_platform_flag(text, boolean) from public;
grant execute on function public.set_platform_flag(text, boolean) to authenticated;
