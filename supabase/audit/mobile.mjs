import { chromium } from '@playwright/test';
const BASE='http://localhost:4175', T='bbbbbbbb-0000-4000-8000-000000000001';
const ROLES=[['SUPER_ADMIN','sam'],['ADMIN','am'],['MODERATOR','md'],['USER','urs-victim']];
const ROUTES=['/','/games','/tournaments',`/tournaments/${T}`,'/community','/clips','/wallet','/profile','/admin','/admin/users','/admin/audit','/admin/permissions','/admin/settings','/admin/tournaments','/admin/moderation','/admin/incidents'];
const b=await chromium.launch(); const bad=[]; let n=0;
for (const [label,who] of ROLES) {
  const ctx=await b.newContext({viewport:{width:375,height:740},isMobile:true,hasTouch:true,deviceScaleFactor:2}); const p=await ctx.newPage();
  let errs=[]; p.on('pageerror',e=>errs.push(e.message.slice(0,100))); p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon|_vercel|fonts|WebSocket/.test(m.text()))errs.push(m.text().slice(0,100))});
  await p.goto(BASE+'/signin'); await p.getByLabel('Email').fill(`${who}@test.local`); await p.getByLabel('Password',{exact:true}).fill('Test-pass-12345'); await p.getByRole('button',{name:/^sign in$/i}).click(); await p.waitForURL(u=>!u.pathname.startsWith('/signin'),{timeout:10000}).catch(()=>{});
  for (const r of ROUTES) {
    errs=[]; await p.goto(BASE+r); await p.waitForTimeout(1600); n++;
    const m=await p.evaluate(()=>{const d=document.documentElement; const wide=[...document.querySelectorAll('body *')].filter(e=>{const b=e.getBoundingClientRect();return b.right>d.clientWidth+2&&b.width>0&&getComputedStyle(e).position!=='fixed'&&!e.closest('[class*=overflow-x]')}).slice(0,3).map(e=>(e.tagName+'.'+(e.className?.toString().split(' ').slice(0,2).join('.')||'')).slice(0,60)); return {over:d.scrollWidth-d.clientWidth,wide,text:(document.querySelector('main')?.innerText||'').length}});
    const landed=new URL(p.url()).pathname;
    const expectBounce=label==='USER'&&r.startsWith('/admin');
    if (m.over>1 || errs.length || (m.text<20 && !expectBounce)) bad.push(`${label} ${r.replace(T,'<id>')} -> ${landed}: overflow ${m.over}px ${m.wide.join(' | ')} errs ${errs.length} text ${m.text}`);
  }
  // mobile menu reachability
  await p.goto(BASE+'/'); await p.waitForTimeout(800);
  const tg=p.getByRole('button',{name:/toggle menu/i}); await tg.click(); await p.waitForTimeout(500);
  const links=await p.locator('a:visible').allInnerTexts(); const hasAdmin=links.some(t=>/admin/i.test(t));
  console.log(`${label.padEnd(12)} menu opens, links: ${[...new Set(links.map(x=>x.trim()).filter(Boolean))].slice(0,9).join(', ')} | admin link: ${hasAdmin} (expected ${label!=='USER'})`);
  if (hasAdmin !== (label!=='USER')) bad.push(`${label}: admin link visibility wrong in mobile menu`);
  await p.screenshot({path:`supabase/audit/.work/shots/mobile-${who}-menu.png`}); await ctx.close();
}
await b.close(); console.log(`\n${n} mobile page loads, ${bad.length} issues`); bad.forEach(x=>console.log(' -',x));
