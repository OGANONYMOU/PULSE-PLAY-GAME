import { test } from '@playwright/test';
import fs from 'node:fs';
import { login, watch } from './helpers';

const ID = '30000000-0000-4000-8000-000000000001', GAME = '20000000-0000-4000-8000-000000000001';
const PUBLIC = ['/', '/games', `/games/${GAME}`, '/community', '/clips', '/tournaments', `/tournaments/${ID}`, '/leaderboards', '/about', '/terms', '/privacy', '/organizers', '/clubs', '/profile/player1', '/rivalry/player1/player2', '/signin', '/register', '/forgot-password', '/no-such-page'];
const PRIVATE = ['/profile', '/wallet', '/shop', '/clips/upload', '/tournaments/create'];
const STAFF = ['/admin', '/admin/users', '/admin/tournaments', '/admin/games', '/admin/moderation', '/admin/analytics', '/admin/settings', '/admin/finance', '/admin/organizers', '/admin/announcements', '/admin/permissions', '/admin/community', '/admin/posts', '/admin/incidents', '/admin/audit', '/admin/loyalty', '/admin/shop', '/admin/webhooks'];
const ROLES = [['guest', PUBLIC], ['player3', [...PUBLIC, ...PRIVATE]], ['moderator', [...PRIVATE, ...STAFF]], ['admin', [...PRIVATE, ...STAFF]], ['superadmin', [...PRIVATE, ...STAFF]]] as const;

for (const [who, routes] of ROLES) {
  test(`${who}: every page and button`, async ({ page }) => {
    const problems = new Set<string>();
    let where = who;
    watch(page, problems, () => where);
    page.on('dialog', (d) => d.dismiss());
    if (who !== 'guest') await login(page, who);
    let clicks = 0;
    const open = async (route: string) => { await page.goto(route); await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); };
    for (const route of routes) {
      where = `${who} ${route}`;
      await open(route);
      const landed = new URL(page.url()).pathname;
      const selector = 'main button:visible, main [role="tab"]:visible';
      const labels: string[] = await page.locator(selector).evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)));
      for (let i = 0; i < Math.min(labels.length, 25); i++) {
        if (/sign ?out|log ?out|google/i.test(labels[i])) continue;
        where = `${who} ${route} [${labels[i] || 'icon ' + i}]`;
        if (new URL(page.url()).pathname !== landed) await open(route);
        const button = page.locator(selector).nth(i);
        if (!(await button.isVisible().catch(() => false)) || !(await button.isEnabled().catch(() => false))) continue;
        await button.click({ timeout: 2000 }).then(() => clicks++).catch(() => {});
        await page.waitForTimeout(250);
        if (await page.getByRole('heading', { name: 'Something went wrong' }).first().isVisible().catch(() => false)) { problems.add(`${where} | crash screen`); await open(route); }
        if (await page.getByRole('dialog').first().isVisible().catch(() => false)) await page.keyboard.press('Escape');
      }
    }
    fs.mkdirSync('test-results-local', { recursive: true });
    fs.writeFileSync(`test-results-local/${who}.txt`, `clicks=${clicks} pages=${routes.length}\n` + [...problems].join('\n'));
  });
}
