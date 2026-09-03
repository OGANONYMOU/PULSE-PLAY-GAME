-- ============================================================================
-- Phase 8 — Scheduled integrity jobs
-- ----------------------------------------------------------------------------
-- Wires the stale-result / dispute-window / reconciliation / invariant checks
-- to pg_cron. Every job is idempotent, takes an advisory lock so runs never
-- overlap, and records to public.job_runs for alerting (docs/operations/monitoring.md).
--
-- Requires the `pg_cron` extension (Supabase: enable in Dashboard → Database →
-- Extensions) and, for reconcile_* , `pg_net`. The DO blocks below no-op
-- cleanly if an extension is absent so the migration still applies.
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

create table if not exists public.job_runs (
  id          bigint generated always as identity primary key,
  job_name    text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz null,
  ok          boolean null,
  counts      jsonb not null default '{}'::jsonb,
  error       text null
);
create index if not exists idx_job_runs_recent on public.job_runs (job_name, started_at desc);
alter table public.job_runs enable row level security;
create policy "job_runs_admin_read" on public.job_runs for select using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.job_runs from anon, authenticated;

-- wrapper: run body under an advisory lock, record the outcome
create or replace function public.run_job(p_name text, p_sql text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_id bigint; v_lock bigint := hashtext(p_name);
begin
  if not pg_try_advisory_lock(v_lock) then return; end if;  -- another run in progress
  insert into public.job_runs (job_name) values (p_name) returning id into v_id;
  begin
    execute p_sql;
    update public.job_runs set finished_at = now(), ok = true where id = v_id;
  exception when others then
    update public.job_runs set finished_at = now(), ok = false, error = sqlerrm where id = v_id;
  end;
  perform pg_advisory_unlock(v_lock);
end $$;

-- ── job bodies ─────────────────────────────────────────────────────────────

-- 1. Close registration when the window passes.
create or replace function public.job_lock_due_tournaments()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record;
begin
  for r in
    select id from public.tournaments
    where financial_state = 'registration_open'
      and registration_closes is not null
      and now() > registration_closes
  loop
    perform public.advance_tournament_financial_state(r.id, 'locked');
  end loop;
end $$;

-- 2. Auto-cancel entry-fee tournaments that locked under min_participants.
create or replace function public.job_autocancel_underfilled()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record; v_n int;
begin
  for r in
    select t.id, t.min_participants
    from public.tournaments t
    where t.financial_state = 'locked' and t.funding_model = 'entry_fee'
  loop
    select count(*) into v_n from public.tournament_participants
    where tournament_id = r.id and status not in ('withdrawn','dropped');
    if v_n < r.min_participants then
      perform public.advance_tournament_financial_state(r.id, 'refund_pending');
      -- refund_tournament is admin-gated; a system refund variant is added in a
      -- follow-up. For now this surfaces the tournament for an operator.
      insert into public.job_runs (job_name, ok, counts, finished_at)
      values ('autocancel_flag', true, jsonb_build_object('tournament_id', r.id, 'participants', v_n), now());
    end if;
  end loop;
end $$;

-- 3. Move locked -> settlement_pending once the dispute window is closed.
create or replace function public.job_open_settlement_window()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record;
begin
  for r in
    select t.id
    from public.tournaments t
    where t.financial_state = 'locked'
      and not exists (
        select 1 from public.matches m
        where m.tournament_id = t.id and m.status <> 'completed'
      )
      and coalesce(
        (select max(m.updated_at) from public.matches m where m.tournament_id = t.id),
        t.date
      ) + t.result_dispute_window < now()
      and not exists (
        select 1 from public.disputes d
        where d.tournament_id = t.id and d.status not in ('resolved','rejected','closed')
      )
  loop
    perform public.advance_tournament_financial_state(r.id, 'settlement_pending');
  end loop;
end $$;

-- 4. Invariant checks — write a failing job_run row (=> alert) on any breach.
create or replace function public.job_invariant_checks()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_neg int; v_unbal int; v_escrow_neg int;
begin
  select count(*) into v_neg
  from public.ledger_account_balances
  where kind in ('user_available','tournament_escrow','payout_pending') and balance_minor < 0;

  select count(*) into v_unbal from (
    select transaction_id
    from public.ledger_entries
    group by transaction_id
    having sum(case when direction='debit' then amount_minor else -amount_minor end) <> 0
  ) x;

  select count(*) into v_escrow_neg
  from public.ledger_account_balances where kind='tournament_escrow' and balance_minor < 0;

  if v_neg > 0 or v_unbal > 0 or v_escrow_neg > 0 then
    raise exception 'INVARIANT BREACH negative_balances=% unbalanced_txns=% negative_escrow=%',
      v_neg, v_unbal, v_escrow_neg;
  end if;
end $$;

-- 5. Reconcile pending payments / stuck payouts against Paystack (needs pg_net).
create or replace function public.job_reconcile_payments()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record; v_url text; v_key text;
begin
  if to_regproc('net.http_post') is null then
    raise notice 'pg_net not available; skipping reconcile';
    return;
  end if;
  select value->>'functions_url' into v_url from public.platform_settings where key = 'infra';
  select value->>'service_key'   into v_key from public.platform_settings where key = 'infra';
  if v_url is null then raise notice 'infra settings missing; skipping'; return; end if;

  for r in
    select provider_reference from public.payments
    where status = 'pending' and created_at < now() - interval '15 minutes'
    limit 100
  loop
    perform net.http_post(
      url := v_url || '/paystack-verify',
      headers := jsonb_build_object('Authorization','Bearer '||v_key,'Content-Type','application/json'),
      body := jsonb_build_object('reference', r.provider_reference)
    );
  end loop;
end $$;

revoke all on function public.run_job(text, text) from public;
revoke all on function public.job_lock_due_tournaments() from public;
revoke all on function public.job_autocancel_underfilled() from public;
revoke all on function public.job_open_settlement_window() from public;
revoke all on function public.job_invariant_checks() from public;
revoke all on function public.job_reconcile_payments() from public;

-- ── schedule (only if pg_cron is present) ─────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pp_lock_due',        '*/5 * * * *',  $j$select public.run_job('lock_due_tournaments','select public.job_lock_due_tournaments()')$j$);
    perform cron.schedule('pp_autocancel',      '*/10 * * * *', $j$select public.run_job('autocancel_underfilled','select public.job_autocancel_underfilled()')$j$);
    perform cron.schedule('pp_settlement_win',  '*/10 * * * *', $j$select public.run_job('open_settlement_window','select public.job_open_settlement_window()')$j$);
    perform cron.schedule('pp_invariants',      '*/5 * * * *',  $j$select public.run_job('invariant_checks','select public.job_invariant_checks()')$j$);
    perform cron.schedule('pp_reconcile',       '*/10 * * * *', $j$select public.run_job('reconcile_payments','select public.job_reconcile_payments()')$j$);
  else
    raise notice 'pg_cron not installed — enable it and re-run the schedule block';
  end if;
end $$;
