import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
const BASE='http://localhost:4175', T='bbbbbbbb-0000-4000-8000-000000000001';
const env={...process.env,DOCKER_HOST:`unix://${process.env.HOME}/.colima/default/docker.sock`};
const sql=(q)=>execFileSync('docker',['exec','-e','PGPASSWORD=pp-local-only','pp-db','psql','-h','127.0.0.1','-U','supabase_admin','-d','postgres','-tAqc',q],{env}).toString().trim();
const bal=(e)=>+sql(`select coalesce(sum(delta),0) from public.pulsepoints_ledger where user_id=(select id from auth.users where email='${e}')`);
const res=[]; const ok=(n,c,d='')=>{res.push([n,c,d]);console.log(c?'PASS':'FAIL',n,d)};
// fixtures
sql(`delete from public.tournament_participants; delete from public.pulsepoints_ledger; update public.tournaments set entry_fee=50,current_players=0,status='upcoming',created_by=(select id from auth.users where email='am@test.local') where id='${T}';
 insert into public.pulsepoints_ledger(user_id,delta,reason,balance_after) select id,100,'seed',100 from auth.users where email='urs-victim@test.local'`);
const b=await chromium.launch();
async function login(email){const c=await b.newContext();const p=await c.newPage();p.on('pageerror',e=>console.log('  pageerror',e.message.slice(0,100)));
  await p.goto(BASE+'/signin');await p.getByLabel('Email').fill(email);await p.getByLabel('Password',{exact:true}).fill('Test-pass-12345');await p.getByRole('button',{name:/^sign in$/i}).click();await p.waitForTimeout(2000);return p;}
let p=await login('urs-victim@test.local');
await p.goto(`${BASE}/tournaments/${T}`);await p.waitForTimeout(1500);
await p.getByRole('button',{name:/join \(50 pp\)/i}).click();
await p.getByRole('button',{name:/confirm|register|join/i}).last().click();await p.waitForTimeout(2500);
ok('UI join: fee charged once in the real ledger', bal('urs-victim@test.local')===60, `balance ${bal('urs-victim@test.local')} (100 -50 fee +10 bonus)`);
ok('UI join: participant row exists', sql(`select count(*) from public.tournament_participants where status<>'withdrawn'`)==='1');
await p.reload();await p.waitForTimeout(1500);
ok('UI shows registered state (Withdraw/Check In visible)', await p.getByRole('button',{name:/withdraw|check in/i}).count()>0);
await p.getByRole('button',{name:/^withdraw$/i}).click();await p.getByRole('button',{name:/withdraw|confirm/i}).last().click();await p.waitForTimeout(2500);
ok('UI withdraw: fee refunded', bal('urs-victim@test.local')===110, `balance ${bal('urs-victim@test.local')}`);
// double-click protection on join
await p.reload();await p.waitForTimeout(1200);
const joinBtn=p.getByRole('button',{name:/join \(50 pp\)/i}); await joinBtn.click(); const confirm=p.getByRole('button',{name:/confirm|register|join/i}).last(); await confirm.dblclick();await p.waitForTimeout(2500);
ok('rapid double-click joins once (no double charge)', bal('urs-victim@test.local')===60 && sql(`select count(*) from public.tournament_participants where status<>'withdrawn'`)==='1', `balance ${bal('urs-victim@test.local')}`);
// admin sees user list with emails; user cannot
const a=await login('am@test.local');await a.goto(BASE+'/admin/users');await a.waitForTimeout(2500);
const txt=await a.locator('main').innerText();
ok('ADMIN user list shows users incl. emails', /urs-victim@test\.local|am@test\.local/.test(txt), 'emails visible to admin via admin_profiles');
const m=await login('md@test.local');await m.goto(BASE+'/admin/users');await m.waitForTimeout(2500);
ok('MODERATOR reaches admin user list', /admin/i.test(await m.locator('body').innerText()) && m.url().includes('/admin/users'));
await b.close();
console.log(`\n${res.filter(r=>r[1]).length}/${res.length} pass`);
