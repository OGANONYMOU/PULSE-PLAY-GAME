-- Ported from main's Phase 12 review: staff/organizers must not seat players free into PAID events,
-- move players between events, or reinstate withdrawn players by writing tournament_participants directly.
-- join_tournament() is SECURITY DEFINER (runs as the table owner), so it is unaffected; only API roles are checked.
begin;

-- Fee lookup that ignores row-level security, so an invisible tournament can never read as free.
create or replace function public._tournament_entry_fee(p_id uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select entry_fee from public.tournaments where id = p_id), 0)::int
$$;
revoke all on function public._tournament_entry_fee(uuid) from public, anon;
grant execute on function public._tournament_entry_fee(uuid) to authenticated;

create or replace function public.guard_participant_write()
returns trigger language plpgsql set search_path = public, extensions, pg_temp as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if public._tournament_entry_fee(new.tournament_id) > 0 then
      raise exception 'paid tournaments can only be joined through join_tournament()' using errcode = '42501';
    end if;
  else
    if new.tournament_id is distinct from old.tournament_id or new.user_id is distinct from old.user_id then
      raise exception 'participants cannot be moved or reassigned directly' using errcode = '42501';
    end if;
    if old.status in ('withdrawn', 'dropped') and new.status not in ('withdrawn', 'dropped') then
      raise exception 'participants cannot be reinstated directly' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_participant_write on public.tournament_participants;
create trigger trg_guard_participant_write before insert or update on public.tournament_participants
  for each row execute function public.guard_participant_write();
revoke all on function public.guard_participant_write() from public, anon, authenticated;

commit;
