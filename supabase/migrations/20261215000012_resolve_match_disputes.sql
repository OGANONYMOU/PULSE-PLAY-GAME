-- A disputed bracket match could never be settled: its dispute had no tournament_id (so organisers
-- never saw it) and nothing could pick the winner.
create or replace function public.set_dispute_tournament() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.match_id is not null then
    select tournament_id into new.tournament_id from public.matches where id = new.match_id;
  end if;
  return new;
end $$;
revoke execute on function public.set_dispute_tournament() from public, anon, authenticated;
drop trigger if exists trg_set_dispute_tournament on public.disputes;
create trigger trg_set_dispute_tournament before insert or update of match_id on public.disputes
  for each row execute function public.set_dispute_tournament();
update public.disputes d set tournament_id = m.tournament_id from public.matches m where m.id = d.match_id and d.tournament_id is null;

create or replace function public.resolve_match_dispute(p_match_id uuid, p_winner_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_match public.matches%rowtype;
begin
  if public.is_staff() is not true then raise exception 'Only staff can settle a dispute' using errcode = '42501'; end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found or v_match.status is distinct from 'disputed' then raise exception 'This match is not in dispute'; end if;
  if p_winner_id is null or (p_winner_id in (v_match.player1_id, v_match.player2_id)) is not true then
    raise exception 'The winner must be one of the two players';
  end if;
  perform public.advance_match_winner(p_match_id, p_winner_id);
  update public.disputes set state = 'resolved', resolution = 'Winner decided by staff', resolved_by = auth.uid(), resolved_at = now()
   where match_id = p_match_id;
end $$;
revoke execute on function public.resolve_match_dispute(uuid, uuid) from public, anon;
grant execute on function public.resolve_match_dispute(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
