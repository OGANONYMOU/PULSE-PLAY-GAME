import json
ns={}; exec(open('supabase/audit/probe.py').read().split("R=[]\ndef probe")[0],ns)
http,sql,U,uid,T=ns['http'],ns['sql'],ns['U'],ns['uid'],ns['T']
A=U['urs-attacker']; V=U['urs-victim']
# victim is a participant; host is `am`
sql(f"update public.tournaments set created_by='{uid['am']}', tournament_type='single_elimination', status='upcoming' where id='{T}'")
http('POST','/rest/v1/rpc/join_tournament',V,{'p_tournament_id':T})
pid=sql(f"select id from public.tournament_participants where user_id='{uid['urs-victim']}' limit 1")
home=pid
sql(f"insert into public.tournament_participants(tournament_id,user_id,status) values ('{T}','{uid['am']}','joined') on conflict do nothing")
away=sql(f"select id from public.tournament_participants where user_id='{uid['am']}' and tournament_id='{T}' limit 1")
fx=sql(f"insert into public.tournament_fixtures(tournament_id,round,match_number,home_participant_id,away_participant_id) values ('{T}',1,1,'{uid['urs-victim']}','{uid['am']}') returning id").split()[0]
sql(f"delete from public.br_scoring_configs where tournament_id='{T}'")
calls=[
 ('upsert_br_scoring_config',{'p_tournament_id':T,'p_kill_points':999,'p_placement_points':{'1':999},'p_preset_name':'x','p_game_mode':'x','p_games_per_session':1}, f"select count(*) from public.br_scoring_configs where tournament_id='{T}'"),
 ('record_br_result',{'p_tournament_id':T,'p_participant_id':pid,'p_kills':99,'p_placement':1,'p_total_players':10}, f"select count(*) from public.tournament_br_standings where tournament_id='{T}'"),
 ('record_fixture_result',{'p_fixture_id':fx,'p_home_score':9,'p_away_score':0}, f"select coalesce(home_score::text,'null') from public.tournament_fixtures where id='{fx}'"),
 ('generate_fixtures_auto',{'p_tournament_id':T}, f"select count(*) from public.tournament_fixtures where tournament_id='{T}'"),
 ('generate_round_robin_fixtures',{'p_tournament_id':T,'p_start_date':'2027-01-01T00:00:00Z','p_interval_hours':1}, f"select count(*) from public.tournament_fixtures where tournament_id='{T}'"),
 ('generate_bracket',{'p_tournament_id':T}, f"select bracket_generated from public.tournaments where id='{T}'"),
]
for name,args,check in calls:
    before=sql(check); s,d=http('POST',f'/rest/v1/rpc/{name}',A,args); after=sql(check)
    changed = before!=after or s in (200,204) and name in('upsert_br_scoring_config','record_br_result','record_fixture_result')
    msg=str(d.get('message') if isinstance(d,dict) else d)[:70]
    print(('VULN ' if (s in (200,204) and before!=after) else 'ok   ' if s>=400 else 'WARN '),name.ljust(32),f'status {s} state {before}->{after} {msg}')
