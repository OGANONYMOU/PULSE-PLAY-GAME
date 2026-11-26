-- auto_expire_tournaments() referenced tournaments.end_date and tournaments.completed_at, neither of which exists,
-- so every call (made on each /tournaments load) failed. The schema has no end timestamp, but every tournament has a
-- start (date) and a duration of the form '<n>h' (the app writes 2h / 4h / 6h). Rule: an ONGOING tournament is marked
-- completed once start + duration + 24h grace has passed. Upcoming tournaments are never touched: cancelling one
-- would need refunds, which is a product decision, not something to do silently on a page load.
drop function if exists public.auto_expire_tournaments();
create function public.auto_expire_tournaments()
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  update public.tournaments t
     set status = 'completed'
   where t.status = 'ongoing'
     and t.date + make_interval(hours => coalesce(nullif(substring(t.duration from '^\s*(\d+)\s*h'), '')::integer, 12) + 24) < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.auto_expire_tournaments() from public;
grant execute on function public.auto_expire_tournaments() to anon, authenticated, service_role;
