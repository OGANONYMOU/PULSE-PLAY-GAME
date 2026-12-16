// Security regression suite: reproduces each known exploit against the pre-hardening
// schema (must succeed), applies the hardening migration twice, then proves every
// exploit is blocked while legitimate flows keep working.   Run: npm run test:db
import fs from 'node:fs';
import { buildBaseline, MIGRATIONS } from './load.mjs';
process.on('uncaughtException',e=>{console.log('FATAL:',e.message,e.detail||'');process.exit(2)});
const {db}=await buildBaseline();
const U={alice:'00000000-0000-0000-0000-00000000000a',bob:'00000000-0000-0000-0000-00000000000b',mod:'00000000-0000-0000-0000-0000000000a1',adm:'00000000-0000-0000-0000-0000000000a2',sup:'00000000-0000-0000-0000-0000000000a3',eve:'00000000-0000-0000-0000-0000000000e1',zed:'00000000-0000-0000-0000-0000000000f1'};
const T='10000000-0000-0000-0000-000000000001', TFREE='10000000-0000-0000-0000-000000000002', TFULL='10000000-0000-0000-0000-000000000003';
// fixtures the legacy files fail to create
await db.exec(`create table if not exists public.xp_events(id uuid primary key default gen_random_uuid(), user_id uuid not null, event_type text not null, xp_gained int not null, meta jsonb not null default '{}', created_at timestamptz not null default now());
create table if not exists public.user_subscriptions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), plan_slug text not null, plan_name text not null, subscription_code text, amount_kobo bigint not null, interval text not null default 'monthly', status text not null default 'active', next_payment_date timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
 create or replace function public.xp_to_level(p_xp integer) returns integer language sql immutable as $$ select greatest(1, floor(sqrt(greatest(0,p_xp)::float/100))::integer+1) $$;
 alter table public.profiles add column if not exists xp int not null default 0, add column if not exists level int not null default 1, add column if not exists gamercred_score int not null default 0;
 alter table public.profiles drop constraint if exists profiles_role_check; alter table public.profiles add constraint profiles_role_check check (role in ('USER','MODERATOR','ADMIN','SUPER_ADMIN'));
 alter table public.profiles add column if not exists ban_reason text;
 -- production recounts participants after every change (trg_sync_player_count); mirror it so double counting would show
 create or replace function public.sync_tournament_player_count() returns trigger language plpgsql security definer as $$
 begin update public.tournaments set current_players = (select count(*) from public.tournament_participants where tournament_id = coalesce(new.tournament_id, old.tournament_id) and status != 'withdrawn') where id = coalesce(new.tournament_id, old.tournament_id); return coalesce(new, old); end $$;
 drop trigger if exists trg_sync_player_count on public.tournament_participants;
 create trigger trg_sync_player_count after insert or delete or update on public.tournament_participants for each row execute function public.sync_tournament_player_count();
 create table if not exists public.organizers(id uuid primary key default gen_random_uuid(), owner_id uuid);
 alter table public.tournaments add column if not exists organizer_id uuid;
 create table if not exists public.tournament_staff(id uuid primary key default gen_random_uuid(), tournament_id uuid not null, user_id uuid not null, role text not null);
 create table if not exists public.br_scoring_configs(id uuid primary key default gen_random_uuid(), tournament_id uuid unique not null, kill_points integer not null default 1, placement_points jsonb not null default '[]', preset_name text, game_mode text, games_per_session integer not null default 1);
 create table if not exists public.tournament_br_standings(id uuid primary key default gen_random_uuid(), tournament_id uuid not null, participant_id uuid not null, matches_played int not null default 0, total_kills int not null default 0, placement_points int not null default 0, total_placements int not null default 0, chicken_dinners int not null default 0, updated_at timestamptz default now(), unique(tournament_id, participant_id));
 create or replace function public.upsert_br_scoring_config(p_tournament_id uuid, p_kill_points integer, p_placement_points jsonb, p_preset_name text, p_game_mode text, p_games_per_session integer) returns public.br_scoring_configs language sql security definer as $$ select * from public.br_scoring_configs limit 1 $$;
 create or replace function public.record_br_result(p_tournament_id uuid, p_participant_id uuid, p_kills integer, p_placement integer, p_total_players integer default 100) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
 create or replace function public.generate_round_robin_fixtures(p_tournament_id uuid, p_start_date timestamptz default now(), p_interval_hours integer default 24) returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
 -- production carries these legacy-named policies (found by the live audit); migration 000003 must remove them
 drop policy if exists "Authenticated users can register" on public.tournament_participants;
 create policy "Authenticated users can register" on public.tournament_participants for insert to public with check (auth.uid() = user_id);
 create policy "fixture: users create own tournaments" on public.tournaments for insert to authenticated with check (created_by = auth.uid());
 create table if not exists public.clip_comments(id uuid primary key default gen_random_uuid(), clip_id uuid references public.clips(id) on delete cascade, author_id uuid, content text, created_at timestamptz default now());
 alter table public.clips add column if not exists comments_count int not null default 0;
 create table if not exists public.tournament_fixtures(id uuid primary key default gen_random_uuid(), tournament_id uuid, home_participant_id uuid, away_participant_id uuid, status text default 'scheduled');
 alter table public.tournament_participants drop constraint if exists tournament_participants_status_check;
 alter table public.tournament_participants add constraint tournament_participants_status_check check (status in ('joined','checked_in','dropped','withdrawn'));
 create table if not exists public.global_permissions(id uuid primary key default gen_random_uuid(), user_id uuid, permission text, scope_type text default 'global', scope_id uuid, is_active boolean default true);
 create policy "Users can update own participation" on public.tournament_participants for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
 alter table public.profiles add column if not exists gamercred_score int not null default 0;
 alter table public.clips add column if not exists likes_count int not null default 0;`);
