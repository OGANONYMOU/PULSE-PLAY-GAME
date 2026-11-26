-- Production drift found by the live audit. auto_expire_tournaments() referenced tournaments.end_date and
-- tournaments.completed_at, neither of which exists, so every call (made on each /tournaments load) failed.
-- Nothing in the schema defines when a tournament ends, so no auto-complete rule is invented here:
-- it is a safe no-op until a product decision adds an end timestamp.
drop function if exists public.auto_expire_tournaments();
create function public.auto_expire_tournaments()
returns integer language sql security definer set search_path = public, pg_temp as $$ select 0 $$;
revoke all on function public.auto_expire_tournaments() from public;
grant execute on function public.auto_expire_tournaments() to anon, authenticated, service_role;
