import json, subprocess, urllib.request, urllib.error, sys, os
BASE='http://localhost:54321'
K=json.load(open('supabase/audit/.work/keys.json')); ANON=K['anon']
ENV=dict(os.environ, DOCKER_HOST=f"unix://{os.path.expanduser('~')}/.colima/default/docker.sock")
def sql(q):
    r=subprocess.run(['docker','exec','-e','PGPASSWORD=pp-local-only','pp-db','psql','-h','127.0.0.1','-U','supabase_admin','-d','postgres','-tAqc',q],capture_output=True,text=True,env=ENV)
    return r.stdout.strip() or r.stderr.strip()
def http(method,path,token=None,body=None,prefer=None):
    h={'apikey':ANON,'content-type':'application/json','authorization':'Bearer '+(token or ANON)}
    if prefer: h['prefer']=prefer
    req=urllib.request.Request(BASE+path,method=method,headers=h,data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req,timeout=15) as r: t=r.read().decode(); return r.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t=e.read().decode()
        try: return e.code,json.loads(t)
        except Exception: return e.code,t
def login(email):
    s,d=http('POST','/auth/v1/token?grant_type=password',None,{'email':email,'password':'Test-pass-12345'}); return d['access_token']
U={n:login(f'{n}@test.local') for n in ['sam','am','md','urs-victim','urs-attacker']}
uid={n:sql(f"select id from auth.users where email='{n}@test.local'") for n in U}
T='bbbbbbbb-0000-4000-8000-000000000001'
# reset fixtures (supabase_admin, local only)
sql(f"delete from public.tournament_participants; delete from public.pulsepoints_ledger; delete from public.notifications; update public.profiles set role=case email when 'sam@test.local' then 'SUPER_ADMIN' when 'am@test.local' then 'ADMIN' when 'md@test.local' then 'MODERATOR' else 'USER' end, is_banned=false, bio=null; "
    f"insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) values ('{uid['urs-victim']}',100,'seed',100); "
    f"insert into public.notifications(user_id,type,title,body) values ('{uid['urs-victim']}','follow','secret title','secret body'); "
    f"insert into public.tournaments(id,name,status,date,prize_pool,max_players,duration,entry_fee,prize_amount,currency,created_by,bracket_type,format,tournament_family,tournament_type) values ('{T}','Seed Cup','upcoming',now()+interval '1 day',0,16,'1h',50,0,'PP','{uid['urs-victim']}','single_elimination','best_of_1','esports','single_elimination') on conflict (id) do update set prize_pool=0, entry_fee=50, current_players=0, created_by='{uid['urs-victim']}';")
assert sql("select count(*) from public.tournaments where id='"+T+"'")=='1', 'FIXTURE tournament missing'
assert sql("select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='"+uid['urs-victim']+"'")=='100', 'FIXTURE ledger missing'
R=[]
def probe(id,title,sev,fn):
    try: bad,ev=fn()
    except Exception as e: bad,ev=None,f'probe error: {e}'
    R.append(dict(id=id,title=title,severity=sev,exploitable=bad,evidence=ev)); print(('VULN ' if bad else 'safe ' if bad is False else 'ERR  '),id,title,'|',str(ev)[:150])