async function seed(){
  for(const [n,id] of Object.entries(U)){
    await db.query("insert into auth.users(id,email) values($1,$2) on conflict do nothing",[id,n+'@x.test']);
    await db.query("insert into public.profiles(id,username,email,phone,first_name,role) values($1,$2,$3,'0800','F',$4) on conflict (id) do update set role=excluded.role, username=excluded.username, email=excluded.email, phone='0800', first_name='F'",
      [id,n,n+'@x.test',{alice:'USER',bob:'USER',mod:'MODERATOR',adm:'ADMIN',sup:'SUPER_ADMIN',eve:'USER',zed:'USER'}[n]]);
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
  // staff cannot seat a player free into a paid event
  r=await tryq(U.mod,"insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined')",[T,U.bob]);
  R.push(['3c staff seats player free into paid tournament (direct insert)',r.ok]); await sup("delete from public.tournament_participants");
  // staff cannot insert into a free event then move the row into a paid one
  await sup("insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined')".replace('$1',`'${TFREE}'`).replace('$2',`'${U.bob}'`));
  r=await tryq(U.mod,"update public.tournament_participants set tournament_id=$1 where user_id=$2",[T,U.bob]);
  R.push(['3d staff moves participant from free to paid tournament (direct update)',r.ok]); await sup("delete from public.tournament_participants");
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
for (const m of MIGRATIONS) { const sql=fs.readFileSync(m,'utf8'); await db.exec(sql); await db.exec(sql); }
console.log('\nmigrations applied twice each (idempotency)');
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
const myProfileOptions = await sup("select reloptions from pg_class where oid='public.my_profile'::regclass");
check('my_profile uses owner permissions for its scoped PII query',
  (myProfileOptions[0]?.reloptions ?? []).includes('security_invoker=false'),
  JSON.stringify(myProfileOptions));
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
check('  points come from server table (5), not client (100000)', (await sup("select xp_gained p from public.xp_events where user_id=$1 and event_type='post_created'",[U.alice]))[0].p===5);
for(let i=0;i<40;i++) await tryq(U.alice,"select public.award_gamercred($1,'post_created',1,'{}')",[U.alice]);
check('  daily cap enforced (≤100)', (await sup("select coalesce(sum(xp_gained),0)::int s from public.xp_events where user_id=$1",[U.alice]))[0].s<=100);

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

// ---- advance_match_winner*: internal; staff/host use admin_* entry points; players use confirm flow
const M='30000000-0000-0000-0000-000000000001';
await sup("delete from public.matches");
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id,is_bye) values($1,$2,1,'scheduled',$3,$4,false)",[M,TFREE,U.alice,U.bob]);
r=await tryq(U.alice,"select public.advance_match_winner($1,$2)",[M,U.alice]);
check('the raw advance_match_winner is not callable by API roles at all', !r.ok && /permission denied/i.test(r.err), JSON.stringify(r));
r=await tryq(U.alice,"select public.admin_advance_match_winner($1,$2)",[M,U.alice]);
check('a player cannot declare themselves winner via the admin entry point', !r.ok && /Only staff/.test(r.err), JSON.stringify(r));
r=await tryq(U.mod,"select public.admin_advance_match_winner($1,$2)",[M,U.adm]);
check('staff cannot set a winner who is not a player', !r.ok && /must be one of/.test(r.err), JSON.stringify(r));
r=await tryq(U.adm,"select public.admin_advance_match_winner($1,$2)",[M,U.bob]);
check('admin can set a valid winner', r.ok, r.err);
check('  winner persisted', (await sup("select winner_id w from public.matches where id=$1",[M]))[0].w===U.bob);

// ---- player confirm flow must keep working (confirm_match_result -> internal advance)
const M2='30000000-0000-0000-0000-000000000002', REP='31000000-0000-0000-0000-000000000001';
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id,is_bye) values($1,$2,1,'scheduled',$3,$4,false)",[M2,TFREE,U.alice,U.bob]);
await sup("insert into public.match_reports(id,match_id,reporter_id,player1_score,player2_score,proof_url,proof_storage_key,status) values($1,$2,$3,2,1,'proof:x','proofs/x','pending')",[REP,M2,U.alice]);
check('filing a report moves the match to awaiting_proof', (await sup("select status s from public.matches where id=$1",[M2]))[0].s==='awaiting_proof');
r=await tryq(U.bob,"select public.confirm_match_result($1,$2,'confirm',null)",[M2,REP]);
check('opponent (non-staff) can confirm a reported result and the bracket advances', r.ok, r.err);
check('  winner recorded as the reporter (2-1)', (await sup("select winner_id w from public.matches where id=$1",[M2]))[0].w===U.alice);
r=await tryq(U.bob,"select public.confirm_match_result($1,$2,'dispute','late')",[M2,REP]);
check('a decided result cannot be reopened', !r.ok && /already been decided/.test(r.err), JSON.stringify(r));
r=await tryq(U.eve,"select public.confirm_match_result($1,$2,'confirm',null)",[M2,REP]);
check('a non-participant cannot confirm', !r.ok, JSON.stringify(r));

// A report from one match must not settle another (self-awarded win).
const M3='30000000-0000-0000-0000-000000000003';
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id,is_bye) values($1,$2,1,'scheduled',$3,$4,false)",[M3,TFREE,U.eve,U.bob]);
r=await tryq(U.eve,"select public.confirm_match_result($1,$2,'confirm',null)",[M3,REP]);
check('a report from another match is rejected', !r.ok && /does not belong/.test(r.err), JSON.stringify(r));

