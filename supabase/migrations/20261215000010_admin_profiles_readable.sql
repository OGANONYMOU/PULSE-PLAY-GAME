-- Staff pages got "permission denied": the view ran with the caller's rights, which exclude email and phone.
-- It now runs with the owner's rights, filtered by is_staff(), and is read-only.
alter view public.admin_profiles set (security_invoker = off, security_barrier = on);
revoke all on public.admin_profiles from public, anon, authenticated;
grant select on public.admin_profiles to authenticated;
notify pgrst, 'reload schema';
