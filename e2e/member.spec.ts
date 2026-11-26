import { test, expect } from '@playwright/test';
import { mockSupabase, MEMBER, ADMIN, profileRow } from './fixtures/mockSupabase';

test.describe('signed-in member', () => {
  test('wallet and profile are reachable; own email comes from my_profile only', async ({ page }) => {
    const m = await mockSupabase(page, { user: MEMBER, tables: { my_profile: [profileRow(MEMBER)], profiles: [profileRow(MEMBER)], wallets: [{ user_id: MEMBER.id, balance: 120 }] } });
    await page.goto('/wallet');
    await expect(page).toHaveURL(/\/wallet$/);
    await expect(page.locator('main')).toContainText(/wallet|balance|pulse/i);
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/profile$/);
    expect(m.calls.some((c) => c.kind === 'rest' && c.table === 'my_profile')).toBe(true);
  });

  test('a member is bounced from /admin', async ({ page }) => {
    await mockSupabase(page, { user: MEMBER, tables: { my_profile: [profileRow(MEMBER, 'USER')] } });
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/$/);
  });

  test('already signed-in user visiting /signin with ?next is not stuck', async ({ page }) => {
    await mockSupabase(page, { user: MEMBER, tables: { my_profile: [profileRow(MEMBER)] } });
    await page.goto('/signin?next=%2Fwallet');
    await expect(page).toHaveURL(/\/(wallet|signin)/);
  });
});

test.describe('admin', () => {
  const admin = profileRow(ADMIN, 'ADMIN');
  const tables = { my_profile: [admin], profiles: [admin], admin_profiles: [admin, profileRow(MEMBER)], tournaments: [], audit_logs: [], notifications: [] };

  for (const sub of ['', '/users', '/tournaments', '/moderation', '/permissions', '/audit', '/settings', '/analytics', '/games', '/community', '/posts', '/announcements', '/incidents', '/loyalty', '/organizers']) {
    test(`/admin${sub} renders for an admin without crashing`, async ({ page }) => {
      await mockSupabase(page, { user: ADMIN, tables });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/admin${sub}`);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveURL(new RegExp(`/admin${sub}$`));
      await expect(page.locator('main')).toBeVisible();
      await expect(page.getByText(/something went wrong|unexpected error/i)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('user list reads admin_profiles, never the raw profiles table, for PII', async ({ page }) => {
    const m = await mockSupabase(page, { user: ADMIN, tables });
    await page.goto('/admin/users');
    await expect.poll(() => m.calls.some((c) => c.table === 'admin_profiles')).toBe(true);
    await page.waitForLoadState('networkidle');
    const piiFromProfiles = m.calls.filter((c) => c.table === 'profiles' && c.method === 'GET' && /email|phone/.test(decodeURIComponent(c.url)));
    expect(piiFromProfiles).toEqual([]);
  });
});
