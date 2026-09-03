-- ============================================================================
-- Phase 12 — fix: secrets must not live in a world-readable table; wire alerts
-- ----------------------------------------------------------------------------
-- Adversarial review findings:
--
--  P0  platform_settings has policy USING (true) — world readable. The Phase 8
--      reconcile job was written to read a 'service_key' from it. Any
--      authenticated user could then read the service-role key. FIX: restrict
--      platform_settings reads to non-sensitive keys, and move infra/alert
--      config to ops_config (admin-read, service_role-write). Secrets proper
--      (Paystack, service role) stay ONLY in Edge Function secrets / Vault and
--      are never stored in a table at all.
--
--  P1  invariant breaches write a failing job_runs row that nothing reads. FIX:
--      notify_ops() posts to a configurable webhook via pg_net; run_job() calls
--      it on failure.
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

-- 1. Lock down platform_settings reads.
drop policy if exists "settings_public_read" on public.platform_settings;
create policy "settings_public_read" on public.platform_settings for select
  using (key in ('purchase','payout','platform','prize_distribution_default'));
create policy "settings_admin_read" on public.platform_settings for select
  using (public.is_platform_admin(auth.uid()));

-- 2. ops_config — never client-readable. Holds the alert webhook + the
--    functions base URL used by cron jobs. Does NOT hold the service-role key:
--    pg_net calls into our own Edge Functions authenticate with a dedicated
--    low-privilege "cron" bearer minted for that purpose, set here.
create table if not exists public.ops_config (
  key   text primary key,
  value text not null,
  updated_by uuid null references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.ops_config enable row level security;
create policy "ops_config_admin_read" on public.ops_config for select
  using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.ops_config from anon, authenticated;

comment on table public.ops_config is
  'Operational config for server-side jobs. Admin-read only. Never store the service-role key or Paystack secret here — those belong in Edge Function secrets / Supabase Vault.';

-- seed empty so ops can fill via a definer setter or the SQL editor
insert into public.ops_config (key, value) values
  ('alert_webhook_url', ''),      -- Slack/PagerDuty incoming webhook
  ('functions_base_url', ''),     -- https://<ref>.functions.supabase.co
  ('cron_bearer', '')             -- low-privilege token accepted by reconcile fns
on conflict (key) do nothing;

create or replace function public.set_ops_config(p_key text, p_value text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.is_platform_super_admin(auth.uid()) then
    raise exception 'set_ops_config: SUPER_ADMIN required' using errcode = '42501';
  end if;
  insert into public.ops_config (key, value, updated_by, updated_at)
  values (p_key, p_value, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = auth.uid(), updated_at = now();
end $$;
revoke all on function public.set_ops_config(text, text) from public;
grant execute on function public.set_ops_config(text, text) to authenticated;

-- 3. notify_ops — best-effort outbound alert. No-op if pg_net absent or URL unset.
create or replace function public.notify_ops(p_severity text, p_title text, p_body jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_url text;
begin
  if to_regproc('net.http_post') is null then return; end if;
  select value into v_url from public.ops_config where key = 'alert_webhook_url';
  if coalesce(v_url,'') = '' then return; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type','application/json'),
    body := jsonb_build_object(
      'severity', p_severity,
      'title', p_title,
      'detail', p_body,
      'source', 'pulseplay-db',
      'at', now()
    )
  );
exception when others then
  null;  -- alerting must never break the job it is reporting on
end $$;
revoke all on function public.notify_ops(text, text, jsonb) from public;
grant execute on function public.notify_ops(text, text, jsonb) to service_role;

-- 4. run_job(): alert on failure.
create or replace function public.run_job(p_name text, p_sql text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_id bigint; v_lock bigint := hashtext(p_name); v_err text;
begin
  if not pg_try_advisory_lock(v_lock) then return; end if;
  insert into public.job_runs (job_name) values (p_name) returning id into v_id;
  begin
    execute p_sql;
    update public.job_runs set finished_at = now(), ok = true where id = v_id;
  exception when others then
    v_err := sqlerrm;
    update public.job_runs set finished_at = now(), ok = false, error = v_err where id = v_id;
    perform public.notify_ops('critical', 'scheduled job failed: ' || p_name,
                              jsonb_build_object('job', p_name, 'error', v_err, 'run_id', v_id));
  end;
  perform pg_advisory_unlock(v_lock);
end $$;

-- 5. reconcile job: use ops_config, not platform_settings/service key.
create or replace function public.job_reconcile_payments()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare r record; v_url text; v_bearer text;
begin
  if to_regproc('net.http_post') is null then raise notice 'pg_net absent'; return; end if;
  select value into v_url    from public.ops_config where key = 'functions_base_url';
  select value into v_bearer from public.ops_config where key = 'cron_bearer';
  if coalesce(v_url,'') = '' then raise notice 'functions_base_url unset'; return; end if;

  for r in
    select provider_reference from public.payments
    where status = 'pending' and created_at < now() - interval '15 minutes'
    limit 100
  loop
    perform net.http_post(
      url := v_url || '/paystack-verify',
      headers := jsonb_build_object('Authorization','Bearer '||v_bearer,'Content-Type','application/json'),
      body := jsonb_build_object('reference', r.provider_reference)
    );
  end loop;

  -- stuck payouts too
  for r in
    select provider_transfer from public.payout_requests
    where state = 'processing' and updated_at < now() - interval '2 hours'
      and provider_transfer is not null
    limit 100
  loop
    perform net.http_post(
      url := v_url || '/paystack-payout-status',
      headers := jsonb_build_object('Authorization','Bearer '||v_bearer,'Content-Type','application/json'),
      body := jsonb_build_object('transfer_code', r.provider_transfer)
    );
  end loop;
end $$;

revoke all on function public.run_job(text, text) from public;
revoke all on function public.job_reconcile_payments() from public;
