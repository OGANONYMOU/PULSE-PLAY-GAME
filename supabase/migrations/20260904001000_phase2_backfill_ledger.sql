-- ============================================================================
-- Phase 2 (cont.) — Legacy pulsepoints_ledger  ->  double-entry backfill
-- ----------------------------------------------------------------------------
-- Implements docs/runbooks/ledger-reconciliation.md as an idempotent migration.
--
-- SAFETY: the pre-Phase-1 pulsepoints_ledger had an open INSERT policy (P0-1),
-- so raw sum(delta) may include minted PulsePoints. This backfill therefore
-- credits ONLY value it can attribute to a system event, and quarantines
-- everything else for human review instead of migrating it.
--
-- Attributable (migrated):
--   ref_type in ('tournament_entry','tournament_refund','tournament_win',
--                'tournament_join','purchase','payout','admin_adjustment')
--   OR reason ILIKE 'Joined tournament%' / 'Entry fee:%' / 'Refund:%'
--        / 'Tournament win:%'
-- Everything else -> ledger_backfill_review (NOT credited).
--
-- Rerunnable: one admin_adjustment txn per user, keyed 'backfill:v1:<uid>'.
-- Running twice credits nothing extra (post_ledger_transaction is idempotent).
--
-- PRODUCTION reconciliation against the real dataset is BLOCKED — ENVIRONMENT
-- for this pass (no DB access here). This migration + its pgTAP test
-- (supabase/tests/backfill_test.sql) prove the logic against fixtures.
-- ============================================================================

create table if not exists public.ledger_backfill_review (
  user_id        uuid not null references public.profiles(id) on delete cascade,
  legacy_total   bigint not null,          -- raw sum(delta)
  attributed     bigint not null,          -- portion we could tie to a system event
  quarantined    bigint not null,          -- legacy_total - attributed (needs review)
  reviewed       boolean not null default false,
  reviewer_id    uuid null references public.profiles(id),
  reviewer_note  text null,
  created_at     timestamptz not null default now(),
  primary key (user_id)
);
alter table public.ledger_backfill_review enable row level security;
create policy "backfill_review_admin_read" on public.ledger_backfill_review for select
  using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.ledger_backfill_review from anon, authenticated;

-- ── the backfill ───────────────────────────────────────────────────────────
create or replace function public.run_ledger_backfill_v1()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  r            record;
  v_users      int := 0;
  v_credited   int := 0;
  v_value      bigint := 0;
  v_quarant    bigint := 0;
  v_adj_acct   uuid;
begin
  if not public.is_platform_super_admin(auth.uid()) then
    raise exception 'run_ledger_backfill_v1: SUPER_ADMIN required' using errcode = '42501';
  end if;

  select id into v_adj_acct from public.ledger_accounts where kind = 'admin_adjustment';

  for r in
    select
      l.user_id,
      coalesce(sum(l.delta), 0) as legacy_total,
      coalesce(sum(l.delta) filter (where
        l.ref_type in ('tournament_entry','tournament_refund','tournament_win',
                       'tournament_join','purchase','payout','admin_adjustment')
        or l.reason ilike 'Joined tournament%'
        or l.reason ilike 'Entry fee:%'
        or l.reason ilike 'Refund:%'
        or l.reason ilike 'Tournament win:%'
      ), 0) as attributed
    from public.pulsepoints_ledger l
    group by l.user_id
  loop
    v_users := v_users + 1;

    -- reviewed defaults false. A net-negative attributed sum is an anomaly that
    -- must stay flagged for review even across reruns.
    insert into public.ledger_backfill_review (user_id, legacy_total, attributed, quarantined)
    values (r.user_id, r.legacy_total, r.attributed, r.legacy_total - r.attributed)
    on conflict (user_id) do update
      set legacy_total = excluded.legacy_total,
          attributed   = excluded.attributed,
          quarantined  = excluded.quarantined,
          reviewed     = case when excluded.attributed < 0 then false
                              else public.ledger_backfill_review.reviewed end;

    v_quarant := v_quarant + (r.legacy_total - r.attributed);

    -- Only credit a positive, attributable opening balance.
    if r.attributed > 0 then
      perform public.post_ledger_transaction(
        'admin_adjustment',
        'backfill:v1:' || r.user_id,
        jsonb_build_array(
          jsonb_build_object('account_id', v_adj_acct, 'direction','debit',  'amount_minor', r.attributed),
          jsonb_build_object('account_id', public.get_or_create_user_account(r.user_id,'user_available'),
                             'direction','credit', 'amount_minor', r.attributed)
        ),
        'backfill:v1:' || r.user_id,
        auth.uid(),
        jsonb_build_object('reason','phase2 opening balance backfill v1',
                           'legacy_total', r.legacy_total,
                           'quarantined', r.legacy_total - r.attributed)
      );
      v_credited := v_credited + 1;
      v_value := v_value + r.attributed;
    end if;
  end loop;

  return jsonb_build_object(
    'users_seen', v_users,
    'users_credited', v_credited,
    'value_credited', v_value,
    'value_quarantined', v_quarant
  );
end $$;

revoke all on function public.run_ledger_backfill_v1() from public;
grant execute on function public.run_ledger_backfill_v1() to service_role;   -- run via a trusted job, not the client

-- ── reconciliation views (used by docs/runbooks/ledger-reconciliation.md) ──
create or replace view public.v_backfill_reconciliation as
  select
    (select coalesce(sum(delta),0) from public.pulsepoints_ledger)                     as legacy_total,
    (select coalesce(sum(attributed),0)  from public.ledger_backfill_review)           as attributed_total,
    (select coalesce(sum(quarantined),0) from public.ledger_backfill_review)           as quarantined_total,
    (select coalesce(sum(balance_minor),0) from public.ledger_account_balances
       where kind = 'user_available')                                                 as user_available_total,
    (select count(*) from public.ledger_backfill_review where not reviewed and quarantined <> 0) as unreviewed_quarantines;

comment on view public.v_backfill_reconciliation is
  'legacy_total should equal attributed_total + quarantined_total. user_available_total should equal attributed_total (before any post-backfill activity). unreviewed_quarantines must reach 0 before pp_redemption_enabled is turned on.';
