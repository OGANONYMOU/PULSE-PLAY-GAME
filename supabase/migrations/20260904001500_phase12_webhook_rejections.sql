-- ============================================================================
-- Phase 12 — bound the webhook invalid-signature surface (PART G / B13)
-- ----------------------------------------------------------------------------
-- paystack-webhook previously inserted a full payment_events row for EVERY
-- request, including forged ones, before checking the signature — an unbounded
-- write amplification / storage-bloat vector.
--
-- New model:
--   * valid, authentic events  -> payment_events (as before)
--   * invalid-signature hits   -> webhook_rejections, one row per (day, reason),
--                                 count incremented. Bounded regardless of load.
-- Monitoring alerts on webhook_rejections.count crossing a threshold.
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

create table if not exists public.webhook_rejections (
  day        date not null default (now() at time zone 'utc')::date,
  provider   text not null default 'paystack',
  reason     text not null,                 -- 'invalid_signature' | 'malformed' | 'unknown_reference'
  count      bigint not null default 0,
  last_seen  timestamptz not null default now(),
  sample     jsonb null,                    -- first offending payload of the day (truncated by the fn)
  primary key (day, provider, reason)
);
alter table public.webhook_rejections enable row level security;
create policy "webhook_rejections_admin_read" on public.webhook_rejections for select
  using (public.is_platform_admin(auth.uid()));
revoke insert, update, delete on public.webhook_rejections from anon, authenticated;

create or replace function public.record_webhook_rejection(p_reason text, p_sample jsonb default null)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare v_count bigint;
begin
  insert into public.webhook_rejections (day, provider, reason, count, last_seen, sample)
  values ((now() at time zone 'utc')::date, 'paystack', p_reason, 1, now(), left(p_sample::text, 2000)::jsonb)
  on conflict (day, provider, reason) do update
    set count = public.webhook_rejections.count + 1,
        last_seen = now()
  returning count into v_count;

  -- page on a burst
  if v_count in (10, 100, 1000) then
    perform public.notify_ops('warning', 'webhook rejections: ' || p_reason,
                              jsonb_build_object('reason', p_reason, 'count_today', v_count));
  end if;
  return v_count;
end $$;

revoke all on function public.record_webhook_rejection(text, jsonb) from public;
grant execute on function public.record_webhook_rejection(text, jsonb) to service_role;