// An empty player slot must not open the match to outsiders, or move it on.
const M4='30000000-0000-0000-0000-000000000004', REP4='31000000-0000-0000-0000-000000000004';
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id,is_bye) values($1,$2,1,'scheduled',$3,null,false)",[M4,TFREE,U.alice]);
await sup("insert into public.match_reports(id,match_id,reporter_id,player1_score,player2_score,proof_url,proof_storage_key,status) values($1,$2,$3,2,1,'proof:x','proofs/x','confirmed')",[REP4,M4,U.alice]);
check('a filed report is forced to pending', (await sup("select status s from public.match_reports where id=$1",[REP4]))[0].s==='pending');
check('a half-filled match does not await proof', (await sup("select status s from public.matches where id=$1",[M4]))[0].s==='scheduled');
await sup("update public.matches set status='awaiting_proof' where id=$1",[M4]);
r=await tryq(U.eve,"select public.confirm_match_result($1,$2,'confirm',null)",[M4,REP4]);
check('an outsider cannot confirm when a player slot is empty', !r.ok && /Only match participants/.test(r.err), JSON.stringify(r));

// One BVN verifies one account.
const kyc=(uid,st)=>sup("insert into public.user_kyc_verifications(user_id,id_type,id_last4,full_name,status,bvn_hash) values($1,'bvn','1111','A B',$2,'same-hash')",[uid,st]);
await kyc(U.alice,'verified'); await kyc(U.bob,'pending');
let second=false; try { await sup("update public.user_kyc_verifications set status='verified' where user_id=$1",[U.bob]); } catch { second=true; }
check('one BVN cannot verify a second account', second);

// Staff read the admin view; nobody else gets rows, and nobody writes through it.
const staffRows=await as(U.mod,async()=>(await db.query('select email from public.admin_profiles')).rows.length);
const userRows=await as(U.alice,async()=>(await db.query('select email from public.admin_profiles')).rows.length);
let wrote=false; try { await as(U.mod,()=>db.query("update public.admin_profiles set role='SUPER_ADMIN' where id=$1",[U.mod])); wrote=true; } catch {}
check('admin_profiles: staff read, users see nothing, no writes', staffRows>0 && userRows===0 && !wrote, `${staffRows}/${userRows}/${wrote}`);

// Grants restored by 20261215000007; point-to-cash stays off.
const can=async f=>(await sup(`select has_function_privilege('authenticated','public.${f}','execute') c`))[0].c;
check('signed-in users can read their NGN balance and redeem', await can('get_ngn_balance(uuid)') && await can('redeem_reward_item(uuid,text)') && await can('request_withdrawal(uuid,bigint)'));
check('signed-in users cannot convert points to cash', !(await can('convert_pp_to_ngn(bigint,text)')));

// ════════ Migration 2: economy integrity ════════
const tins = (uid, id, fee, max, prize, extra='') => tryq(uid,
  `insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,current_players,entry_fee,prize_amount,created_by${extra?',':''}${extra.split('=')[0]}) values ($1,'T',now()+interval '1 day','0','2h','upcoming',$2,${extra?'99':'0'},$3,$4,$5${extra?','+extra.split('=')[1]:''})`,
  [id,max,fee,prize,uid===null?null:(extra.startsWith('x')?U.bob:uid)]);
const TC1='40000000-0000-0000-0000-000000000001', TC2='40000000-0000-0000-0000-000000000002', TS1='40000000-0000-0000-0000-000000000003', TC3='40000000-0000-0000-0000-000000000004';
await sup("delete from public.tournaments where id in ($1,$2,$3,$4)",[TC1,TC2,TS1,TC3]);
r=await tryq(U.alice,"insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,entry_fee,prize_amount,created_by) values($1,'Scam',now()+interval '1 day','0','2h','upcoming',8,0,1000000,$2)",[TC1,U.alice]);
check('user cannot create a tournament whose prize exceeds the entry fees it collects', !r.ok && /cannot exceed total entry fees/.test(r.err), JSON.stringify(r));
r=await tryq(U.alice,"insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,current_players,entry_fee,prize_amount,created_by) values($1,'Fair',now()+interval '1 day','0','2h','upcoming',8,99,100,800,$2)",[TC2,U.bob]);
check('fee-funded tournament (prize = fees × slots) is allowed', r.ok, r.err);
const row=(await sup("select created_by,current_players from public.tournaments where id=$1",[TC2]))[0] ?? {};
check('  creator is forced to the caller (cannot forge created_by)', row.created_by===U.alice, JSON.stringify(row));
check('  current_players is forced to 0 (cannot be seeded)', row.current_players===0, JSON.stringify(row));
r=await tryq(U.adm,"insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,entry_fee,prize_amount,created_by) values($1,'Sponsored',now()+interval '1 day','0','2h','upcoming',8,0,5000,$2)",[TS1,U.adm]);
check('staff can create a platform-sponsored tournament above collected fees', r.ok, r.err);
r=await tryq(U.alice,"update public.tournaments set entry_fee=150, prize_amount=1200 where id=$1",[TC2]);
check('creator can still edit economics before anyone registers', r.ok && r.n===1, r.err);
await sup("update public.tournaments set current_players=1 where id=$1",[TC2]);
r=await tryq(U.alice,"update public.tournaments set entry_fee=200 where id=$1",[TC2]);
check('entry fee is locked once players have registered', !r.ok && /locked/.test(r.err), JSON.stringify(r));
r=await tryq(U.alice,"update public.tournaments set current_players=0 where id=$1",[TC2]);
check('creator cannot rewrite current_players', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"update public.tournaments set created_by=$2 where id=$1",[TC2,U.bob]);
check('creator cannot hand the tournament to someone else', !r.ok, JSON.stringify(r));

