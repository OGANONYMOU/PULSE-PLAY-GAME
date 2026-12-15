-- confirm_match_result acted on matches in any state, so a decided match could be flipped or reopened.
CREATE OR REPLACE FUNCTION public.confirm_match_result(p_match_id uuid, p_report_id uuid, p_decision text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_match    public.matches%rowtype;
  v_report   public.match_reports%rowtype;
  v_winner   uuid;
begin
  select * into v_match  from public.matches       where id = p_match_id for update;
  if not found then raise exception 'Match not found'; end if;
  select * into v_report from public.match_reports where id = p_report_id for update;

  if not found then raise exception 'Report not found'; end if;

  -- The report must belong to this match and come from one of its players, otherwise a
  -- report from another match could be "confirmed" here to self-award a win.
  if v_report.match_id is distinct from p_match_id
     or (v_report.reporter_id is distinct from v_match.player1_id
         and v_report.reporter_id is distinct from v_match.player2_id) then
    raise exception 'Report does not belong to this match' using errcode = '42501';
  end if;
  if p_decision not in ('confirm', 'dispute') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;

  -- Confirmer must be the opposing player
  if auth.uid() = v_report.reporter_id then
    raise exception 'Cannot confirm your own report';
  end if;
  -- NULL-safe: with an empty player slot, "!=" yields NULL and would let anyone through.
  if v_match.player1_id is null or v_match.player2_id is null
     or (auth.uid() in (v_match.player1_id, v_match.player2_id)) is not true then
    raise exception 'Only match participants can confirm results';
  end if;

  -- Only a result still waiting on the opponent can be acted on: no re-deciding or reopening.
  if v_match.status is distinct from 'awaiting_proof' or v_report.status is distinct from 'pending' then
    raise exception 'This result has already been decided' using errcode = '55000';
  end if;

  -- Insert confirmation
  insert into public.match_confirmations(match_id, report_id, confirmer_id, decision, reason)
  values (p_match_id, p_report_id, auth.uid(), p_decision, p_reason)
  on conflict (match_id, confirmer_id) do update set
    decision   = excluded.decision,
    reason     = excluded.reason,
    created_at = now();

  if p_decision = 'confirm' then
    -- Determine winner from scores
    if v_report.player1_score > v_report.player2_score then
      v_winner := v_match.player1_id;
    else
      v_winner := v_match.player2_id;
    end if;

    -- Update match scores and status
    update public.matches set
      player1_score = v_report.player1_score,
      player2_score = v_report.player2_score,
      status = 'verified'
    where id = p_match_id;

    -- Update report status
    update public.match_reports set status = 'confirmed' where id = p_report_id;

    -- Advance winner
    perform public.advance_match_winner(p_match_id, v_winner);

    -- Notify winner
    insert into public.notifications(user_id, type, title, body, ref_type, ref_id)
    values (v_winner, 'match_start', '✅ Match confirmed', 'Your result was confirmed. You advance!', 'match', p_match_id);

    return jsonb_build_object('status', 'confirmed', 'winner_id', v_winner);

  else
    -- Dispute flow
    if p_reason is null then
      raise exception 'Reason is required to open a dispute';
    end if;

    update public.matches set status = 'disputed' where id = p_match_id;
    update public.match_reports set status = 'disputed' where id = p_report_id;

    -- Create dispute record
    insert into public.disputes(match_id, opened_by, reason, dispute_type, report_id, due_by)
    values (
      p_match_id, auth.uid(), p_reason, 'score_conflict', p_report_id,
      now() + interval '48 hours'
    )
    on conflict (match_id) do update set
      state    = 'open',
      reason   = excluded.reason,
      due_by   = excluded.due_by,
      opened_by = excluded.opened_by;

    -- Notify admins
    insert into public.tournament_posts(tournament_id, type, content, match_id)
    values (v_match.tournament_id, 'system', 'A dispute has been opened for Match #' || v_match.match_number || '. Admin review required.', p_match_id);

    return jsonb_build_object('status', 'disputed');
  end if;
end;
$function$;

-- Players can't update matches (RLS), so the client's "awaiting_proof" update silently did nothing
-- and the opponent was never offered a confirm button. The database moves the match instead.
create or replace function public.mark_match_awaiting_proof() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- A filed report is always pending: a client-chosen status could leave the match stuck.
  new.status := 'pending';
  update public.matches set status = 'awaiting_proof'
   where id = new.match_id and status in ('scheduled', 'in_progress')
     and player1_id is not null and player2_id is not null
     and new.reporter_id in (player1_id, player2_id);
  return new;
end $$;
revoke execute on function public.mark_match_awaiting_proof() from public, anon, authenticated;
drop trigger if exists match_report_filed on public.match_reports;
create trigger match_report_filed before insert on public.match_reports
  for each row execute function public.mark_match_awaiting_proof();

notify pgrst, 'reload schema';
