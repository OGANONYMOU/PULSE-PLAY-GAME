import json,sys
ns={}; src=open('supabase/audit/probe.py').read().split("R=[]\ndef probe")[0]; exec(src,ns)
http,sql,U,uid,T=ns['http'],ns['sql'],ns['U'],ns['uid'],ns['T']
R=[]
def t(id,title,fn):
    try: ok,ev=fn()
    except Exception as e: ok,ev=False,f'error: {e}'
    R.append(dict(id=id,title=title,pass_=bool(ok),evidence=str(ev)[:140])); print('PASS' if ok else 'FAIL',id,title,'|',str(ev)[:130])
V,A,AM,MD,SAM=U['urs-victim'],U['urs-attacker'],U['am'],U['md'],U['sam']
bal=lambda n: int(sql(f"select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='{uid[n]}'"))
sql(f"update public.tournaments set created_by='{uid['am']}', entry_fee=50, current_players=0, status='upcoming' where id='{T}'")  # tournament owned by someone else
def join():
    s,d=http('POST','/rest/v1/rpc/join_tournament',V,{'p_tournament_id':T,'p_in_game_username':'vic'}); n=sql(f"select count(*) from public.tournament_participants where user_id='{uid['urs-victim']}' and status<>'withdrawn'"); return s in(200,204) and n=='1' and bal('urs-victim')==60,f'(100 -50 fee +10 one-time join bonus) status {s} {str(d)[:60]} participant rows {n} balance {bal("urs-victim")}'
t('F-01','USER joins paid tournament via join_tournament: fee charged once, +10 join bonus',join)
t('F-01b','current_players is exactly 1 after one join (no double counting)',lambda:(lambda c:(c=='1',f'current_players={c}'))(sql(f"select current_players from public.tournaments where id='{T}'")))
def join_again():
    s,d=http('POST','/rest/v1/rpc/join_tournament',V,{'p_tournament_id':T}); return s>=400 and bal('urs-victim')==60,f'second join status {s}; balance still {bal("urs-victim")} (expect 60)'
t('F-02','duplicate join does not double-charge',join_again)
def broke():
    s,d=http('POST','/rest/v1/rpc/join_tournament',A,{'p_tournament_id':T}); return s>=400 and bal('urs-attacker')==0,f'status {s} {str(d.get("message") if isinstance(d,dict) else d)[:60]}'
t('F-03','USER with 0 balance cannot join a paid tournament',broke)
def wd():
    s,d=http('POST','/rest/v1/rpc/withdraw_from_tournament',V,{'p_tournament_id':T}); return s in(200,204) and bal('urs-victim')==110,f'status {s} {str(d)[:70]} (fee refunded, bonus kept) balance {bal("urs-victim")}'
t('F-04','withdraw refunds the net fee',wd)
t('F-04b','current_players returns to 0 after withdrawal',lambda:(lambda c:(c=='0',f'current_players={c}'))(sql(f"select current_players from public.tournaments where id='{T}'")))
def rejoin_wd_no_double():
    http('POST','/rest/v1/rpc/join_tournament',V,{'p_tournament_id':T}); http('POST','/rest/v1/rpc/withdraw_from_tournament',V,{'p_tournament_id':T}); return bal('urs-victim')==110,f'balance after join/withdraw/join/withdraw = {bal("urs-victim")} (expect 110: no repeat bonus, no double refund)'
t('F-05','join/withdraw/rejoin cycle is money-neutral',rejoin_wd_no_double)
def own_profile():
    s,d=http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-victim']}",V,{'bio':'hello','username':'victim_renamed'},'return=minimal'); b=sql(f"select bio||'/'||username from public.profiles where id='{uid['urs-victim']}'"); return b=='hello/victim_renamed',f'status {s}; {b}'
t('F-06','USER edits own bio/username',own_profile)
def my_profile():
    s,d=http('GET','/rest/v1/my_profile?select=email,phone',V); return s==200 and isinstance(d,list) and len(d)==1 and d[0]['email']=='urs-victim@test.local' and d[0]['phone']=='+111-secret',f'status {s} {d if s!=200 else len(d)} row(s)'
t('F-07','USER reads own email/phone via my_profile (only own row)',my_profile)
def pub():
    s,d=http('GET','/rest/v1/profiles?select=id,username,avatar_url,role&limit=10',None); return s==200 and len(d)>=4,f'anon public profile columns: status {s}, rows {len(d) if isinstance(d,list) else d}'
t('F-08','public profile columns remain readable (leaderboards, public profiles)',pub)
def adminview():
    a=http('GET','/rest/v1/admin_profiles?select=email',AM); u=http('GET','/rest/v1/admin_profiles?select=email',V); return a[0]==200 and len(a[1])>=4 and (u[0]!=200 or u[1]==[]),f'admin rows {len(a[1]) if isinstance(a[1],list) else a}; user -> {u[0]} {str(u[1])[:50]}'