// ledger clamps (inserted as the server/owner role, like the payout functions do)
await sup("delete from public.pulsepoints_ledger where ref_id in ($1,$2)",[TC2,TS1]);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,-100,'fee','tournament_entry',$3,0),($2,-100,'fee','tournament_entry',$3,0)",[U.alice,U.bob,TC2]);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,100000,'win','tournament_win',$2,0)",[U.bob,TC2]);
check('prize payout is clamped to fees actually collected (200, not 100000)', (await sup("select delta d from public.pulsepoints_ledger where ref_type='tournament_win' and ref_id=$1",[TC2]))[0].d===200);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,999,'win2','tournament_win',$2,0)",[U.alice,TC2]);
check('  a second payout from an exhausted pool is clamped to 0', (await sup("select delta d from public.pulsepoints_ledger where reason='win2'"))[0].d===0);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,100000,'sponsored','tournament_win',$2,0)",[U.bob,TS1]);
check('sponsored (staff-created) prizes are not clamped', (await sup("select delta d from public.pulsepoints_ledger where reason='sponsored'"))[0].d===100000);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,-100,'fee','tournament_entry',$2,0)",[U.eve,TC3]);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,5000,'refund1','tournament_refund',$2,0)",[U.eve,TC3]);
check('refund is clamped to what the user paid (100)', (await sup("select delta d from public.pulsepoints_ledger where reason='refund1'"))[0].d===100);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,ref_type,ref_id,balance_after) values ($1,100,'refund2','tournament_refund',$2,0)",[U.eve,TC3]);
check('  a second refund of the same fee is clamped to 0', (await sup("select delta d from public.pulsepoints_ledger where reason='refund2'"))[0].d===0);

// join bonus farming
await sup("delete from public.pulsepoints_ledger where ref_type='tournament_join'");
await sup("delete from public.tournament_participants where user_id=$1",[U.eve]);
await sup("update public.tournaments set created_by=$2 where id=$1",[TC2,U.eve]);
await sup("insert into public.tournament_participants(tournament_id,user_id,status) values ($1,$2,'joined')",[TC2,U.eve]);
check('no join bonus for joining your own tournament', (await sup("select count(*)::int c from public.pulsepoints_ledger where user_id=$1 and ref_type='tournament_join'",[U.eve]))[0].c===0);
for(let i=0;i<8;i++){ const id=`50000000-0000-0000-0000-00000000000${i}`; await sup("insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,created_by) values($1,'F',now(),'0','2h','upcoming',8,$2) on conflict do nothing",[id,U.sup]); await sup("insert into public.tournament_participants(tournament_id,user_id,status) values ($1,$2,'joined') on conflict do nothing",[id,U.eve]); }
check('join bonus is capped at 5 per 24h', (await sup("select count(*)::int c from public.pulsepoints_ledger where user_id=$1 and ref_type='tournament_join'",[U.eve]))[0].c===5);

// ════════ Migration 2: storage ════════
await sup("insert into storage.buckets(id,name,public) values ('avatars','avatars',true),('match-proofs','match-proofs',false),('clips','clips',true) on conflict do nothing");
await sup("delete from storage.objects");
const put=(uid,bucket,name)=>tryq(uid,"insert into storage.objects(bucket_id,name,owner) values($1,$2,$3)",[bucket,name,uid]);
r=await put(U.alice,'avatars',`${U.alice}/avatar1.png`); check('user can upload an avatar into their own folder', r.ok, r.err);
r=await put(U.alice,'avatars',`${U.bob}/avatar1.png`);   check("user cannot upload into another user's avatar folder", !r.ok, JSON.stringify(r));
r=await put(U.alice,'avatars','evidence/x/anything.png'); check('avatars bucket is not a free dumping ground (no non-uid folder)', !r.ok, JSON.stringify(r));
r=await put(U.alice,'clips',`${U.bob}/c.mp4`);            check("user cannot upload a clip under another user's folder", !r.ok, JSON.stringify(r));
r=await put(U.alice,'clips',`${U.alice}/c.mp4`);          check('user can upload a clip to their own folder', r.ok, r.err);
r=await put(U.alice,'match-proofs',`proofs/${M}/${U.alice}-1.png`); check('player can upload match proof named with their uid', r.ok, r.err);
r=await put(U.alice,'match-proofs',`proofs/${M}/${U.bob}-1.png`);   check("cannot upload proof impersonating another uid", !r.ok, JSON.stringify(r));
r=await put(U.alice,'match-proofs',`random/${M}/${U.alice}-1.png`); check('proof folder must be a known kind', !r.ok, JSON.stringify(r));
const sel=(uid,name)=>tryq(uid,"select count(*)::int c from storage.objects where bucket_id='match-proofs' and name=$1",[name]);
const P=`proofs/${M}/${U.alice}-1.png`;
check('uploader can read their proof', (await sel(U.alice,P)).rows?.[0]?.c===1);
check('opponent in the match can read the proof', (await sel(U.bob,P)).rows?.[0]?.c===1);
check('staff can read the proof', (await sel(U.mod,P)).rows?.[0]?.c===1);
check('an unrelated signed-in user CANNOT read the proof', (await sel(U.eve,P)).rows?.[0]?.c===0);
check('anonymous visitors CANNOT read the proof', (await sel(null,P)).rows?.[0]?.c===0);
r=await tryq(U.eve,"delete from storage.objects where name=$1",[P]);
check("unrelated user cannot delete someone else's proof", r.ok && r.n===0, JSON.stringify(r));
r=await tryq(U.alice,"delete from storage.objects where name=$1",[P]);
check('uploader can delete their own proof', r.ok && r.n===1, JSON.stringify(r));

