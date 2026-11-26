import { chromium } from '@playwright/test';
const BASE='http://localhost:4175', MAIL='http://localhost:8025/api/v1';
const res=[]; const ok=(n,c,d='')=>{res.push([n,c,d]);console.log(c?'PASS':'FAIL',n,d)};
const email=`new-${Date.now()}@test.local`, pw1='First-pass-12345', pw2='Second-pass-67890';
async function mailTo(addr,subjectRe,tries=20){ for(let i=0;i<tries;i++){ const m=await (await fetch(`${MAIL}/messages`)).json(); const hit=(m.messages||[]).find(x=>x.To.some(t=>t.Address===addr)&&subjectRe.test(x.Subject)); if(hit){ const full=await (await fetch(`${MAIL}/message/${hit.ID}`)).json(); return full; } await new Promise(r=>setTimeout(r,700)); } return null; }
const link=(msg)=>{ const m=(msg.HTML||msg.Text).match(/href="([^"]*token_hash[^"]*)"/)||(msg.Text||'').match(/(http[^\s]*\/verify\?[^\s]*)/); return m&&m[1].replace(/&amp;/g,'&'); };
const b=await chromium.launch(); const ctx=await b.newContext(); const p=await ctx.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(e.message));
// 1. register
await p.goto(BASE+'/register');
await p.getByLabel(/first name/i).fill('Nia'); await p.getByLabel(/gaming username/i).fill('nia_'+Date.now().toString().slice(-6));
await p.getByLabel(/^email/i).fill(email); await p.getByLabel(/^password/i).first().fill(pw1); await p.getByLabel(/confirm password/i).fill(pw1);
await p.getByRole('checkbox').check(); await p.getByRole('button',{name:/create account|sign up|register/i}).first().click(); await p.getByText(/sent a confirmation link/i).waitFor({timeout:12000}).catch(()=>{});
const body=await p.locator('body').innerText();
ok('register: UI tells the user to check their email', /sent a confirmation link/i.test(body), body.replace(/\s+/g,' ').slice(0,90));
// 2. unconfirmed sign in refused
const c2=await b.newContext(); const q=await c2.newPage(); await q.goto(BASE+'/signin'); await q.getByLabel('Email').fill(email); await q.getByLabel('Password',{exact:true}).fill(pw1); await q.getByRole('button',{name:/^sign in$/i}).click(); await q.getByText(/confirm your email/i).waitFor({timeout:12000}).catch(()=>{});
ok('sign-in before confirming is refused with a clear message', /confirm|verif/i.test(await q.locator('body').innerText()) && q.url().includes('/signin'), (await q.locator('[role=alert],.text-red-400').first().innerText().catch(()=>'')).slice(0,80));
// 3. confirmation email
const m1=await mailTo(email,/confirm/i); ok('confirmation email delivered', !!m1, m1?`subject "${m1.Subject}"`:'none');
if(m1){ const l=link(m1); const c3=await b.newContext(); const r=await c3.newPage(); await r.goto(l); await r.waitForFunction(()=>!!localStorage.getItem('pulseplay-auth'),null,{timeout:12000}).catch(()=>{});
  ok('confirmation link signs the user in and lands inside the app', !r.url().includes('/signin') && !/error/i.test(r.url()), r.url().replace(BASE,'')); 
  const sess=await r.evaluate(()=>!!localStorage.getItem('pulseplay-auth')); ok('session stored after confirming', sess);
  await c3.close(); }
// 4. forgot password
const c4=await b.newContext(); const f=await c4.newPage(); await f.goto(BASE+'/forgot-password'); await f.getByLabel(/email/i).fill(email); await f.getByRole('button',{name:/send|reset/i}).click(); await f.getByText(/on its way/i).waitFor({timeout:12000}).catch(()=>{});
ok('forgot-password shows the neutral confirmation', /on its way/i.test(await f.locator('body').innerText()));
const m2=await mailTo(email,/reset|recover|password/i); ok('reset email delivered', !!m2, m2?`subject "${m2.Subject}"`:'none');
if(m2){ const c5=await b.newContext(); const r=await c5.newPage(); await r.goto(link(m2)); await r.waitForURL(/reset-password/,{timeout:12000}).catch(()=>{}); await r.locator('input[type="password"]').first().waitFor({timeout:12000}).catch(()=>{});
  ok('reset link opens the reset-password page with a recovery session', r.url().includes('/reset-password'), r.url().replace(BASE,'').slice(0,60));
  const inputs=r.locator('input[type="password"]'); if(await inputs.count()>=2){ await inputs.nth(0).fill(pw2); await inputs.nth(1).fill(pw2); await r.getByRole('button',{name:/update password/i}).click(); await r.waitForURL(u=>!u.pathname.startsWith('/reset-password'),{timeout:12000}).catch(()=>{}); console.log('  dbg alerts:',await r.locator('[role=alert]').allInnerTexts(),'url',r.url().replace(BASE,'')); }
  ok('password change accepted (app shows "Password updated")', (await r.getByText(/password updated/i).count())>0 || r.url().includes('/signin') || r.url().endsWith('/'), r.url().replace(BASE,'').slice(0,40));
  await c5.close(); }
// 5. old pw fails, new pw works
async function tryLogin(pw){ const c=await b.newContext(); const x=await c.newPage(); await x.goto(BASE+'/signin'); await x.getByLabel('Email').fill(email); await x.getByLabel('Password',{exact:true}).fill(pw); await x.getByRole('button',{name:/^sign in$/i}).click(); await Promise.race([x.waitForURL(u=>!u.pathname.startsWith('/signin'),{timeout:9000}).catch(()=>{}), x.getByText(/invalid|incorrect|credentials/i).first().waitFor({timeout:9000}).catch(()=>{})]); const inApp=!x.url().includes('/signin'); await c.close(); return inApp; }
ok('old password no longer works', !(await tryLogin(pw1)));
ok('new password signs in', await tryLogin(pw2));
console.log('pageerrors:',errs.length?errs:'none');
await b.close(); console.log(`\n${res.filter(r=>r[1]).length}/${res.length} pass`);