t('F-09','ADMIN reads admin_profiles; USER gets nothing',adminview)
def ban():
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-attacker']}",MD,{'is_banned':True,'ban_reason':'spam'},'return=minimal'); b=sql(f"select is_banned from public.profiles where id='{uid['urs-attacker']}'"); sql(f"update public.profiles set is_banned=false where id='{uid['urs-attacker']}'"); return b=='t',f'moderator ban applied: {b}'
t('F-10','MODERATOR can ban a USER',ban)
def mod_vs_admin():
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['am']}",MD,{'is_banned':True},'return=minimal'); b=sql(f"select is_banned from public.profiles where id='{uid['am']}'"); return b=='f',f'moderator banning an ADMIN -> is_banned={b} (expect f)'
t('F-11','MODERATOR cannot ban an ADMIN',mod_vs_admin)
def admin_role():
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-attacker']}",AM,{'role':'MODERATOR'},'return=minimal'); b=sql(f"select role from public.profiles where id='{uid['urs-attacker']}'"); return b=='USER',f'ADMIN changing a role -> {b} (expect USER: only SUPER_ADMIN may)'
t('F-12','ADMIN cannot change roles',admin_role)
def sam_role():
    http('PATCH',f"/rest/v1/profiles?id=eq.{uid['urs-attacker']}",SAM,{'role':'MODERATOR'},'return=minimal'); b=sql(f"select role from public.profiles where id='{uid['urs-attacker']}'"); sql(f"update public.profiles set role='USER' where id='{uid['urs-attacker']}'"); return b=='MODERATOR',f'SUPER_ADMIN changing a role -> {b}'
t('F-13','SUPER_ADMIN can change roles',sam_role)
def sam_rls():
    sql(f"insert into public.audit_logs(actor_id,action,severity) values ('{uid['am']}','seed.action','info')")
    s,d=http('GET','/rest/v1/audit_logs?select=id&limit=5',SAM); s2,d2=http('GET','/rest/v1/audit_logs?select=id&limit=5',A); return s==200 and len(d)>0 and d2==[],f'SUPER_ADMIN sees {len(d) if isinstance(d,list) else d} audit rows; USER sees {len(d2) if isinstance(d2,list) else d2}'
t('F-14','SUPER_ADMIN reads audit log (policy gap fixed); USER cannot',sam_rls)
def xp_self():
    s,d=http('POST','/rest/v1/rpc/award_gamercred',V,{'p_user_id':uid['urs-victim'],'p_event':'tournament_joined','p_points':0,'p_meta':{}}); return s in(200,204),f'self award status {s} {str(d)[:80]}'
t('F-15','signed-in USER can trigger their own legitimate XP event',xp_self)
def xp_other():
    s,d=http('POST','/rest/v1/rpc/award_gamercred',V,{'p_user_id':uid['urs-attacker'],'p_event':'tournament_joined','p_points':50,'p_meta':{}}); x=sql(f"select xp from public.profiles where id='{uid['urs-attacker']}'"); return x=='0',f'award to another user: status {s}, their xp {x}'
t('F-16',"USER cannot award XP to someone else",xp_other)
def create_t():
    s,d=http('POST','/rest/v1/tournaments',V,{'name':'Fair Cup','date':'2027-01-01T00:00:00Z','prize_pool':0,'prize_amount':0,'max_players':8,'duration':'1h','entry_fee':10,'currency':'PP','bracket_type':'single_elimination','format':'best_of_1','tournament_family':'esports','tournament_type':'single_elimination'},'return=representation'); return s in(200,201),f'status {s} {str(d)[:80]}'
t('F-17','USER can create a normally-funded tournament',create_t)
def notif_self():
    s,d=http('POST','/rest/v1/notifications',V,{'user_id':uid['urs-victim'],'type':'follow','title':'self','body':'self'},'return=minimal'); return s in(200,201,403),f'status {s} (direct insert policy; RPC create_notification is the intended path)'
t('F-18','notification path (info)',notif_self)
def open_dispute_own():
    m=sql(f"insert into public.matches(tournament_id,player1_id) values ('{T}','{uid['urs-victim']}') returning id").split()[0]
    s,d=http('POST','/rest/v1/disputes',V,{'match_id':m,'opened_by':uid['urs-victim'],'reason':'bad result','state':'open'},'return=minimal'); s2,d2=http('GET','/rest/v1/disputes?select=reason',V); return s in(200,201) and len(d2)>=1,f'insert {s}; reads own dispute rows {len(d2) if isinstance(d2,list) else d2}'
t('F-19','USER can open and read their own dispute',open_dispute_own)
json.dump(R,open('supabase/audit/.work/positive_after.json','w'),indent=1)
print(f"\n{sum(r['pass_'] for r in R)}/{len(R)} pass")