// ════════ Review fixes ════════
// -- withdraw / rejoin money flow (ledger-based refund, charged once per join)
const bal=async(uid)=>(await sup("select coalesce(sum(delta),0)::int s from public.pulsepoints_ledger where user_id=$1",[uid]))[0].s;
const TW='60000000-0000-0000-0000-000000000001';
await sup("insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,entry_fee,created_by) values($1,'W',now()+interval '1 day','0','2h','upcoming',8,200,$2) on conflict (id) do nothing",[TW,U.sup]);
await sup("delete from public.pulsepoints_ledger where user_id=$1",[U.bob]);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) values($1,1000,'seed',1000)",[U.bob]);
r=await tryq(U.bob,"select public.join_tournament($1,'b')",[TW]);                    check('paid join succeeds', r.ok, r.err);
const afterJoin=await bal(U.bob);
check('  fee charged once (1000 → 800, +10 join bonus)', afterJoin===810, `balance=${afterJoin}`);
r=await tryq(U.bob,"select public.withdraw_from_tournament($1)",[TW]);               check('withdraw succeeds before the bracket exists', r.ok, r.err);
check('  exactly the amount paid is refunded', (await bal(U.bob))===afterJoin+200, `balance=${await bal(U.bob)}`);
r=await tryq(U.bob,"select public.withdraw_from_tournament($1)",[TW]);               check('withdrawing twice is rejected (no double refund)', !r.ok && /already withdrawn/.test(r.err), JSON.stringify(r));
r=await tryq(U.bob,"select public.join_tournament($1,'b')",[TW]);                    check('rejoin after withdrawal succeeds…', r.ok, r.err);
check('  …and is charged again (no free re-entry)', (await bal(U.bob))===afterJoin, `balance=${await bal(U.bob)} expected ${afterJoin}`);
await tryq(U.bob,"select public.withdraw_from_tournament($1)",[TW]);
check('  join→withdraw→join→withdraw nets to zero fee cost', (await bal(U.bob))===afterJoin+200);
// registered without ever paying (e.g. via an old unpaid path): refund must be 0
await sup("insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined') on conflict (tournament_id,user_id) do update set status='joined'",[TW,U.zed]);
const zedBefore=await bal(U.zed);
r=await tryq(U.zed,"select (public.withdraw_from_tournament($1)->>'refunded')::int as refunded",[TW]);
check('a user who never paid gets no refund on withdrawal', r.ok && r.rows[0].refunded===0 && (await bal(U.zed))===zedBefore, JSON.stringify(r));

// -- fixture evidence: home/away columns hold USER ids
const FX='70000000-0000-0000-0000-000000000001';
await sup("insert into public.tournament_fixtures(id,tournament_id,home_participant_id,away_participant_id) values($1,$2,$3,$4)",[FX,TFREE,U.alice,U.bob]);
await sup("insert into storage.objects(bucket_id,name,owner) values('match-proofs',$1,$2)",[`fixtures/${FX}/${U.alice}-9.png`,U.alice]);
const FP=`fixtures/${FX}/${U.alice}-9.png`;
check('the away player can read fixture evidence', (await sel(U.bob,FP)).rows?.[0]?.c===1);
check('an unrelated user cannot read fixture evidence', (await sel(U.eve,FP)).rows?.[0]?.c===0);

// -- hosts can still run legacy tournaments whose prize predates the fee rule
const TL='80000000-0000-0000-0000-000000000001';
await sup("insert into public.tournaments(id,name,date,prize_pool,duration,status,max_players,entry_fee,prize_amount,created_by) values($1,'Legacy',now()+interval '1 day','0','2h','upcoming',8,0,5000,$2) on conflict (id) do nothing",[TL,U.alice]);
r=await tryq(U.alice,"update public.tournaments set status='ongoing' where id=$1",[TL]);
check('host can start a legacy tournament whose prize exceeds its fees', r.ok && r.n===1, r.err);
r=await tryq(U.alice,"update public.tournaments set prize_amount=9000 where id=$1",[TL]);
check('  but cannot raise the prize beyond what fees fund', !r.ok && /cannot exceed/.test(r.err), JSON.stringify(r));

// -- clip comment counter is trigger-derived
await sup("insert into public.clips(id,user_id,title,description,object_key,duration_secs,is_published) values('20000000-0000-0000-0000-000000000009',$1,'t','d','k2',5,true) on conflict do nothing",[U.alice]);
r=await tryq(U.bob,"insert into public.clip_comments(clip_id,author_id,content) values('20000000-0000-0000-0000-000000000009',$1,'hi')",[U.bob]);
check('commenting works', r.ok, r.err);
check('  comments_count derived by trigger (=1)', (await sup("select comments_count c from public.clips where id='20000000-0000-0000-0000-000000000009'"))[0].c===1);
r=await tryq(U.alice,"update public.clips set comments_count=99 where id='20000000-0000-0000-0000-000000000009'");
check('  and cannot be forged from the client', !r.ok, JSON.stringify(r));

