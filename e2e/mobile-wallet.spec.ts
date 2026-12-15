import { test, expect } from '@playwright/test';
import { mockSupabase, profileRow } from './fixtures/mockSupabase';

test('the wallet button is visible on a narrow phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'm@example.test' };
  await mockSupabase(page, { user, tables: { my_profile: [profileRow(user)] } });
  await page.goto('/games');
  const wallet = page.getByRole('link', { name: /^Wallet:/ });
  await expect(wallet).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/mobile-wallet.png', clip: { x: 0, y: 0, width: 320, height: 120 } });
});
