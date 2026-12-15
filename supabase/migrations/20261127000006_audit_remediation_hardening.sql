-- Phase 8 Audit Remediation Hardening (AUD-001, AUD-002, AUD-003, AUD-004)
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── AUD-001: Restrict public.pulsepoints_balances to owner or staff only ──────
create or replace view public.pulsepoints_balances as
  select user_id,
         coalesce(sum(delta), 0::bigint) as balance
    from public.pulsepoints_ledger
   where user_id = auth.uid()
      or public.is_staff()
   group by user_id;

revoke all on public.pulsepoints_balances from public, anon;
grant select on public.pulsepoints_balances to authenticated, service_role;

-- ── AUD-002: Enforce 5 MB & image-only MIME allowlist on public avatars bucket ─
update storage.buckets
   set file_size_limit    = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';

-- ── AUD-003: Sync public.audit_log -> public.audit_logs (eliminates split-brain)
do $$
begin
  if to_regclass('public.audit_log') is not null and to_regclass('public.audit_logs') is not null then
    create or replace function public.sync_audit_log_to_audit_logs()
    returns trigger
    language plpgsql
    security definer
    set search_path = public, pg_temp
    as $f$
    begin
      insert into public.audit_logs (
        actor_id, action, target_type, target_id, meta, metadata,
        created_at, ip_address, user_agent, severity, is_reversible
      )
      values (
        new.actor_id,
        new.action,
        new.entity_type,
        coalesce(new.entity_id::text, ''),
        coalesce(new.data, '{}'::jsonb),
        coalesce(new.data, '{}'::jsonb),
        coalesce(new.ts, now()),
        host(new.ip),
        new.user_agent,
        'info',
        false
      );
      return new;
    end;
    $f$;

    revoke all on function public.sync_audit_log_to_audit_logs() from public, anon, authenticated;
    grant execute on function public.sync_audit_log_to_audit_logs() to service_role;

    drop trigger if exists trg_sync_audit_log_to_audit_logs on public.audit_log;
    create trigger trg_sync_audit_log_to_audit_logs
      after insert on public.audit_log
      for each row execute function public.sync_audit_log_to_audit_logs();

    -- One-time idempotent backfill if audit_logs is currently empty
    if not exists (select 1 from public.audit_logs limit 1) then
      insert into public.audit_logs (
        actor_id, action, target_type, target_id, meta, metadata,
        created_at, ip_address, user_agent, severity, is_reversible
      )
      select
        actor_id,
        action,
        entity_type,
        coalesce(entity_id::text, ''),
        coalesce(data, '{}'::jsonb),
        coalesce(data, '{}'::jsonb),
        coalesce(ts, now()),
        host(ip),
        user_agent,
        'info',
        false
      from public.audit_log;
    end if;
  end if;
end $$;

-- ── AUD-004: Revoke anon EXECUTE on auto_expire_tournaments() ─────────────────
do $$
begin
  if to_regprocedure('public.auto_expire_tournaments()') is not null then
    revoke all on function public.auto_expire_tournaments() from public, anon;
    grant execute on function public.auto_expire_tournaments() to authenticated, service_role;
  end if;
end $$;

commit;