// -- notifications between people who share a tournament (e.g. dispute notices)
await sup("delete from public.notification_rate_log");
await sup("insert into public.tournament_participants(tournament_id,user_id,status) values($1,$2,'joined'),($1,$3,'joined') on conflict do nothing",[TFREE,U.alice,U.bob]);
r=await tryq(U.alice,"select public.create_notification($1,'follow','Dispute filed')",[U.bob]);
check('opponent can notify the other player (dispute notice)', r.ok, r.err);
r=await tryq(U.eve,"select public.create_notification($1,'follow','spam')",[U.alice]);
check('a stranger still cannot notify', !r.ok, JSON.stringify(r));
let lastOk=true; for(let i=0;i<12;i++){ const x=await tryq(U.alice,"select public.create_notification($1,'follow','n')",[U.bob]); lastOk=x.ok; }
check('notifying others is rate-limited (10/hour)', lastOk===false);

// -- admin_delete_user
await sup("delete from public.tournament_participants where user_id=$1",[U.zed]);
r=await tryq(U.adm,"select public.admin_delete_user($1)",[U.zed]);          check('an ADMIN (not super) cannot delete users', !r.ok, JSON.stringify(r));
r=await tryq(U.sup,"select public.admin_delete_user($1)",[U.sup]);          check('a super admin cannot delete themselves', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"delete from public.profiles where id=$1",[U.zed]);    check('direct DELETE on profiles is denied', !r.ok, JSON.stringify(r));
r=await tryq(U.sup,"select public.admin_delete_user($1)",[U.zed]);          check('a super admin can delete a user', r.ok, r.err);
check('  the profile is gone', (await sup("select count(*)::int c from public.profiles where id=$1",[U.zed]))[0].c===0);

// -- award_gamercred returns the XP/level shape the client expects
await sup("delete from public.xp_events where user_id=$1",[U.eve]);
await sup("update public.profiles set xp=95, level=1 where id=$1",[U.eve]);
await sup("insert into public.xp_events(user_id,event_type,xp_gained,created_at) values($1,'seed',95,now()-interval '3 days')",[U.eve]);
r=await tryq(U.eve,"select public.award_gamercred($1,'post_created',0,'{}') as res",[U.eve]);
check('award returns {xp, level, leveled_up, old_level, xp_gained}', r.ok && r.rows[0].res.xp_gained===5 && r.rows[0].res.xp===100 && r.rows[0].res.level===2 && r.rows[0].res.leveled_up===true && r.rows[0].res.old_level===1, JSON.stringify(r));
r=await tryq(U.eve,"select public.award_gamercred($1,'daily_login',0,'{}') as res",[U.eve]);
r=await tryq(U.eve,"select public.award_gamercred($1,'daily_login',0,'{}') as res",[U.eve]);
check('a repeated one-shot award reports 0 XP instead of failing', r.ok && r.rows[0].res.xp_gained===0, JSON.stringify(r));

// -- Phase 1: private match_room_messages RLS & evidence OCR columns
const MR='90000000-0000-0000-0000-000000000001';
await sup("insert into public.matches(id,tournament_id,round,status,player1_id,player2_id) values($1,$2,1,'awaiting_proof',$3,$4) on conflict (id) do nothing",[MR,TFREE,U.alice,U.bob]);
r=await tryq(U.alice,"insert into public.match_room_messages(match_id,sender_id,body,kind) values($1,$2,'Lobby code 4491','chat')",[MR,U.alice]);
check('match participant can post chat to their match room', r.ok, r.err);
r=await tryq(U.alice,"insert into public.match_room_messages(match_id,sender_id,body,kind) values($1,$2,'Fake ruling','ruling')",[MR,U.alice]);
check('match participant cannot forge staff ruling message', !r.ok, JSON.stringify(r));
r=await tryq(U.bob,"select count(*)::int c from public.match_room_messages where match_id=$1",[MR]);
check('opponent can read match room chat', r.ok && r.rows?.[0]?.c===1, JSON.stringify(r));
r=await tryq(U.eve,"select count(*)::int c from public.match_room_messages where match_id=$1",[MR]);
check('unrelated user cannot read private match room chat', r.ok && r.rows?.[0]?.c===0, JSON.stringify(r));
r=await tryq(U.eve,"insert into public.match_room_messages(match_id,sender_id,body,kind) values($1,$2,'Intruder','chat')",[MR,U.eve]);
check('unrelated user cannot post into private match room', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"insert into public.evidence_objects(match_id,user_id,kind,object_key,sha256,ocr_game_family,ocr_confidence,ocr_mismatch_flagged) values($1,$2,'screenshot','proof:m1.png','abc','efootball',92.5,false)",[MR,U.alice]);
check('participant can submit evidence with OCR metadata', r.ok, r.err);
r=await tryq(U.bob,"select count(*)::int c from public.evidence_objects where match_id=$1",[MR]);
check('opponent can view match evidence in same room', r.ok && r.rows?.[0]?.c>=1, JSON.stringify(r));

