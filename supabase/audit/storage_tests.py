import json,urllib.request,urllib.error,base64
ns={}; exec(open('supabase/audit/probe.py').read().split("R=[]\ndef probe")[0],ns)
sql,U,uid,T,ANON=ns['sql'],ns['U'],ns['uid'],ns['T'],ns['ANON']
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
def st(method,path,tok=None,body=None,ctype=None,jsonb=None):
    h={'apikey':ANON,'authorization':'Bearer '+(tok or ANON)}
    if ctype: h['content-type']=ctype
    data=body
    if jsonb is not None: data=json.dumps(jsonb).encode(); h['content-type']='application/json'
    r=urllib.request.Request('http://localhost:54321/storage/v1'+path,method=method,headers=h,data=data)
    try:
        with urllib.request.urlopen(r,timeout=20) as x: t=x.read(); return x.status,t
    except urllib.error.HTTPError as e: return e.code,e.read()
up=lambda tok,b,path,data=PNG,ct='image/png': st('POST',f'/object/{b}/{path}',tok,data,ct)
R=[]
def t(id,title,fn):
    try: ok,ev=fn()
    except Exception as e: ok,ev=False,f'error: {e}'
    R.append(dict(id=id,title=title,pass_=bool(ok),evidence=str(ev)[:150])); print('PASS' if ok else 'FAIL',id,title,'|',str(ev)[:140])
A,V,AM,SAM=U['urs-attacker'],U['urs-victim'],U['am'],U['sam']
ua,uv=uid['urs-attacker'],uid['urs-victim']
SVC=json.load(open('supabase/audit/.work/keys.json'))['service_role']
for b in ('avatars','clips','match-proofs'):
    names=[r.split('|')[0] for r in sql(f"select name from storage.objects where bucket_id='{b}'").split('\n') if r.strip() and 'ERROR' not in r]
    if names: st('DELETE',f'/object/{b}',SVC,jsonb={'prefixes':names})
t('S-01','bucket inventory matches production plus the private proofs bucket',lambda:(lambda b:(b=='avatars:true,clips:true,match-proofs:false',b))(sql("select string_agg(id||':'||public::text, ',' order by id) from storage.buckets")))
t('S-02','USER uploads an avatar into their own folder',lambda:(lambda r:(r[0]==200,f'{r[0]} {r[1][:60]}'))(up(A,'avatars',f'{ua}/me.png')))
t('S-03',"USER cannot upload into ANOTHER user's folder",lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(A,'avatars',f'{uv}/hijack.png')))
t('S-04','USER cannot upload to an arbitrary path (e.g. proofs/evil)',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(A,'avatars','br-proofs/evil.png')))
t('S-05','signed-out visitor cannot upload',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(None,'avatars',f'{ua}/anon.png')))
t('S-06',"USER cannot overwrite or delete another user's avatar",lambda:(lambda a,b:(a[0]>=400 and sql(f"select count(*) from storage.objects where bucket_id='avatars' and name='{ua}/me.png'")=='1',f'overwrite {a[0]}, delete by victim -> object still there'))(st('PUT',f'/object/avatars/{ua}/me.png',V,PNG,'image/png'),st('DELETE',f'/object/avatars/{ua}/me.png',V)))
t('S-07','avatars are publicly readable by URL',lambda:(lambda r:(r[0]==200 and r[1][:4]==PNG[:4],f'{r[0]}'))(st('GET',f'/object/public/avatars/{ua}/me.png')))
t('S-08','owner can delete their own avatar',lambda:(lambda r:(r[0]==200 and sql(f"select count(*) from storage.objects where bucket_id='avatars' and name='{ua}/me.png'")=='0',f'{r[0]}'))(st('DELETE',f'/object/avatars/{ua}/me.png',A)))
t('S-09','clips: own folder allowed, other folder refused',lambda:(lambda a,b:(a[0]==200 and b[0]>=400,f'own {a[0]}, other {b[0]}'))(up(V,'clips',f'{uv}/c.mp4',PNG,'video/mp4'),up(V,'clips',f'{ua}/c.mp4',PNG,'video/mp4')))
t('S-10','clips bucket rejects a non-media file type',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(V,'clips',f'{uv}/x.exe',b'MZ','application/x-msdownload')))
# private proofs
good=f'br-proofs/{T}/{uv}-s1g1-1.png'
t('S-11','participant uploads proof to the private bucket under their own id',lambda:(lambda r:(r[0]==200,f'{r[0]} {r[1][:60]}'))(up(V,'match-proofs',good)))
t('S-12',"cannot upload proof under someone else's id",lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(A,'match-proofs',f'br-proofs/{T}/{uv}-s1g1-2.png')))
t('S-13','proof bucket rejects non-image files',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(up(V,'match-proofs',f'br-proofs/{T}/{uv}-s1g1-3.txt',b'hello','text/plain')))
t('S-14','proof is NOT readable at a public URL',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(st('GET',f'/object/public/match-proofs/{good}')))
sg=lambda tok,p: st('POST',f'/object/sign/match-proofs/{p}',tok,jsonb={'expiresIn':60})
t('S-15','uploader can get a signed URL for their own proof',lambda:(lambda r:(r[0]==200 and b'signedURL' in r[1],f'{r[0]}'))(sg(V,good)))
t('S-16','a stranger cannot get a signed URL',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(sg(A,good)))
t('S-17','signed-out visitor cannot get a signed URL',lambda:(lambda r:(r[0]>=400,f'{r[0]}'))(sg(None,good)))
t('S-18','the signed URL actually serves the file',lambda:(lambda r:(r[0]==200 and r[1][:4]==PNG[:4],f'{r[0]}'))(st('GET',(lambda u:u if u.startswith('/object') else '/'+u.split('/storage/v1/')[-1])(json.loads(sg(V,good)[1])['signedURL']))) if sg(V,good)[0]==200 else (False,'no signed url'))
t('S-19','tournament staff (SUPER_ADMIN) can view the proof',lambda:(lambda r:(r[0]==200,f'{r[0]}'))(sg(SAM,good)))
t('S-20','stranger cannot list or delete the proof',lambda:(lambda a,b:(sql(f"select count(*) from storage.objects where bucket_id='match-proofs'")=='1' and json.loads(b[1])==[],f'delete by stranger {a[0]}, list {b[0]} -> {b[1][:20]}; object intact'))(st('DELETE',f'/object/match-proofs/{good}',A),st('POST','/object/list/match-proofs',A,jsonb={'prefix':'','limit':10})))
json.dump(R,open('supabase/audit/.work/storage_after.json','w'),indent=1); print(f"\n{sum(r['pass_'] for r in R)}/{len(R)} pass")
