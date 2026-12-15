import { test, expect } from '@playwright/test';

test('terms and privacy pages render', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('heading', { name: /terms of service/i })).toBeVisible();
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: /privacy policy/i })).toBeVisible();
});

test('unknown routes show the 404 page', async ({ page }) => {
  await page.goto('/this-route-does-not-exist');
  await expect(page.getByText(/404|not found/i).first()).toBeVisible();
});

test('wallet copy does not promise unavailable payouts', async ({ page }) => {
  // Home page must not claim Paystack payouts are live.
  await page.goto('/');
  await expect(page.getByText(/processed securely through Paystack/i)).toHaveCount(0);
});