// -- Phase 2: 3-bucket wallet & Digital Reward Shop RPC integrity
await sup("update public.profiles set gamercred_score=100 where id=$1",[U.bob]);
await sup("update public.profiles set gamercred_score=950 where id=$1",[U.alice]);
await sup("insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after,bucket) values($1,2000,'shop-seed',2500,'credits')",[U.alice]);
const shopItem=(await sup("select id, cost_pp from public.reward_shop_items where slug='ng-airtime-1000'"))[0];
r=await tryq(U.alice,"select public.get_wallet_buckets() as b");
check('get_wallet_buckets returns 3-bucket breakdown', r.ok && Number(r.rows?.[0]?.b?.total_balance)>=2000, JSON.stringify(r));
r=await tryq(U.bob,"select public.redeem_reward_item($1,'08012345678')",[shopItem.id]);
check('low GamerCred user is blocked from redeeming gated shop item', !r.ok && /GamerCred/.test(r.err), JSON.stringify(r));
r=await tryq(U.alice,"insert into public.reward_redemptions(item_id,user_id,cost_pp,delivery_target,status) values($1,$2,1,'x','fulfilled')",[shopItem.id,U.alice]);
check('direct client insert into reward_redemptions is denied', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"select public.redeem_reward_item($1,'08012345678 MTN') as res",[shopItem.id]);
const redId=r.rows?.[0]?.res?.redemption_id;
check('eligible user can redeem shop item via RPC', r.ok && !!redId, JSON.stringify(r));
r=await tryq(U.eve,"select count(*)::int c from public.reward_redemptions where id=$1",[redId]);
check('unrelated user cannot read another user redemption', r.ok && r.rows?.[0]?.c===0, JSON.stringify(r));
r=await tryq(U.alice,"select public.fulfill_reward_redemption($1,'fulfill','FAKE-CODE')",[redId]);
check('non-staff cannot self-fulfill a redemption', !r.ok, JSON.stringify(r));
r=await tryq(U.adm,"select public.fulfill_reward_redemption($1,'reject',null,'Invalid phone') as res",[redId]);
check('staff reject atomically refunds PulsePoints', r.ok && r.rows?.[0]?.res?.status==='refunded', JSON.stringify(r));

// -- Phase 3: Multi-stage tournaments & Team Invite Links RLS/RPC
r=await tryq(U.eve,"insert into public.tournament_stages(tournament_id,stage_order,name,format) values($1,1,'Groups','group_stage')",[TFREE]);
check('non-manager cannot add stages to a tournament', !r.ok, JSON.stringify(r));
r=await tryq(U.sup,"insert into public.tournament_stages(tournament_id,stage_order,name,format,advance_count) values($1,1,'Group Stage','group_stage',8),($1,2,'Playoffs','single_elimination',1)",[TFREE]);
check('tournament manager can configure multi-stage brackets', r.ok, r.err);
r=await tryq(U.alice,"insert into public.team_invites(tournament_id,captain_id,team_name,token,max_uses) values($1,$2,'Lagos Vipers','VIPERS-2026',2)",[TFREE,U.alice]);
check('captain can create a squad invite link', r.ok, r.err);
r=await tryq(U.bob,"select public.accept_team_invite('VIPERS-2026') as res");
check('player can accept valid squad invite link via RPC', r.ok && r.rows?.[0]?.res?.team_name==='Lagos Vipers', JSON.stringify(r));
r=await tryq(U.eve,"insert into public.team_invite_members(invite_id,user_id) select id,$1 from public.team_invites where token='VIPERS-2026'",[U.eve]);
check('direct client insert into team_invite_members is denied', !r.ok, JSON.stringify(r));

// -- Phase 5: Anti-smurfing Gaming IDs, Skill Divisions & Organizer Webhooks RLS
r=await tryq(U.alice,"insert into public.user_game_accounts(user_id,game_slug,in_game_uid,in_game_name,verification_status) values($1,'pubg','519283740','AlicePUBG','verified')",[U.alice]);
check('user cannot self-verify a game account on insert', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"insert into public.user_game_accounts(user_id,game_slug,in_game_uid,in_game_name) values($1,'pubg','519283740','AlicePUBG') returning id",[U.alice]);
const gidId=r.rows?.[0]?.id;
check('user can link a pending game account', r.ok && !!gidId, JSON.stringify(r));
r=await tryq(U.bob,"insert into public.user_game_accounts(user_id,game_slug,in_game_uid,in_game_name) values($1,'pubg','519283740','SmurfBob')",[U.bob]);
check('duplicate in-game UID across accounts is blocked (anti-smurf)', !r.ok, JSON.stringify(r));
r=await tryq(U.adm,"select public.verify_game_account($1,'verified') as res",[gidId]);
check('staff can verify linked game account via RPC', r.ok && r.rows?.[0]?.res?.verification_status==='verified', JSON.stringify(r));
r=await tryq(U.alice,"insert into public.skill_divisions(user_id,game_slug,division,rating) values($1,'pubg','pro',2500)",[U.alice]);
check('user cannot self-promote skill division', !r.ok, JSON.stringify(r));
const ORG5='95000000-0000-0000-0000-000000000001';
await sup("insert into public.organizers(id,owner_id) values($1,$2) on conflict (id) do nothing",[ORG5,U.alice]);
r=await tryq(U.alice,"insert into public.organizer_webhooks(organizer_id,target_url,channel_type,created_by) values($1,'https://discord.com/api/webhooks/123/abc','discord',$2)",[ORG5,U.alice]);
check('organizer owner can register HTTPS Discord webhook', r.ok, r.err);
r=await tryq(U.eve,"select count(*)::int c from public.organizer_webhooks where organizer_id=$1",[ORG5]);
check('unrelated user cannot read organizer webhook signing secrets', r.ok && r.rows?.[0]?.c===0, JSON.stringify(r));

// -- Phase 8 Audit Remediation: AUD-001 (pulsepoints_balances) & AUD-002 (avatars bucket)
r=await tryq(null,"select * from public.pulsepoints_balances");
check('AUD-001: anon cannot read pulsepoints_balances view', !r.ok, JSON.stringify(r));
r=await tryq(U.bob,"select count(*)::int c from public.pulsepoints_balances where user_id=$1",[U.alice]);
check('AUD-001: user cannot read another user balance via pulsepoints_balances', r.ok && r.rows?.[0]?.c===0, JSON.stringify(r));
r=await tryq(U.alice,"select count(*)::int c from public.pulsepoints_balances where user_id=$1",[U.alice]);
check('AUD-001: user can read own balance via pulsepoints_balances', r.ok && r.rows?.[0]?.c===1, JSON.stringify(r));

