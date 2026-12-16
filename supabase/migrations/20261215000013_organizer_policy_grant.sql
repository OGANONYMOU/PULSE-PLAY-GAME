-- The organizer_members policy calls this; without execute, creating an organizer fails with "permission denied".
-- It only answers "does the caller manage this organizer".
grant execute on function public.is_organizer_manager(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
