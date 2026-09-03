-- ============================================================================
-- Phase 7 — Auth hardening & abuse controls (server-side primitives)
-- ----------------------------------------------------------------------------
-- Generic, reusable guards. They are NOT yet wired into the money RPC bodies —
-- that happens in the consolidated Phase 6 migration, which rewrites
-- join_tournament / request_payout / fund_tournament / create-tournament to
-- call these at the top. Keeping the wiring in one place avoids shadowing the
-- Phase 1/4/5 function definitions from here.
--
-- Frontend items (password-reset UI, "verify your email" prompts, CSP
-- tightening) are tracked in docs/production-readiness/phase7-auth-abuse.md.
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

-- ── rate limiting ───────────────────────────────────────────────────────────
create table if not exists public.rate_limit_hits (
  bucket  text        not null,     -- 'join' | 'payout' | 'create_tournament' | 'dispute' | ...
  subject text        not null,     -- auth.uid()::text, or a hashed IP for anon endpoints
  hit_at  timestamptz not null default now()
);
create index if not exists idx_rate_limit_lookup on public.rate_limit_hits (bucket, subject, hit_at desc);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;   -- definer-only

create or replace function public.rate_limit_check(
  p_bucket text, p_limit int, p_window interval, p_subject text default auth.uid()::text
)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_count int;
begin
  if p_subject is null then
    raise exception 'rate_limit_check: no subject' using errcode = '42501';
  end if;
  delete from public.rate_limit_hits
   where bucket = p_bucket and subject = p_subject and hit_at < now() - (p_window * 5);
  select count(*) into v_count
   from public.rate_limit_hits
   where bucket = p_bucket and subject = p_subject and hit_at > now() - p_window;
  if v_count >= p_limit then
    raise exception 'rate limit exceeded for % (max % per %)', p_bucket, p_limit, p_window
      using errcode = 'P0001', hint = 'slow down';
  end if;
  insert into public.rate_limit_hits (bucket, subject) values (p_bucket, p_subject);
end $$;

-- ── verified email + 18+ gate ──────────────────────────────────────────────
create or replace function public.require_verified_email(p_user_id uuid default auth.uid())
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_confirmed timestamptz;
begin
  select email_confirmed_at into v_confirmed from auth.users where id = p_user_id;
  if v_confirmed is null then
    raise exception 'email verification required' using errcode = 'P0001', hint = 'verify_email';
  end if;
end $$;

create or replace function public.require_age_verified(p_user_id uuid default auth.uid())
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare v_ok boolean; v_dob date;
begin
  select age_verified, dob into v_ok, v_dob from public.kyc_status where user_id = p_user_id;
  if coalesce(v_ok, false) is false then
    raise exception '18+ verification required' using errcode = 'P0001', hint = 'verify_age';
  end if;
  if v_dob is not null and v_dob > (current_date - interval '18 years') then
    raise exception 'must be 18 or older' using errcode = 'P0001';
  end if;
end $$;

revoke all on function public.rate_limit_check(text, int, interval, text) from public;
revoke all on function public.require_verified_email(uuid) from public;
revoke all on function public.require_age_verified(uuid) from public;
grant execute on function public.rate_limit_check(text, int, interval, text) to authenticated, service_role;
grant execute on function public.require_verified_email(uuid) to authenticated, service_role;
grant execute on function public.require_age_verified(uuid) to authenticated, service_role;

comment on function public.rate_limit_check(text, int, interval, text) is
  'Call at the top of a write RPC: perform public.rate_limit_check(''join'', 20, interval ''1 minute''); Raises P0001 when exceeded.';