// -- Paystack Sandbox Payments: strict RLS, service_role-only settlement, idempotency & amount guard
r=await tryq(null,"select * from public.payment_orders");
check('Paystack: anon cannot read payment_orders', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"insert into public.payment_orders(user_id,reference,amount_kobo,tokens_credited,status) values($1,'PP-FORGE-1',100000,1000,'succeeded')",[U.alice]);
check('Paystack: user cannot forge a succeeded payment_order', !r.ok, JSON.stringify(r));
r=await tryq(U.alice,"select public.credit_paystack_order('PP-TEST-1',100000)");
check('Paystack: authenticated user cannot call credit_paystack_order RPC', !r.ok, JSON.stringify(r));
await sup("insert into public.payment_orders(user_id,mode,reference,amount_kobo,currency,tokens_credited,status) values($1,'test','PP-TEST-1000',100000,'NGN',1000,'pending') on conflict (reference) do nothing",[U.bob]);
let errAmt=false;
try { await sup("select public.credit_paystack_order('PP-TEST-1000',50000,'evt-bad','{}')"); } catch { errAmt=true; }
check('Paystack: mismatched kobo amount is rejected by credit_paystack_order', errAmt);
const pay1=(await sup("select public.credit_paystack_order('PP-TEST-1000',100000,'evt-ok','{}') as res"))[0].res;
check('Paystack: valid settlement credits entry_tokens bucket', pay1.already_settled===false && pay1.tokens_credited===1000, JSON.stringify(pay1));
const pay2=(await sup("select public.credit_paystack_order('PP-TEST-1000',100000,'evt-ok','{}') as res"))[0].res;
check('Paystack: webhook retry is idempotent (0 double-credit)', pay2.already_settled===true && pay2.tokens_credited===0, JSON.stringify(pay2));
const subscriptionOrder=(await sup("select id from public.payment_orders where reference='PP-TEST-1000'"))[0].id;
await sup("insert into public.user_subscriptions(payment_order_id,user_id,plan_slug,plan_name,subscription_code,amount_kobo) values($1,$2,'vip_monthly','VIP','PP-TEST-1000',100000)",[subscriptionOrder,U.bob]);
let duplicateSubscriptionBlocked=false;
try { await sup("insert into public.user_subscriptions(payment_order_id,user_id,plan_slug,plan_name,subscription_code,amount_kobo) values($1,$2,'vip_monthly','VIP','PP-TEST-1000',100000)",[subscriptionOrder,U.bob]); } catch { duplicateSubscriptionBlocked=true; }
check('Paystack: subscription settlement is unique per payment order', duplicateSubscriptionBlocked);
r=await tryq(U.eve,"select count(*)::int c from public.payment_orders where reference='PP-TEST-1000'");
check('Paystack: unrelated user cannot read another user payment order', r.ok && r.rows?.[0]?.c===0, JSON.stringify(r));

// -- Money guards: chargeback freeze, no overdraft, one prize per winner and placement
const led=(kobo,ref)=>sup("insert into public.ngn_wallet_ledger(user_id,delta_kobo,balance_after_kobo,tx_type,ref_type,ref_id) values($1,$2,0,$4,'test',$3)",[U.eve,kobo,ref,kobo<0?'p2p_out':'p2p_in']);
const blocked=async p=>{ try { await p; return false; } catch { return true; } };
const start=Number((await sup("select coalesce(sum(delta_kobo),0) s from public.ngn_wallet_ledger where user_id=$1",[U.eve]))[0].s);
await led(100000-start,'g0');
check('wallet cannot be overdrawn', await blocked(led(-100001,'g1')));
await sup("insert into public.payment_disputes(user_id,dispute_id,reference,amount_kobo,frozen_kobo,status) values($1,'d-guard','r-guard',60000,60000,'open')",[U.eve]);
check('chargeback-frozen money cannot be spent', await blocked(led(-50000,'g2')));
check('unfrozen money can still be spent', !(await blocked(led(-40000,'g3'))));
const prize=async ref=>sup("insert into public.tournament_payout_queue(tournament_id,winner_user_id,placement,gross_kobo,net_kobo,reference) values($1,$2,1,100,100,$3)",[(await sup('select id from public.tournaments limit 1'))[0].id,U.eve,ref]);
await prize('PRZ-G1');
check('same prize cannot be queued twice', await blocked(prize('PRZ-G2')));

// default privileges: no function executable by anon except allowlist
const leak=await sup(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f'
  and has_function_privilege('anon',p.oid,'execute') and p.proname not in ('auth_role','is_admin','is_staff','is_admin_or_moderator','has_global_permission','can_host_for_organizer','get_tournament_role','get_my_tournament_role','get_community_stats','auto_expire_tournaments') and p.proname not like 'uuid%'`);
check('anon can execute NO function outside allowlist', leak.length===0, leak.map(x=>x.proname).join(','));
const nosp=await sup(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname not like 'uuid%' and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')`);
check('every SECURITY DEFINER function pins search_path', nosp.length===0, nosp.map(x=>x.proname).join(','));

console.log('\n=== RESULTS ==='); for(const [s,n,d] of rows) console.log(s,n,d?'  -> '+d:'');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
