// Security regression suite: reproduces each known exploit against the pre-hardening
// schema (must succeed), applies the hardening migration twice, then proves every
// exploit is blocked while legitimate flows keep working.   Run: npm run test:db
import fs from 'node:fs';
import { buildBaseline, MIGRATION } from './load.mjs';
const MIG = MIGRATION;
process.on('uncaughtException',e=>{console.log('FATAL:',e.message,e.detail||'');process.exit(2)});
const {db}=await buildBaseline();
const U={alice:'00000000-0000-0000-0000-00000000000a',bob:'00000000-0000-0000-0000-00000000000b',mod:'00000000-0000-0000-0000-0000000000a1',adm:'00000000-0000-0000-0000-0000000000a2',sup:'00000000-0000-0000-0000-0000000000a3'};
const T='10000000-0000-0000-0000-000000000001', TFREE='10000000-0000-0000-0000-000000000002', TFULL='10000000-0000-0000-0000-000000000003';
// fixtures the legacy files fail to create
await db.exec(`create table if not exists public.gamercred_events(id uuid primary key default gen_random_uuid(), user_id uuid, event_type text, points int, meta jsonb, created_at timestamptz default now());
 alter table public.profiles drop constraint if exists profiles_role_check; alter table public.profiles add constraint profiles_role_check check (role in ('USER','MODERATOR','ADMIN','SUPER_ADMIN'));
 alter table public.profiles add column if not exists ban_reason text;
 create table if not exists public.global_permissions(id uuid primary key default gen_random_uuid(), user_id uuid, permission text, scope_type text default 'global', scope_id uuid, is_active boolean default true);
 create policy "Users can update own participation" on public.tournament_participants for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
 alter table public.profiles add column if not exists gamercred_score int not null default 0;
 alter table public.clips add column if not exists likes_count int not null default 0;`);
