import { test, expect } from '@playwright/test';

test.describe('route guards (signed out)', () => {
  for (const path of ['/wallet', '/profile', '/clips/upload', '/tournaments/create']) {
    test(`${path} sends visitors to sign-in and remembers where they were going`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/signin\\?next=${encodeURIComponent(path).replace(/\//g, '%2F')}`));
      await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
    });
  }

  test('/admin is not reachable by anonymous visitors', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/$/);
  });

  test('public profile pages stay public', async ({ page }) => {
    await page.goto('/profile/someone');
    await expect(page).not.toHaveURL(/signin/);
  });
});
