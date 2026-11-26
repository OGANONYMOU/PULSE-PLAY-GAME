import json, threading
ns={}; exec(open('supabase/audit/probe.py').read().split("R=[]\ndef probe")[0],ns)
http,sql,U,uid,T=ns['http'],ns['sql'],ns['U'],ns['uid'],ns['T']
R=[]
def t(id,title,fn):
    try: ok,ev=fn()
    except Exception as e: ok,ev=False,f'error: {e}'
    R.append(dict(id=id,title=title,pass_=bool(ok),evidence=str(ev)[:160])); print('PASS' if ok else 'FAIL',id,title,'|',str(ev)[:150])
def par(fns):
    out=[None]*len(fns); ths=[]
    for i,f in enumerate(fns):
        def run(i=i,f=f): out[i]=f()
        th=threading.Thread(target=run); ths.append(th)
    [x.start() for x in ths]; [x.join() for x in ths]; return out
bal=lambda n: int(sql(f"select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='{uid[n]}'"))
def reset(fee=50, maxp=16, status='upcoming'):
    sql("delete from public.tournament_participants; delete from public.pulsepoints_ledger; delete from public.tournament_wallet_transactions; delete from public.xp_events; update public.profiles set xp=0, level=1, gamercred_score=0")
    sql(f"update public.tournaments set created_by='{uid['am']}', entry_fee={fee}, max_players={maxp}, current_players=0, status='{status}' where id='{T}'")
def fund(n,amt): sql(f"insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) values ('{uid[n]}',{amt},'seed',{amt})")
join=lambda n,tid=T: (lambda: http('POST','/rest/v1/rpc/join_tournament',U[n],{'p_tournament_id':tid}))
V='urs-victim'
reset(); fund(V,100)
def c1():
    res=par([join(V) for _ in range(12)])
    ok=sum(1 for s,_ in res if s==200); rows=sql(f"select count(*) from public.tournament_participants where user_id='{uid[V]}' and status<>'withdrawn'")
    fee_rows=sql(f"select count(*) from public.pulsepoints_ledger where user_id='{uid[V]}' and delta<0")
    return rows=='1' and fee_rows=='1' and bal(V)==60, f'12 parallel joins: {ok} accepted, participant rows {rows}, fee charges {fee_rows}, balance {bal(V)} (expect 60)'
t('C-01','12 parallel joins by one user charge exactly once',c1)
def c2():
    reset(); fund(V,50)
    # second paid tournament
    T2='bbbbbbbb-0000-4000-8000-000000000002'
    sql(f"insert into public.tournaments(id,name,status,date,prize_pool,max_players,duration,entry_fee,prize_amount,currency,created_by,bracket_type,format,tournament_family,tournament_type) values ('{T2}','Second','upcoming',now()+interval '1 day',0,16,'1h',50,0,'PP','{uid['am']}','single_elimination','best_of_1','esports','single_elimination') on conflict (id) do update set entry_fee=50,status='upcoming',current_players=0")
    res=par([join(V,T),join(V,T2)]*4)
    spent=-int(sql(f"select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id='{uid[V]}' and delta<0"))
    joined=sql(f"select count(*) from public.tournament_participants where user_id='{uid[V]}' and status<>'withdrawn'")
    return bal(V)>=0 and joined=='1' and spent==50, f'balance 50, 8 racing joins across two 50 PP tournaments: joined {joined}, spent {spent}, balance {bal(V)} (never negative)'
t('C-02','racing two paid tournaments cannot overspend a balance',c2)
def c3():
    reset(maxp=2); users=['urs-victim','urs-attacker','sam','am','md']
    for n in users: fund(n,100)
    sql(f"update public.tournaments set created_by='{uid['sam']}' where id='{T}'")
    res=par([join(n) for n in users for _ in range(2)])
    rows=sql(f"select count(*) from public.tournament_participants where tournament_id='{T}' and status<>'withdrawn'")
    cp=sql(f"select current_players from public.tournaments where id='{T}'")
    charged=sql("select count(*) from public.pulsepoints_ledger where delta<0")
    return rows=='2' and charged=='2', f'capacity 2, 10 racing joins by 5 users: seats taken {rows}, current_players {cp}, fees charged {charged}'
t('C-03','the last seats cannot be oversold (capacity 2, 5 users racing)',c3)
def c4():
    reset(); fund(V,100); http('POST','/rest/v1/rpc/join_tournament',U[V],{'p_tournament_id':T})
    before=bal(V); res=par([lambda: http('POST','/rest/v1/rpc/withdraw_from_tournament',U[V],{'p_tournament_id':T}) for _ in range(8)])
    refunds=sql(f"select count(*) from public.pulsepoints_ledger where user_id='{uid[V]}' and delta=50 and reason ilike '%refund%'")
    return bal(V)==before+50, f'8 parallel withdrawals: refunds {refunds}, balance {before}->{bal(V)} (expect +50 once)'
t('C-04','8 parallel withdrawals refund exactly once',c4)
def c5():
    reset(); fund(V,0)
    res=par([lambda: http('POST','/rest/v1/rpc/award_gamercred',U[V],{'p_user_id':uid[V],'p_event':'post_created','p_points':0,'p_meta':{}}) for _ in range(40)])
    xp=int(sql(f"select xp from public.profiles where id='{uid[V]}'")); ev=sql(f"select coalesce(sum(xp_gained),0) from public.xp_events where user_id='{uid[V]}'")
    return xp<=100 and int(ev)<=100, f'40 parallel XP claims (5 each): xp {xp}, events sum {ev} (cap 100)'
t('C-05','40 parallel XP claims cannot exceed the 100/day cap',c5)
json.dump(R,open('supabase/audit/.work/concurrency_after.json','w'),indent=1); print(f"\n{sum(r['pass_'] for r in R)}/{len(R)} pass")
