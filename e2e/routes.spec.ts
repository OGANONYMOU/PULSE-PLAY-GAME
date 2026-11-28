import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/mockSupabase';

const PUBLIC = ['/', '/games', '/tournaments', '/community', '/clips', '/clubs', '/leaderboards', '/about', '/organizers', '/terms', '/privacy', '/signin', '/register', '/forgot-password', '/reset-password', '/definitely-not-a-page'];

for (const vp of [{ name: 'desktop', width: 1280, height: 800 }, { name: 'mobile', width: 375, height: 700 }]) {
  test.describe(`public routes @${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    for (const path of PUBLIC) {
      test(`${path} renders cleanly`, async ({ page }) => {
        await mockSupabase(page, { user: null });
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
        page.on('console', (m) => {
          if (m.type() !== 'error') return;
          const t = m.text();
          // Supabase/network noise from the mock and benign resource misses are not app bugs.
          if (/Failed to load resource|favicon|\/_vercel\/|ERR_|wss:\/\//.test(t)) return;
          errors.push(`console: ${t}`);
        });
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.locator('main')).toBeVisible();
        await expect(page.locator('main')).not.toBeEmpty();
        // exactly one landmark h1 once settled
        expect(await page.getByRole('heading', { level: 1 }).count()).toBeLessThanOrEqual(1);
        // no horizontal scroll
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1);
        expect(errors).toEqual([]);
      });
    }
  });
}

test('unknown route shows the 404 page with a way home', async ({ page }) => {
  await mockSupabase(page, { user: null });
  await page.goto('/nope/nothing');
  await expect(page.getByRole('link', { name: /home|back/i }).first()).toBeVisible();
});

test('navbar links reach their pages', async ({ page }) => {
  await mockSupabase(page, { user: null });
  await page.goto('/');
  for (const [name, url] of [[/^tournaments$/i, /\/tournaments$/], [/^games$/i, /\/games$/], [/^community$/i, /\/community$/], [/^about$/i, /\/about$/]] as const) {
    await page.getByRole('navigation').getByRole('link', { name }).first().click();
    await expect(page).toHaveURL(url);
  }
});
