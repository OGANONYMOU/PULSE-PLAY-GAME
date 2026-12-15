import { test, expect } from '@playwright/test';
import { mockSupabase, ADMIN, profileRow } from './fixtures/mockSupabase';

test('a profile response that lands after sign-out cannot keep admin access', async ({ page }) => {
  const admin = profileRow(ADMIN, 'ADMIN');
  const m = await mockSupabase(page, { user: ADMIN, tables: { my_profile: [admin], profiles: [admin], admin_profiles: [admin] } });
  let delivered = false;
  // Registered after the mock, so it wins; `fallback` hands the request on to the mock after a delay.
  await page.route(/\/rest\/v1\/my_profile/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    delivered = true;
    await route.fallback();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: /sign out|log out/i }).click();
  await expect.poll(() => m.calls.some((c) => c.kind === 'auth' && /logout/.test(c.table))).toBe(true);
  await expect.poll(() => delivered).toBe(true);
  await page.waitForTimeout(300); // let the late response run its setState

  // Client-side navigation keeps React state (a reload would hide the bug).
  await page.evaluate(() => { history.pushState({}, '', '/admin'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
});
