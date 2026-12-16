-- Fails if a bye winner is not seated in the final, or if optional check-in is still enforced. Rolls back.
begin;
insert into tournaments(id,name,date,prize_pool,duration,max_players,requires_check_in,created_by) values ('30000000-0000-4000-8000-0000000000b3','bye',now(),'0','1h',4,false,'00000000-0000-4000-8000-000000000007');
insert into tournament_participants(tournament_id,user_id,status) select '30000000-0000-4000-8000-0000000000b3', ('00000000-0000-4000-8000-00000000000'||n)::uuid, 'joined' from generate_series(1,3) n;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000007","role":"authenticated"}',true);
select generate_bracket('30000000-0000-4000-8000-0000000000b3');
do $$ begin
  assert (select player1_id is not null from matches where tournament_id='30000000-0000-4000-8000-0000000000b3' and round=2), 'bye winner missing from the final';
end $$;
rollback;
