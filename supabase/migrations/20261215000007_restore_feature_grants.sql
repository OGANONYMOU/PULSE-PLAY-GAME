-- The 20261126000001 hardening pass ran AFTER these features were installed in production and
-- revoked EXECUTE from `authenticated`. Restore it. Every function checks auth.uid()/role itself.
-- convert_pp_to_ngn is deliberately NOT restored: free join points land in the `credits` bucket,
-- so enabling it would let anyone turn free points into withdrawable naira.
revoke execute on function public.can_access_match_room(uuid) from public, anon;
grant execute on function public.can_access_match_room(uuid) to authenticated;
revoke execute on function public.get_wallet_buckets() from public, anon;
grant execute on function public.get_wallet_buckets() to authenticated;
revoke execute on function public.redeem_reward_item(uuid, text) from public, anon;
grant execute on function public.redeem_reward_item(uuid, text) to authenticated;
revoke execute on function public.fulfill_reward_redemption(uuid, text, text, text) from public, anon;
grant execute on function public.fulfill_reward_redemption(uuid, text, text, text) to authenticated;
revoke execute on function public.accept_team_invite(text) from public, anon;
grant execute on function public.accept_team_invite(text) to authenticated;
revoke execute on function public.verify_game_account(uuid, text) from public, anon;
grant execute on function public.verify_game_account(uuid, text) to authenticated;
revoke execute on function public.get_ngn_balance(uuid) from public, anon;
grant execute on function public.get_ngn_balance(uuid) to authenticated;
revoke execute on function public.convert_ngn_to_pp(bigint, text) from public, anon;
grant execute on function public.convert_ngn_to_pp(bigint, text) to authenticated;
revoke execute on function public.internal_transfer_ngn(text, bigint, text) from public, anon;
grant execute on function public.internal_transfer_ngn(text, bigint, text) to authenticated;
revoke execute on function public.internal_transfer_pp(text, bigint, text) from public, anon;
grant execute on function public.internal_transfer_pp(text, bigint, text) to authenticated;
revoke execute on function public.buy_shop_item_with_ngn(uuid, text) from public, anon;
grant execute on function public.buy_shop_item_with_ngn(uuid, text) to authenticated;
revoke execute on function public.request_withdrawal(uuid, bigint) from public, anon;
grant execute on function public.request_withdrawal(uuid, bigint) to authenticated;
revoke execute on function public.admin_reject_withdrawal(uuid, text) from public, anon;
grant execute on function public.admin_reject_withdrawal(uuid, text) to authenticated;
revoke execute on function public.queue_tournament_winner_payout(uuid, text, uuid, int, bigint, text) from public, anon;
grant execute on function public.queue_tournament_winner_payout(uuid, text, uuid, int, bigint, text) to authenticated;
revoke execute on function public.admin_decide_winner_payout(uuid, text, text) from public, anon;
grant execute on function public.admin_decide_winner_payout(uuid, text, text) to authenticated;

revoke execute on function public.convert_pp_to_ngn(bigint, text) from public, anon, authenticated;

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
  select * into v_match  from public.matches       where id = p_match_id;
  select * into v_report from public.match_reports where id = p_report_id;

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
  if auth.uid() != v_match.player1_id and auth.uid() != v_match.player2_id then
    raise exception 'Only match participants can confirm results';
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

-- Bracket functions predate SUPER_ADMIN and locked it out.
do $$
declare f record;
begin
  for f in select oid from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('advance_match_winner', 'generate_bracket') loop
    execute regexp_replace(pg_get_functiondef(f.oid),
      'in \s*\(\s*''ADMIN''\s*,\s*''MODERATOR''\s*\)', 'in (''ADMIN'',''MODERATOR'',''SUPER_ADMIN'')', 'g');
  end loop;
end $$;

-- No debit may take a naira wallet below zero, or into money frozen by an open chargeback.
-- One guard on the ledger covers withdrawals, transfers, conversions and shop purchases.
create or replace function public.guard_ngn_debit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.delta_kobo < 0 then
    perform pg_advisory_xact_lock(hashtext('ngn_wallet:' || new.user_id::text));
    if (select coalesce(sum(delta_kobo), 0) from public.ngn_wallet_ledger where user_id = new.user_id) + new.delta_kobo
       < (select coalesce(sum(frozen_kobo), 0) from public.payment_disputes where user_id = new.user_id and status = 'open') then
      raise exception 'Insufficient NGN wallet balance' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_ngn_debit() from public, anon, authenticated;
drop trigger if exists ngn_debit_guard on public.ngn_wallet_ledger;
create trigger ngn_debit_guard before insert on public.ngn_wallet_ledger
  for each row execute function public.guard_ngn_debit();

-- A prize can be queued once per tournament, winner and placement (a rejected one may be re-queued).
create unique index if not exists idx_payout_queue_once
  on public.tournament_payout_queue (tournament_id, winner_user_id, placement) where status <> 'rejected';

notify pgrst, 'reload schema';
