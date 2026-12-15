import { test, expect } from '@playwright/test';
import { mockSupabase, profileRow } from './fixtures/mockSupabase';

// Every route as every role: no crash, no uncaught error, guards redirect where they should.
const ID = '33333333-3333-4333-8333-333333333333';
const ROLES = ['GUEST', 'USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'] as const;
const PUBLIC = ['/', '/games', `/games/${ID}`, '/tournaments', `/tournaments/${ID}`, '/community', '/clips', '/clubs', '/leaderboards', '/about',
  '/signin', '/register', '/auth/callback', '/forgot-password', '/reset-password', '/profile/member', '/shop', `/match/${ID}`, `/cast/match/${ID}`,
  '/team-invite/abc', '/space/abc', `/rivalry/${ID}/${ID}`, '/terms', '/privacy', '/nope'];
const PRIVATE = ['/tournaments/create', '/clips/upload', '/profile', '/wallet', `/match-room/${ID}`];
const STAFF = ['', '/analytics', '/games', '/tournaments', '/moderation', '/community', '/posts', '/announcements', '/incidents'].map((p) => `/admin${p}`);
const FULL = ['/users', '/organizers', '/permissions', '/settings', '/audit', '/loyalty', '/shop', '/finance', '/webhooks'].map((p) => `/admin${p}`);

for (const role of ROLES) {
  test(`${role}: every route renders and guards hold`, async ({ page }) => {
    test.setTimeout(240_000);
    const user = role === 'GUEST' ? null : { id: '44444444-4444-4444-8444-444444444444', email: `${role.toLowerCase()}@example.com` };
    const me = user ? profileRow(user, role, { username: 'member' }) : null;
    const when = '2026-12-01T00:00:00Z';
    await mockSupabase(page, {
      user,
      tables: {
        my_profile: me ? [me] : [], profiles: me ? [me] : [], admin_profiles: me ? [me] : [],
        games: [{ id: ID, name: 'Game', category: 'fps', created_at: when }],
        tournaments: [{ id: ID, name: 'Cup', game_id: ID, status: 'upcoming', date: when, prize_pool: '0', max_players: 8, current_players: 0, entry_fee: 0, format: 'best_of_1', bracket_type: 'single_elimination', created_at: when }],
      },
    });

    const problems: string[] = [];
    let at = '';
    page.on('pageerror', (e) => problems.push(`${at} pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`${at} console: ${m.text().slice(0, 200)}`); });

    for (const path of [...PUBLIC, ...PRIVATE, ...STAFF, ...FULL]) {
      at = path;
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const landed = new URL(page.url()).pathname;
      const body = await page.locator('body').innerText();
      if (/something went wrong/i.test(body)) problems.push(`${path} shows the crash screen`);
      if (body.trim().length < 20) problems.push(`${path} is blank`);
      if (role === 'GUEST' && PRIVATE.includes(path) && landed !== '/signin') problems.push(`${path} open to guests (${landed})`);
      const staff = role === 'MODERATOR' || role === 'ADMIN' || role === 'SUPER_ADMIN';
      if ([...STAFF, ...FULL].includes(path) && !staff && landed.startsWith('/admin')) problems.push(`${path} open to ${role}`);
      if (FULL.includes(path) && role === 'MODERATOR' && landed === path) problems.push(`${path} open to MODERATOR`);
      if (FULL.includes(path) && (role === 'ADMIN' || role === 'SUPER_ADMIN') && landed !== path) problems.push(`${path} blocked for ${role} (${landed})`);
    }
    expect(problems).toEqual([]);
  });
}
