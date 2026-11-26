import { chromium } from '@playwright/test';
const [,, who, route] = process.argv; const BASE='http://localhost:4175';
const b=await chromium.launch(); const p=await (await b.newContext()).newPage();
p.on('console',m=>{if(m.type()==='error'&&!/WebSocket|favicon|fonts/.test(m.text()))console.log('CONSOLE',m.text().slice(0,300))});
p.on('pageerror',e=>console.log('PAGEERROR',e.message.slice(0,200)));
p.on('response',r=>{if(r.url().includes(':54321')&&r.status()>=400)console.log('HTTP',r.status(),r.request().method(),decodeURIComponent(r.url().replace('http://localhost:54321','')).slice(0,170))});
await p.goto(BASE+'/signin'); await p.getByLabel('Email').fill(`${who}@test.local`); await p.getByLabel('Password',{exact:true}).fill('Test-pass-12345'); await p.getByRole('button',{name:/^sign in$/i}).click(); await p.waitForURL(u=>!u.pathname.startsWith('/signin'),{timeout:10000}).catch(()=>{});
await p.goto(BASE+route); await p.waitForTimeout(2500); await b.close();
