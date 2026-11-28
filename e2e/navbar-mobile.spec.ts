import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/mockSupabase';

test.use({ viewport: { width: 375, height: 700 } });

test('mobile menu opens, closes on navigation, and toggles again', async ({ page }) => {
  await mockSupabase(page, { user: null });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Toggle menu' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('link', { name: /^games$/i }).first().click();
  await expect(page).toHaveURL(/\/games$/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false'); // closed by navigating, no effect involved
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});
