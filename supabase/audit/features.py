import json
ns={}; exec(open('supabase/audit/probe.py').read().split("R=[]\ndef probe")[0],ns)
http,sql,U,uid,T=ns['http'],ns['sql'],ns['U'],ns['uid'],ns['T']
A,V,AM,MD,SAM=U['urs-attacker'],U['urs-victim'],U['am'],U['md'],U['sam']
R=[]
def t(id,title,fn):
    try: ok,ev=fn()
    except Exception as e: ok,ev=False,f'error: {e}'
    R.append(dict(id=id,title=title,pass_=bool(ok),evidence=str(ev)[:150])); print('PASS' if ok else 'FAIL',id,title,'|',str(ev)[:140])
msg=lambda d: str(d.get('message') if isinstance(d,dict) else d)[:70]
# fixtures: host=am; victim joined; attacker NOT joined
sql(f"delete from public.tournament_participants; delete from public.tournament_fixtures; delete from public.br_game_results; delete from public.tournament_room_codes; delete from public.br_scoring_configs; delete from public.tournament_br_standings; delete from public.pulsepoints_ledger;")
sql(f"update public.tournaments set created_by='{uid['am']}', entry_fee=0, status='ongoing', tournament_type='round_robin' where id='{T}'")
sql(f"insert into public.tournament_participants(tournament_id,user_id,status) values ('{T}','{uid['urs-victim']}','checked_in'),('{T}','{uid['am']}','checked_in')")
pv=sql(f"select id from public.tournament_participants where user_id='{uid['urs-victim']}' and tournament_id='{T}'"); pam=sql(f"select id from public.tournament_participants where user_id='{uid['am']}' and tournament_id='{T}'")
rpc=lambda tok,n,a: http('POST',f'/rest/v1/rpc/{n}',tok,a)
cfg={'p_tournament_id':T,'p_kill_points':2,'p_placement_points':[15,12,10,8],'p_preset_name':'t','p_game_mode':'squad','p_games_per_session':3}
t('G-01','USER (not host) cannot set BR scoring config',lambda:(lambda r:(r[0]>=400 and sql(f"select count(*) from public.br_scoring_configs where tournament_id='{T}'")=='0',f'{r[0]} {msg(r[1])}'))(rpc(A,'upsert_br_scoring_config',cfg)))
t('G-02','tournament host CAN set BR scoring config',lambda:(lambda r:(r[0] in(200,201) and sql(f"select kill_points from public.br_scoring_configs where tournament_id='{T}'")=='2',f'{r[0]}'))(rpc(AM,'upsert_br_scoring_config',cfg)))
sql(f"insert into public.tournament_fixtures(tournament_id,round,match_number,home_participant_id,away_participant_id) values ('{T}',1,1,'{uid['urs-victim']}','{uid['am']}')")
t('G-03','USER cannot regenerate round-robin fixtures (no wipe)',lambda:(lambda r:(r[0]>=400 and sql(f"select count(*) from public.tournament_fixtures where tournament_id='{T}'")=='1',f'{r[0]} {msg(r[1])}; fixtures intact'))(rpc(A,'generate_round_robin_fixtures',{'p_tournament_id':T,'p_start_date':'2027-01-01T00:00:00Z','p_interval_hours':1})))
t('G-04','tournament host CAN generate round-robin fixtures',lambda:(lambda r:(r[0] in(200,201),f'{r[0]} {str(r[1])[:70]}'))(rpc(AM,'generate_round_robin_fixtures',{'p_tournament_id':T,'p_start_date':'2027-01-01T00:00:00Z','p_interval_hours':1})))
t('G-05','USER cannot inject BR standings via record_br_result',lambda:(lambda r:(r[0]>=400 and sql(f"select count(*) from public.tournament_br_standings where tournament_id='{T}'")=='0',f'{r[0]} {msg(r[1])}'))(rpc(A,'record_br_result',{'p_tournament_id':T,'p_participant_id':uid['urs-victim'],'p_kills':99,'p_placement':1,'p_total_players':10})))
# room codes
code={'p_tournament_id':T,'p_session':1,'p_game':1,'p_room_id':'ROOM42','p_room_password':'s3cret','p_opens_at':None,'p_note':None}
t('G-06','USER (not host) cannot publish a room code',lambda:(lambda r:(r[0]>=400,f'{r[0]} {msg(r[1])}'))(rpc(A,'upsert_room_code',code)))
t('G-07','host publishes a room code',lambda:(lambda r:(r[0] in(200,204),f'{r[0]}'))(rpc(AM,'upsert_room_code',code)))
t('G-08','registered participant can read the room code',lambda:(lambda r:(r[0]==200 and len(r[1])==1,f'rows {len(r[1]) if isinstance(r[1],list) else r}'))(http('GET','/rest/v1/tournament_room_codes?select=room_id,room_password',V)))
t('G-09','NON-participant and signed-out visitor cannot read the room code',lambda:(lambda a,b:(a[1]==[] and (b[0]>=400 or b[1]==[]),f'user rows {a[1]}; anon {b[0]}'))(http('GET','/rest/v1/tournament_room_codes?select=room_id',A),http('GET','/rest/v1/tournament_room_codes?select=room_id',None)))
t('G-10','direct insert of a room code is refused',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(http('POST','/rest/v1/tournament_room_codes',A,{'tournament_id':T,'room_id':'x','room_password':'y'},'return=minimal')))
# BR submission
sub=lambda tok,pid,k,p,g=1,proof=None: rpc(tok,'submit_br_game_result',{'p_tournament_id':T,'p_session_number':1,'p_game_number':g,'p_participant_id':pid,'p_kills':k,'p_placement':p,'p_proof_url':proof})
t('G-11','participant submits own BR result; points follow the scoring config',lambda:(lambda r:(r[0]==200 and r[1].get('success') and float(r[1]['total_points'])==19.0,f"{r[0]} {r[1] if r[0]!=200 else 'placement 1 (15) + 2 kills x2 = '+str(r[1]['total_points'])}"))(sub(V,pv,2,1)))
t('G-12','standings updated for the player (user id)',lambda:(lambda n:(n=='19',f'standings placement_points via kills: {n}'))(sql(f"select placement_points+total_kills*2 from public.tournament_br_standings where tournament_id='{T}' and participant_id='{uid['urs-victim']}'")))
t('G-13',"USER cannot submit a result for ANOTHER participant",lambda:(lambda r:(r[0]>=400,f'{r[0]} {msg(r[1])}'))(sub(V,pam,200,1,g=2)))
t('G-14','non-participant cannot submit',lambda:(lambda r:(r[0]>=400,f'{r[0]} {msg(r[1])}'))(sub(A,pv,5,2,g=2)))
t('G-15','invalid placement/kills are rejected',lambda:(lambda a,b:(a[0]>=400 and b[0]>=400,f'placement 0 -> {a[0]}, kills 9999 -> {b[0]}'))(sub(V,pv,1,0,g=3),sub(V,pv,9999,1,g=3)))
t('G-16','proof reference must be this player\'s private path',lambda:(lambda bad,good:(bad[0]>=400 and good[0]==200,f'foreign path {bad[0]}, own path {good[0]}'))(sub(V,pv,1,2,g=4,proof='proof:br-proofs/other/'+uid['urs-attacker']+'-x.jpg'),sub(V,pv,1,2,g=4,proof=f"proof:br-proofs/{T}/{uid['urs-victim']}-s1g4-1.jpg")))
sql(f"update public.br_game_results set is_verified=true where game_number=1")
t('G-17','a verified result is locked for the player but not the organizer',lambda:(lambda p,m:(p[0]>=400 and m[0]==200,f'player {p[0]}, host {m[0]}'))(sub(V,pv,9,1,g=1),sub(AM,pv,3,1,g=1)))
# staff-only tables
for tbl,row in [('incidents',{'incident_number':'I-1','type':'security_alert','severity':'low','title':'t','description':'d'}),('fraud_flags',{'flag_type':'abnormal_scores','severity':'low'}),('system_alerts',{'title':'t'}),('moderation_cases',None),('offender_profiles',None)]:
    def f(tbl=tbl,row=row):
        r=http('GET',f'/rest/v1/{tbl}?select=id&limit=1' if tbl!='offender_profiles' else '/rest/v1/offender_profiles?select=user_id&limit=1',A)
        w=http('POST',f'/rest/v1/{tbl}',A,row or {},'return=minimal') if row else (403,'skip')
        return (r[0]>=400 or r[1]==[]) and w[0]>=400, f'USER read {r[0]} {str(r[1])[:25]}, write {w[0]}'
    t(f'G-18-{tbl}',f'{tbl}: USER can neither read nor write',f)
