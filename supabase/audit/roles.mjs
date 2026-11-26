import { chromium } from '@playwright/test';
import fs from 'node:fs';
const BASE = process.env.APP || 'http://localhost:4174';
const TAG = process.env.TAG || 'baseline';
const T = 'bbbbbbbb-0000-4000-8000-000000000001';
const ROLES = [['SAM(SUPER_ADMIN)', 'sam'], ['AM(ADMIN)', 'am'], ['MD(MODERATOR)', 'md'], ['URS(USER)', 'urs-victim']];
const ROUTES = ['/', '/games', '/tournaments', `/tournaments/${T}`, '/community', '/clips', '/wallet', '/profile', '/admin', '/admin/users', '/admin/audit', '/admin/permissions', '/admin/settings', '/admin/tournaments', '/admin/moderation','/admin/incidents','/admin/announcements','/admin/posts','/admin/community','/admin/loyalty','/admin/organizers','/admin/games','/admin/analytics'];
const out = [];
const browser = await chromium.launch();
for (const [label, who] of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  let errs = [], bad = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon|_vercel|fonts|WebSocket/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
  page.on('response', (r) => { const u = r.url(); if (u.includes('localhost:54321') && r.status() >= 400) bad.push(`${r.status()} ${r.request().method()} ${u.replace('http://localhost:54321', '').slice(0, 110)}`); });
  const rec = { role: label, login: null, routes: [] };
  await page.goto(BASE + '/signin');
  await page.getByPlaceholder('you@example.com').fill(`${who}@test.local`);
  await page.locator('input[type="password"]').fill('Test-pass-12345');
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForTimeout(2500);
  rec.login = { url: page.url().replace(BASE, ''), errors: [...errs], bad: [...bad] };
  rec.nav = await page.locator('header a, nav a').allInnerTexts().then((a) => [...new Set(a.map((x) => x.trim()).filter(Boolean))]).catch(() => []);
  for (const r of ROUTES) {
    errs = []; bad = [];
    await page.goto(BASE + r); await page.waitForTimeout(1800);
    const text = (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 140);
    const file = `supabase/audit/.work/shots/${TAG}-${who}-${r.replace(/[^a-z0-9]+/gi, '_')}.png`;
    await page.screenshot({ path: file }).catch(() => {});
    rec.routes.push({ route: r.replace(T, '<id>'), landed: page.url().replace(BASE, '').replace(T, '<id>'), text, errors: [...new Set(errs)], failed: [...new Set(bad)] });
  }
  // sign out then back-button
  await page.goto(BASE + '/'); await page.waitForTimeout(800);
  await page.getByRole('button', { name: /account menu/i }).click().catch(() => {});
  const so = page.getByRole('menuitem', { name: /sign out/i });
  if (await so.count()) { await so.click(); await page.waitForTimeout(1200); await page.goto(BASE + '/wallet'); await page.waitForTimeout(1200); await page.goBack(); await page.waitForTimeout(800); rec.afterLogout = { wallet: new URL(page.url()).pathname, hasSession: await page.evaluate(() => !!localStorage.getItem('pulseplay-auth')) }; }
  else rec.afterLogout = 'no account menu found (signed in state not reached?)';
  out.push(rec); await ctx.close();
}
await browser.close();
fs.writeFileSync(`supabase/audit/.work/roles_${TAG}.json`, JSON.stringify(out, null, 1));
for (const r of out) {
  console.log(`\n=== ${r.role} login→${r.login.url} | login errs: ${r.login.errors.length} bad: ${r.login.bad.length} | nav: ${r.nav.slice(0, 8).join(', ')}`);
  for (const x of r.routes) console.log(`  ${x.route.padEnd(24)} → ${x.landed.padEnd(22)} err:${x.errors.length} http:${x.failed.length}  ${x.text.slice(0, 60)}`);
  console.log('  after logout:', JSON.stringify(r.afterLogout));
}
