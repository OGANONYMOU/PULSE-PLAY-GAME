-- Brackets: a bye winner now reaches the next round, and check-in is only needed when the tournament asks for it.
CREATE OR REPLACE FUNCTION public.generate_bracket(p_tournament_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_participants  uuid[];
  v_count         int;
  v_rounds        int;
  v_bracket_size  int;
  v_round_id      uuid;
  v_match_id      uuid;
  v_round_num     int := 1;
  v_matches_this_round int;
  v_p1            uuid;
  v_p2            uuid;
  v_slot          int;
  v_prev_matches  uuid[];
  v_curr_matches  uuid[];
  v_round_name    text;
  v_match_num     int := 1;
  v_match_ids_by_round  uuid[][];
  v_prev_round_matches  uuid[];
  v_curr_round_matches  uuid[];
BEGIN
  -- Validate caller is admin or tournament creator
  if not exists (
    select 1 from public.profiles where id = auth.uid() and role in ('ADMIN','MODERATOR','SUPER_ADMIN')
  ) and not exists (
    select 1 from public.tournaments where id = p_tournament_id and created_by = auth.uid()
  ) then
    raise exception 'Not authorized to generate bracket';
  end if;

  -- Check not already generated
  if exists (select 1 from public.tournaments where id = p_tournament_id and bracket_generated = true) then
    raise exception 'Bracket already generated for this tournament';
  end if;

  -- Get checked-in participants ordered by seed
  select array_agg(user_id order by coalesce(seed, 9999), joined_at)
  into v_participants
  from public.tournament_participants
  where tournament_id = p_tournament_id
    and (status = 'checked_in' or (status = 'joined' and not coalesce(
      (select requires_check_in from public.tournaments where id = p_tournament_id), false)));

  v_count := coalesce(array_length(v_participants, 1), 0);
  if v_count < 2 then
    raise exception 'Need at least 2 checked-in players to generate bracket (got %)', v_count;
  end if;

  -- Calculate bracket size (next power of 2)
  v_bracket_size := 1;
  while v_bracket_size < v_count loop
    v_bracket_size := v_bracket_size * 2;
  end loop;
  v_rounds := (log(v_bracket_size) / log(2))::int;

  -- Delete any existing rounds/matches for this tournament
  delete from public.tournament_rounds where tournament_id = p_tournament_id;

  -- Shuffle participants into seeded positions
  -- Seed 1 vs seed (bracket_size), seed 2 vs seed (bracket_size-1), etc.
  -- BYE slots for non-power-of-2

  -- Create round 1 matches
  v_round_name := case v_rounds
    when 1 then 'Final'
    when 2 then 'Semi-Final'
    when 3 then 'Quarter-Final'
    else 'Round of ' || v_bracket_size::text
  end;

  insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
  values (p_tournament_id, 1, v_round_name, v_bracket_size / 2, 'active')
  returning id into v_round_id;

  v_curr_round_matches := '{}';
  v_matches_this_round := v_bracket_size / 2;

  for v_slot in 1..v_matches_this_round loop
    -- Player indices: slot 1 gets [1] vs [bracket_size], slot 2 gets [2] vs [bracket_size-1]
    v_p1 := v_participants[v_slot];
    v_p2 := v_participants[v_bracket_size + 1 - v_slot];

    if v_p1 is null then
      -- Both null: skip creating match (shouldn't happen with bracket_size calc)
      continue;
    end if;

    insert into public.matches(
      tournament_id, round_id, round, player1_id, player2_id,
      status, is_bye, match_number
    ) values (
      p_tournament_id, v_round_id, 1,
      v_p1, v_p2,
      case when v_p2 is null then 'verified' else 'scheduled' end,
      v_p2 is null,
      v_match_num
    ) returning id into v_match_id;

    -- If BYE, auto-advance player1
    if v_p2 is null then
      update public.matches set winner_id = v_p1, loser_id = null, completed_at = now()
      where id = v_match_id;
    end if;

    v_curr_round_matches := v_curr_round_matches || v_match_id;
    v_match_num := v_match_num + 1;
  end loop;

  -- Create subsequent rounds with next_match_id wiring
  for v_round_num in 2..v_rounds loop
    v_prev_round_matches := v_curr_round_matches;
    v_curr_round_matches := '{}';
    v_matches_this_round := v_bracket_size / power(2, v_round_num)::int;

    v_round_name := case (v_rounds - v_round_num + 1)
      when 1 then 'Final'
      when 2 then 'Semi-Final'
      when 3 then 'Quarter-Final'
      else 'Round of ' || (v_bracket_size / power(2, v_round_num - 1))::int::text
    end;

    insert into public.tournament_rounds(tournament_id, round_number, round_name, total_matches, status)
    values (p_tournament_id, v_round_num, v_round_name, v_matches_this_round, 'pending')
    returning id into v_round_id;

    for v_slot in 1..v_matches_this_round loop
      insert into public.matches(
        tournament_id, round_id, round, status, match_number
      ) values (
        p_tournament_id, v_round_id, v_round_num, 'scheduled', v_match_num
      ) returning id into v_match_id;

      v_curr_round_matches := v_curr_round_matches || v_match_id;
      v_match_num := v_match_num + 1;

      -- Wire previous round matches to feed into this match
      update public.matches set
        next_match_id   = v_match_id,
        next_match_slot = 1
      where id = v_prev_round_matches[(v_slot * 2) - 1];

      update public.matches set
        next_match_id   = v_match_id,
        next_match_slot = 2
      where id = v_prev_round_matches[v_slot * 2];
    end loop;
  end loop;

  -- A bye winner moves straight into round 2 (nothing else would ever seat them).
  update public.matches n set player1_id = m.winner_id from public.matches m
   where m.tournament_id = p_tournament_id and m.is_bye and m.next_match_id = n.id and m.next_match_slot = 1;
  update public.matches n set player2_id = m.winner_id from public.matches m
   where m.tournament_id = p_tournament_id and m.is_bye and m.next_match_id = n.id and m.next_match_slot = 2;

  -- Update tournament state
  update public.tournaments set
    bracket_generated = true,
    total_rounds = v_rounds,
    current_round = 1,
    status = 'ongoing'
  where id = p_tournament_id;

  -- Post system message
  insert into public.tournament_posts(tournament_id, type, content, author_id)
  values (p_tournament_id, 'bracket', 'Bracket has been generated! Round 1 matches are now live.', null);

  return jsonb_build_object('rounds', v_rounds, 'participants', v_count, 'bracket_size', v_bracket_size);
END;
$function$
;