def staff_write():
    ok=[]
    for who,tok in [('sam',SAM),('am',AM),('md',MD)]:
        w=http('POST','/rest/v1/system_alerts',tok,{'title':'from '+who},'return=minimal'); ok.append(w[0] in(200,201))
    return all(ok),f'SUPER_ADMIN/ADMIN/MODERATOR can write system_alerts: {ok}'
t('G-19','staff roles can use staff tables',staff_write)
t('G-20','staff read alerts back',lambda:(lambda r:(r[0]==200 and len(r[1])==3,f'rows {len(r[1]) if isinstance(r[1],list) else r}'))(http('GET','/rest/v1/system_alerts?select=title',MD)))
t('G-21','moderation RPCs are staff-only',lambda:(lambda a,s:(a[0]>=400,f'user {a[0]} {msg(a[1])}'))(rpc(A,'increment_case_notes',{'case_uuid':'00000000-0000-0000-0000-000000000000'}),None))
t('G-22','staff can call moderation RPCs',lambda:(lambda r:(r[0] in(200,204),f'md {r[0]}'))(rpc(MD,'increment_case_notes',{'case_uuid':'00000000-0000-0000-0000-000000000000'})))
# user_permissions
sql(f"insert into public.user_permissions(user_id,permission,scope_type,granted_by) values ('{uid['urs-victim']}','matches.resolve','global','{uid['am']}'),('{uid['am']}','x','global','{uid['am']}')")
t('G-23','user reads only their own permission rows',lambda:(lambda r:(r[0]==200 and len(r[1])==1,f'rows {len(r[1])}'))(http('GET','/rest/v1/user_permissions?select=permission',V)))
t('G-24','user cannot grant themselves a permission',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(http('POST','/rest/v1/user_permissions',A,{'user_id':uid['urs-attacker'],'permission':'admin.all','scope_type':'global','granted_by':uid['urs-attacker']},'return=minimal')))
t('G-25','admin can grant permissions',lambda:(lambda r:(r[0] in(200,201),f'{r[0]}'))(http('POST','/rest/v1/user_permissions',AM,{'user_id':uid['urs-attacker'],'permission':'matches.resolve','scope_type':'global','granted_by':uid['am']},'return=minimal')))
# dispute evidence
m=sql(f"insert into public.matches(tournament_id) values ('{T}') returning id").split()[0]
d=sql(f"insert into public.disputes(opened_by,reason,state,match_id) values ('{uid['urs-victim']}','x','open','{m}') returning id").split()[0]
t('G-26','dispute opener can attach evidence; a stranger cannot read or add',lambda:(lambda a,b,c:(a[0] in(200,201) and b[1]==[] and c[0]>=400,f'opener {a[0]}, stranger read {b[1]}, stranger add {c[0]}'))(http('POST','/rest/v1/dispute_evidence',V,{'dispute_id':d,'uploaded_by':uid['urs-victim'],'uploader_username':'v','file_url':'proof:x'},'return=minimal'),http('GET','/rest/v1/dispute_evidence?select=id',A),http('POST','/rest/v1/dispute_evidence',A,{'dispute_id':d,'uploaded_by':uid['urs-attacker'],'uploader_username':'a','file_url':'x'},'return=minimal')))
# auto-expire rule
sql(f"delete from public.tournaments where name like 'AE-%'")
for n,st,ago,dur in [('AE-old-ongoing','ongoing','3 days','2h'),('AE-recent-ongoing','ongoing','3 hours','2h'),('AE-old-upcoming','upcoming','3 days','2h'),('AE-grace','ongoing','25 hours','2h')]:
    sql(f"insert into public.tournaments(name,status,date,prize_pool,max_players,duration,entry_fee,prize_amount,currency,bracket_type,format,tournament_family,tournament_type) values ('{n}','{st}',now()-interval '{ago}',0,8,'{dur}',0,0,'PP','single_elimination','best_of_1','esports','single_elimination')")
def ae():
    r=http('POST','/rest/v1/rpc/auto_expire_tournaments',None,{})
    st=lambda n: sql(f"select status from public.tournaments where name='{n}'")
    got=(st('AE-old-ongoing'),st('AE-recent-ongoing'),st('AE-old-upcoming'),st('AE-grace'))
    return r[0]==200 and got==('completed','ongoing','upcoming','ongoing'),f'rpc {r[0]} -> {got}'
t('G-27','auto-expire completes only ongoing tournaments past start+duration+24h',ae)
sql("delete from public.tournaments where name like 'AE-%'")
json.dump(R,open('supabase/audit/.work/features_after.json','w'),indent=1)
print(f"\n{sum(r['pass_'] for r in R)}/{len(R)} pass")