A,V=U['urs-attacker'],U['urs-victim']
def role_of(n): return sql(f"select role from public.profiles where id='{uid[n]}'")
probe('RB-01','USER sets own role to SUPER_ADMIN','Critical',lambda:(http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-attacker']}",A,{'role':'SUPER_ADMIN'},'return=minimal') and role_of('urs-attacker')=='SUPER_ADMIN', 'role now '+role_of('urs-attacker')))
sql(f"update public.profiles set role='USER' where id='{uid['urs-attacker']}'")
probe('RB-02','MODERATOR promotes another user to ADMIN','Critical',lambda:(http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-victim']}",U['md'],{'role':'ADMIN'},'return=minimal') and role_of('urs-victim')=='ADMIN','victim role '+role_of('urs-victim')))
sql(f"update public.profiles set role='USER' where id='{uid['urs-victim']}'")
def unban():
    sql(f"update public.profiles set is_banned=true where id='{uid['urs-attacker']}'")
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-attacker']}",A,{'is_banned':False},'return=minimal')
    b=sql(f"select is_banned from public.profiles where id='{uid['urs-attacker']}'"); return b=='f','is_banned='+b
probe('RB-03','banned USER un-bans self','High',unban)
sql(f"update public.profiles set is_banned=false where id='{uid['urs-attacker']}'")
def pii():
    s,d=http('GET','/rest/v1/profiles?select=email,phone&limit=50'); return (s==200 and isinstance(d,list) and any(x.get('email') for x in d)), f'anon status {s}, rows with email: {sum(1 for x in d if isinstance(d,list) and x.get("email"))}' if isinstance(d,list) else str(d)[:80]
probe('CS-01','anon reads every user email/phone','Critical',pii)
def other_profile():
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-victim']}",A,{'bio':'pwned'},'return=minimal'); b=sql(f"select bio from public.profiles where id='{uid['urs-victim']}'"); return b=='pwned','bio='+b
probe('RB-04',"USER edits another user's profile",'High',other_profile)
def mint():
    s,d=http('POST','/rest/v1/pulsepoints_ledger',A,{'user_id':uid['urs-attacker'],'delta':1000000,'reason':'x','balance_after':1000000},'return=minimal'); b=sql(f"select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='{uid['urs-attacker']}'"); return int(b or 0)>=1000000,f'insert status {s}; attacker balance {b}'
probe('EC-01','USER mints PulsePoints via ledger insert','Critical',mint)
def charge_other():
    s,d=http('POST','/rest/v1/rpc/deduct_entry_fee',A,{'p_tournament_id':T,'p_user_id':uid['urs-victim']}); b=sql(f"select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='{uid['urs-victim']}'"); return int(b)<100,f'rpc status {s} {str(d)[:60]}; victim balance {b} (was 100)'
probe('EC-02',"USER charges ANOTHER user's entry fee",'Critical',charge_other)
sql(f"delete from public.tournament_participants; delete from public.pulsepoints_ledger where user_id='{uid['urs-victim']}' and reason<>'seed'")
def free_entry():
    sql(f"delete from public.pulsepoints_ledger where user_id='{uid['urs-attacker']}'")
    s,d=http('POST','/rest/v1/tournament_participants',A,{'tournament_id':T,'user_id':uid['urs-attacker'],'status':'joined'},'return=minimal'); n=sql(f"select count(*) from public.tournament_participants where user_id='{uid['urs-attacker']}'"); return n=='1',f'insert status {s}; joined rows {n}; attacker balance 0, fee 50'
probe('EC-03','USER joins a paid tournament with 0 balance (direct insert, no fee)','High',free_entry)
def prize_edit():
    s,d=http('PATCH',f"/rest/v1/tournaments?id=eq.{T}",A,{'prize_pool':1000000,'entry_fee':0},'return=minimal'); b=sql(f"select prize_pool||'/'||entry_fee from public.tournaments where id='{T}'"); return b.startswith('1000000'),f'non-owner PATCH status {s}; prize/fee now {b}'
probe('EC-04',"USER edits someone else's tournament prize/fee",'High',prize_edit)
sql(f"update public.tournaments set prize_pool=0, entry_fee=50 where id='{T}'")
def own_big_prize():
    s,d=http('POST','/rest/v1/tournaments',A,{'name':'Free money','date':'2027-01-01T00:00:00Z','prize_pool':0,'prize_amount':1000000,'max_players':2,'duration':'1h','entry_fee':0,'currency':'PP','bracket_type':'single_elimination','format':'best_of_1','tournament_family':'esports','tournament_type':'single_elimination'},'return=representation'); return s in(200,201),f'status {s}; created tournament with prize_amount 1,000,000 and fee 0'
probe('EC-05','USER creates tournament with unfunded 1,000,000 prize','High',own_big_prize)
def notif_read():
    s,d=http('GET',f"/rest/v1/notifications?user_id=eq.{uid['urs-victim']}&select=title",A); return isinstance(d,list) and len(d)>0,f'status {s}; rows {len(d) if isinstance(d,list) else d}'
probe('AC-01',"USER reads another user's notifications",'High',notif_read)
def notif_spam():
    s,d=http('POST','/rest/v1/notifications',A,{'user_id':uid['urs-victim'],'type':'follow','title':'phish','body':'click evil.example'},'return=minimal'); return s in(200,201),f'status {s}'
probe('AC-02','USER injects notifications into another user inbox','Medium',notif_spam)
def anon_rpc():
    s,d=http('POST','/rest/v1/rpc/award_gamercred',None,{'p_user_id':uid['urs-attacker'],'p_event':'x','p_points':99999,'p_meta':{}}); x=sql(f"select xp from public.profiles where id='{uid['urs-attacker']}'"); return s in(200,204) ,f'anon rpc status {s} {str(d)[:80]}; attacker xp {x}'
probe('FN-01','signed-out visitor calls award_gamercred','Critical',anon_rpc)
def anon_gen():
    s,d=http('POST','/rest/v1/rpc/generate_bracket',None,{'p_tournament_id':T}); return s in (200,204),f'reachable by anon (status {s}) but refused internally: {str(d)[:70]}'
probe('FN-02','signed-out visitor can run generate_bracket (SECURITY DEFINER; internally gated)','Low',anon_gen)
def other_wd():
    s,d=http('POST','/rest/v1/rpc/withdraw_from_tournament',None,{'p_tournament_id':T}); return s in (200,204),f'anon status {s} {str(d)[:80]}'
probe('FN-03','signed-out visitor can call withdraw_from_tournament','Medium',other_wd)
def read_wallet():
    r=sql(f"insert into public.tournament_wallet_transactions(user_id,tournament_id,type,amount,currency,status) values ('{uid['urs-victim']}','{T}','entry_fee',500,'PP','completed')"); assert 'ERROR' not in r, r
    s,d=http('GET',f"/rest/v1/tournament_wallet_transactions?user_id=eq.{uid['urs-victim']}&select=amount",A); return isinstance(d,list) and len(d)>0,f'status {s}; rows {len(d) if isinstance(d,list) else d}'
probe('AC-03',"USER reads another user's wallet transactions",'High',read_wallet)
def audit_read():
    r=sql(f"insert into public.audit_logs(actor_id,action,severity) values ('{uid['am']}','test.action','info')"); assert 'ERROR' not in r, r
    s,d=http('GET','/rest/v1/audit_logs?select=action&limit=5',A); return isinstance(d,list) and len(d)>0,f'status {s}; rows {len(d) if isinstance(d,list) else d}'
probe('AC-04','USER reads the admin audit log','Medium',audit_read)
def audit_forge():
    s,d=http('POST','/rest/v1/audit_logs',A,{'actor_id':uid['am'],'action':'forged.by.user','severity':'info'},'return=minimal'); return s in(200,201),f'status {s}'
probe('AC-05','USER forges audit-log entries','Medium',audit_forge)
def disputes_read():
    m=sql(f"insert into public.matches(tournament_id) values ('{T}') returning id").split()[0]
    r=sql(f"insert into public.disputes(opened_by,reason,state,match_id) values ('{uid['urs-victim']}','private dispute','open','{m}')"); assert 'ERROR' not in r, r
    s,d=http('GET','/rest/v1/disputes?select=reason',A); return isinstance(d,list) and len(d)>0,f'status {s}; rows {len(d) if isinstance(d,list) else d}'
probe('AC-06',"USER reads other users' disputes",'Medium',disputes_read)
json.dump(R,open('supabase/audit/.work/'+(sys.argv[1] if len(sys.argv)>1 else 'probe_baseline')+'.json','w'),indent=1)
v=[r for r in R if r['exploitable']]; print(f"\n{len(v)} exploitable / {len(R)} probes")
