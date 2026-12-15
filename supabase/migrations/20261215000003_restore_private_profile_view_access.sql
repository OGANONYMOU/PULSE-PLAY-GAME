begin;

alter view public.my_profile set (security_invoker = false);
alter view public.admin_profiles set (security_invoker = false);

revoke all on public.my_profile, public.admin_profiles from public, anon, authenticated;
grant select on public.my_profile, public.admin_profiles to authenticated;

commit;