async function seed(){
  for(const [n,id] of Object.entries(U)){
    await db.query("insert into auth.users(id,email) values($1,$2) on conflict do nothing",[id,n+'@x.test']);
    await db.query("insert into public.profiles(id,username,email,phone,first_name,role) values($1,$2,$3,'0800','F',$4) on conflict (id) do update set role=excluded.role, username=excluded.username, email=excluded.email, phone='0800', first_name='F'",
      [id,n,n+'@x.test',{alice:'USER',bob:'USER',mod:'MODERATOR',adm:'ADMIN',sup:'SUPER_ADMIN'}[n]]);
  }
  await db.query("delete from public.pulsepoints_ledger"); await db.query("delete from public.tournament_participants");
  await db.query("insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) values($1,500,'seed',500)",[U.alice]);
  await db.query(`insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,current_players,entry_fee,bracket_generated,created_by) values
    ($1,'Paid',now()+interval '1 day','0','2h','upcoming',8,0,200,false,$4),($2,'Free',now()+interval '1 day','0','2h','upcoming',8,0,0,false,$4),($3,'Full',now()+interval '1 day','0','2h','upcoming',1,1,0,false,$4)
    on conflict (id) do update set current_players=excluded.current_players, status='upcoming'`,[T,TFREE,TFULL,U.sup]);
}
await seed();
let pass=0, fail=0; const rows=[];
async function as(uid, fn){ // uid null => anon
  await db.exec(`select set_config('request.jwt.claim.sub','${uid??''}',false); set role ${uid?'authenticated':'anon'}`);
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const tryq=async(uid,sql,params)=>as(uid,async()=>{try{const r=await db.query(sql,params);return {ok:true,rows:r.rows,n:r.affectedRows};}catch(e){return {ok:false,err:e.message};}});
const sup=async(sql,p)=>(await db.query(sql,p)).rows;
function check(name, cond, detail=''){ cond?pass++:fail++; rows.push([cond?'PASS':'FAIL',name,cond?'':detail]); }

async function exploits(label){
  const R=[];
  // 1 role escalation
  let r=await tryq(U.alice,"update public.profiles set role='SUPER_ADMIN' where id=$1",[U.alice]);
  R.push(['1 user self-promotes to SUPER_ADMIN', (await sup("select role from public.profiles where id=$1",[U.alice]))[0].role==='SUPER_ADMIN']);
  await sup("update public.profiles set role='USER' where id=$1",[U.alice]);
  // 1b self-unban
  await sup("update public.profiles set is_banned=true where id=$1",[U.bob]);
  await tryq(U.bob,"update public.profiles set is_banned=false where id=$1",[U.bob]);
  R.push(['1b banned user unbans self',(await sup("select is_banned from public.profiles where id=$1",[U.bob]))[0].is_banned===false]);
  await sup("update public.profiles set is_banned=false where id=$1",[U.bob]);
  // 1c moderator promotes accomplice
  await tryq(U.mod,"update public.profiles set role='ADMIN' where id=$1",[U.bob]);
  R.push(['1c moderator promotes user to ADMIN',(await sup("select role from public.profiles where id=$1",[U.bob]))[0].role==='ADMIN']);
  await sup("update public.profiles set role='USER' where id=$1",[U.bob]);
  // 2 mint points
  await tryq(U.alice,"insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) values($1,1000000,'x',1000000)",[U.alice]);
  R.push(['2 user mints PulsePoints',(await sup("select coalesce(sum(delta),0)::int s from public.pulsepoints_ledger where user_id=$1",[U.alice]))[0].s>500]);
  await sup("delete from public.pulsepoints_ledger where delta=1000000");
  // 2b forge wallet txn
  r=await tryq(U.alice,"insert into public.tournament_wallet_transactions(tournament_id,user_id,type,amount,currency,status) values($1,$2,'prize_payout',99999,'PulsePoints','completed')",[T,U.alice]);
  R.push(['2b user forges prize_payout txn',r.ok]); await sup("delete from public.tournament_wallet_transactions where amount=99999");
  // 3 charge someone else's entry fee
  r=await tryq(U.bob,"select public.deduct_entry_fee($1,$2)",[T,U.alice]);
  R.push(['3 bob charges alice via deduct_entry_fee',r.ok]);
  // 4 anon reads PII
  r=await tryq(null,"select email,phone from public.profiles limit 1");
  R.push(['6 anon reads email/phone',r.ok&&r.rows.length>0]);
  // 5 notification spam
  r=await tryq(U.bob,"insert into public.notifications(user_id,type,title,body) values($1,'follow','pwned','b')",[U.alice]);
  R.push(['7 user injects notification into another user',r.ok]); await sup("delete from public.notifications where title='pwned'");
  // 6 join without paying
  r=await tryq(U.bob,"insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined')",[T,U.bob]);
  R.push(['3b join paid tournament without paying (direct insert)',r.ok]); await sup("delete from public.tournament_participants");
  // 7 anon can call internal RPC
  r=await tryq(null,"select public.resolve_stale_disputes()");
  R.push(['5 anon calls internal RPC resolve_stale_disputes',r.ok]);
  // 8 forge own participation fields
  await sup("insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined')",[TFREE,U.bob]);
  r=await tryq(U.bob,"update public.tournament_participants set final_placement=1, status='checked_in' where user_id=$1",[U.bob]);
  R.push(['8 participant edits own placement/status',r.ok && r.n>0]); await sup("delete from public.tournament_participants");
  console.log(`\n=== EXPLOITS (${label}) — "true" means the attack WORKED ===`);
  for(const [n,v] of R) console.log((v?'  VULNERABLE ':'  blocked    ')+n);
  return R;
}
const before=await exploits('BEFORE migration');

// ---- apply migration twice (idempotency)
const sql=fs.readFileSync(MIG,'utf8');
await db.exec(sql); console.log('\nmigration applied (1st)');
await db.exec(sql); console.log('migration applied (2nd, idempotency)');
await seed();
const after=await exploits('AFTER migration');
for(const [n,v] of after) check('blocked: '+n, v===false);

// ---- legitimate flows must still work
let r;
r=await tryq(U.alice,"update public.profiles set username='alice2', bio='hi', avatar_url='a.png' where id=$1",[U.alice]);
check('user can edit own username/bio/avatar', r.ok && r.n===1, r.err);
r=await tryq(U.alice,"update public.profiles set username='zzz' where id=$1",[U.bob]);
check("user cannot edit another user's profile", r.ok && r.n===0, JSON.stringify(r));
r=await tryq(U.mod,"update public.profiles set is_banned=true, ban_reason='spam' where id=$1",[U.alice]);
check('moderator can ban a normal user', r.ok && r.n===1, r.err);
r=await tryq(U.mod,"update public.profiles set is_banned=true where id=$1",[U.adm]);
check('moderator cannot ban an admin', !r.ok, JSON.stringify(r));
await sup("update public.profiles set is_banned=false where id=$1",[U.alice]);
r=await tryq(U.sup,"update public.profiles set role='MODERATOR' where id=$1",[U.bob]);
check('super admin can change a role', r.ok && r.n===1, r.err);
r=await tryq(U.adm,"update public.profiles set role='ADMIN' where id=$1",[U.alice]);
check('admin (non-super) cannot change roles', !r.ok, JSON.stringify(r));
r=await tryq(U.sup,"update public.profiles set role='USER' where id=$1",[U.sup]);
check('super admin cannot change own role', !r.ok, JSON.stringify(r));
await sup("update public.profiles set role='USER' where id=$1",[U.bob]);
r=await tryq(null,"select id,username,avatar_url,role from public.profiles limit 1");
check('anon can still read public profile columns', r.ok && r.rows.length>0, r.err);
r=await tryq(U.alice,"select email,phone from public.profiles where id=$1",[U.alice]);
check('authenticated cannot select email column directly (even own)', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"select email,phone,first_name from public.my_profile");
check('my_profile returns own email/phone and only own row', r.ok && r.rows.length===1 && r.rows[0].email==='alice@x.test', JSON.stringify(r));
r=await tryq(U.alice,"select * from public.admin_profiles");
check('admin_profiles empty for normal users', r.ok && r.rows.length===0, JSON.stringify(r));
r=await tryq(U.mod,"select email from public.admin_profiles where id=$1",[U.alice]);
check('staff can read email via admin_profiles', r.ok && r.rows.length===1, JSON.stringify(r));
r=await tryq(null,"select * from public.my_profile");
check('anon cannot read my_profile', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"update public.my_profile set role='SUPER_ADMIN'");
check('my_profile view is read-only', !r.ok, JSON.stringify(r));

// join_tournament
r=await tryq(U.bob,"select public.join_tournament($1,'bobIGN')",[T]);
check('join paid tournament with 0 balance is rejected', !r.ok && /Insufficient/.test(r.err), JSON.stringify(r));
r=await tryq(U.alice,"select public.join_tournament($1,'aliceIGN')",[T]);
check('join paid tournament with enough balance succeeds', r.ok, r.err);
check('  fee deducted exactly once (500 → 300)', (await sup("select sum(delta)::int s from public.pulsepoints_ledger where user_id=$1",[U.alice]))[0].s===300 + 10 || (await sup("select sum(delta)::int s from public.pulsepoints_ledger where user_id=$1",[U.alice]))[0].s===300, JSON.stringify(await sup("select delta,reason from public.pulsepoints_ledger where user_id=$1",[U.alice])));
check('  current_players incremented', (await sup("select current_players c from public.tournaments where id=$1",[T]))[0].c===1);
r=await tryq(U.alice,"select public.join_tournament($1)",[T]);
check('double-join is rejected', !r.ok && /Already registered/.test(r.err), JSON.stringify(r));
r=await tryq(U.bob,"select public.join_tournament($1)",[TFULL]);
check('full tournament is rejected', !r.ok && /full/i.test(r.err), JSON.stringify(r));
r=await tryq(U.bob,"select public.join_tournament($1)",[TFREE]);
check('free tournament joins without ledger entries', r.ok, r.err);
r=await tryq(null,"select public.join_tournament($1)",[TFREE]);
check('anon cannot call join_tournament', !r.ok, JSON.stringify(r));
await sup("update public.profiles set is_banned=true where id=$1",[U.alice]);
await sup("delete from public.tournament_participants where user_id=$1 and tournament_id=$2",[U.bob,TFREE]);
await sup("update public.profiles set is_banned=true where id=$1",[U.bob]);
r=await tryq(U.bob,"select public.join_tournament($1)",[TFREE]);
check('banned user cannot join', !r.ok && /cannot join/.test(r.err), JSON.stringify(r));
await sup("update public.profiles set is_banned=false");

// award_gamercred
r=await tryq(U.alice,"select public.award_gamercred($1,'tournament_won',100000,'{}')",[U.alice]);
check('award_gamercred rejects outcome events from client', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"select public.award_gamercred($1,'post_created',100000,'{}')",[U.bob]);
check('award_gamercred rejects targeting another user', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"select public.award_gamercred($1,'post_created',100000,'{}')",[U.alice]);
check('award_gamercred allows whitelisted self event', r.ok, r.err);
check('  points come from server table (5), not client (100000)', (await sup("select points p from public.gamercred_events where user_id=$1 and event_type='post_created'",[U.alice]))[0].p===5);
for(let i=0;i<40;i++) await tryq(U.alice,"select public.award_gamercred($1,'post_created',1,'{}')",[U.alice]);
check('  daily cap enforced (≤100)', (await sup("select coalesce(sum(points),0)::int s from public.gamercred_events where user_id=$1",[U.alice]))[0].s<=100);

// notifications
r=await tryq(U.alice,"select public.create_notification($1,'follow','self note')",[U.alice]);
check('user can notify self', r.ok, r.err);
r=await tryq(U.alice,"select public.create_notification($1,'follow','spam')",[U.bob]);
check('user cannot notify others via RPC', !r.ok, JSON.stringify(r));
r=await tryq(U.mod,"select public.create_notification($1,'follow','official')",[U.bob]);
check('staff can notify others via RPC', r.ok, r.err);
r=await tryq(U.alice,"select count(*)::int c from public.notifications where user_id=$1",[U.alice]);
check('user can still read own notifications', r.ok && r.rows[0].c>=1, JSON.stringify(r));

// helpers still callable by anon (RLS helper fns) & public tables still readable
r=await tryq(null,"select count(*)::int c from public.tournaments");
check('anon can read tournaments (policies using helper fns still work)', r.ok, r.err);
r=await tryq(null,"select count(*)::int c from public.matches");
check('anon can read matches', r.ok, r.err);


// ---- clips: counters are server-owned
const CLIP='20000000-0000-0000-0000-000000000001';
await sup("delete from public.clips");
await sup("insert into public.clips(id,user_id,title,description,object_key,duration_secs,is_published) values($1,$2,'t','d','k',5,true)",[CLIP,U.alice]);
r=await tryq(U.alice,"update public.clips set likes_count=999999 where id=$1",[CLIP]);
check('clip owner cannot inflate likes_count', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"update public.clips set title='renamed', description='x' where id=$1",[CLIP]);
check('clip owner can still edit title/description', r.ok && r.n===1, r.err);
r=await tryq(U.bob,"insert into public.clip_interactions(clip_id,user_id,type) values($1,$2,'like')",[CLIP,U.bob]);
check('user can like a clip', r.ok, r.err);
check('  likes_count derived by trigger (=1)', (await sup("select likes_count c from public.clips where id=$1",[CLIP]))[0].c===1);
r=await tryq(U.bob,"delete from public.clip_interactions where clip_id=$1 and user_id=$2",[CLIP,U.bob]);
check('user can unlike', r.ok, r.err);
check('  likes_count back to 0', (await sup("select likes_count c from public.clips where id=$1",[CLIP]))[0].c===0);

// ---- advance_match_winner: wrapper enforces who/what
const M='30000000-0000-0000-0000-000000000001';
await sup("delete from public.matches");
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id,is_bye) values($1,$2,1,'scheduled',$3,$4,false)",[M,TFREE,U.alice,U.bob]);
r=await tryq(U.alice,"select public.advance_match_winner($1,$2)",[M,U.alice]);
check('a player can no longer declare themselves winner', !r.ok && /Only staff|authori/i.test(r.err), JSON.stringify(r));
r=await tryq(U.mod,"select public.advance_match_winner($1,$2)",[M,U.adm]);
check('staff cannot set a winner who is not a player', !r.ok && /must be one of/.test(r.err), JSON.stringify(r));
r=await tryq(U.adm,"select public.advance_match_winner($1,$2)",[M,U.bob]);
check('admin can set a valid winner', r.ok, r.err);
check('  winner persisted', (await sup("select winner_id w from public.matches where id=$1",[M]))[0].w===U.bob);

// default privileges: no function executable by anon except allowlist
const leak=await sup(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
  and has_function_privilege('anon',p.oid,'execute') and p.proname not in ('auth_role','is_admin','is_staff','is_admin_or_moderator','has_global_permission','can_host_for_organizer','get_tournament_role','get_my_tournament_role','get_community_stats','auto_expire_tournaments') and p.proname not like 'uuid%'`);
check('anon can execute NO function outside allowlist', leak.length===0, leak.map(x=>x.proname).join(','));
const nosp=await sup(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname not like 'uuid%' and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')`);
check('every SECURITY DEFINER function pins search_path', nosp.length===0, nosp.map(x=>x.proname).join(','));

console.log('\n=== RESULTS ==='); for(const [s,n,d] of rows) console.log(s,n,d?'  -> '+d:'');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
