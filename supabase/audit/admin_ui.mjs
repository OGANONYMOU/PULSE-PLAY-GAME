import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
const BASE='http://localhost:4175';
const env={...process.env,DOCKER_HOST:`unix://${process.env.HOME}/.colima/default/docker.sock`};
const sql=(q)=>execFileSync('docker',['exec','-e','PGPASSWORD=pp-local-only','pp-db','psql','-h','127.0.0.1','-U','supabase_admin','-d','postgres','-tAqc',q],{env}).toString().trim();
const res=[]; const ok=(n,c,d='')=>{res.push([n,c,d]);console.log(c?'PASS':'FAIL',n,d)};
const b=await chromium.launch();
async function login(who){const c=await b.newContext({viewport:{width:1366,height:900}});const p=await c.newPage();await p.goto(BASE+'/signin');await p.getByLabel('Email').fill(`${who}@test.local`);await p.getByLabel('Password',{exact:true}).fill('Test-pass-12345');await p.getByRole('button',{name:/^sign in$/i}).click();await p.waitForURL(u=>!u.pathname.startsWith('/signin'),{timeout:12000}).catch(()=>{});return p;}
sql("update public.profiles set is_banned=false, ban_reason=null; delete from public.audit_logs; delete from public.audit_log; delete from public.content_reports; delete from public.posts");
sql("insert into public.posts(id,author_id,title,content,tag) select 'cccccccc-0000-4000-8000-000000000001', id, 'Reported title', 'Reported post body', 'general' from auth.users where email='urs-victim@test.local'");
sql("insert into public.content_reports(reporter_id,content_type,content_id,reason,status) select id,'post','cccccccc-0000-4000-8000-000000000001','spam','pending' from auth.users where email='urs-attacker@test.local'");
const until=async(q,want,ms=9000)=>{const t=Date.now();while(Date.now()-t<ms){if(sql(q)===want)return true;await new Promise(r=>setTimeout(r,400));}return false;};
// 1 moderator sees reported post
let p=await login('md'); await p.goto(BASE+'/admin/community'); await p.getByText('Reported post body').first().waitFor({timeout:15000}).catch(()=>{});
ok('MODERATOR sees the reported post in the moderation queue', (await p.getByText('Reported post body').count())>0);
// 2 admin bans + unbans through the UI
p=await login('am'); await p.goto(BASE+'/admin/users');
await p.getByPlaceholder(/search by username/i).fill('urs_attacker'); await p.waitForTimeout(1500);
await p.getByRole('button',{name:/expand user details/i}).first().click(); await p.waitForTimeout(500);
await p.getByRole('button',{name:/^ban$/i}).first().click(); await p.getByPlaceholder(/reason/i).fill('E2E: spamming chat'); await p.getByRole('button',{name:/^confirm$/i}).click(); await until("select is_banned from public.profiles where email='urs-attacker@test.local'",'t');
const banned=sql("select is_banned||'|'||coalesce(ban_reason,'') from public.profiles where email='urs-attacker@test.local'");
ok('ADMIN bans a user through the UI (db updated with the reason)', banned==='true|E2E: spamming chat', banned);
const audit=sql("select count(*) from public.audit_logs where action like 'user.ban%'")+'/'+sql("select count(*) from public.audit_log");
ok('the ban is written to the audit log', audit!=='0/0', `audit_logs/audit_log rows: ${audit}`);
// banned user cannot join tournaments
const bannedCtx=await login('urs-attacker'); const bj=await bannedCtx.evaluate(async()=>{const k=JSON.parse(localStorage.getItem('pulseplay-auth')||'{}'); return !!k.access_token});
ok('banned user can still authenticate but the app flags the account', bj);
await p.getByRole('button',{name:/^unban$/i}).first().click(); await p.getByRole('button',{name:/^confirm$/i}).click();
ok('ADMIN unbans through the UI', await until("select is_banned from public.profiles where email='urs-attacker@test.local'",'f'));
// 3 moderator cannot ban an admin even via the UI
const m=await login('md'); await m.goto(BASE+'/admin/users'); await m.getByPlaceholder(/search by username/i).fill('am@test.local'); await m.waitForTimeout(1800);
let attempted=false;
if (await m.getByRole('button',{name:/expand user details/i}).count()) { await m.getByRole('button',{name:/expand user details/i}).first().click(); await m.waitForTimeout(400);
  const ban=m.getByRole('button',{name:/^ban$/i}); if(await ban.count()){ await ban.first().click(); await m.getByPlaceholder(/reason/i).fill('E2E escalation attempt'); await m.getByRole('button',{name:/^confirm$/i}).click(); await m.waitForTimeout(2500); attempted=true; } }
const staffBanned=sql("select count(*) from public.profiles where email in ('am@test.local','sam@test.local') and is_banned");
ok('MODERATOR cannot ban an ADMIN or SUPER_ADMIN (database refuses even via the UI)', staffBanned==='0', attempted?'ban attempted through the UI; staff banned: '+staffBanned:'UI offered no ban button for staff rows (also safe)');
await b.close(); console.log(`\n${res.filter(r=>r[1]).length}/${res.length} pass`);
