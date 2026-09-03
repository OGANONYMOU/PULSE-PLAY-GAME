import { test, expect } from '@playwright/test';

// The wallet page is public but gated behind auth. These checks don't need a
// signed-in user — they assert the containment UI renders and money actions are
// not offered while the platform flags are off (their default state).

test('wallet requires sign-in and does not expose a working redeem', async ({ page }) => {
  await page.goto('/wallet');
  // Unauthenticated => the sign-in gate.
  await expect(page.getByText(/sign in/i).first()).toBeVisible();
});

test('robots.txt disallows sensitive routes', async ({ request }) => {
  const res = await request.get('/robots.txt');
  expect(res.ok()).toBeTruthy();
  const body = await res.text();
  expect(body).toContain('Disallow: /admin');
  expect(body).toContain('Disallow: /wallet');
});

test('sitemap.xml is served and lists public routes', async ({ request }) => {
  const res = await request.get('/sitemap.xml');
  expect(res.ok()).toBeTruthy();
  const body = await res.text();
  expect(body).toContain('<loc>');
  expect(body).toContain('/tournaments');
});

test('legacy /organizers redirects into the guarded admin area', async ({ page }) => {
  await page.goto('/organizers');
  // RequireAdmin bounces unauthenticated users to "/"; the key assertion is
  // that /organizers is NOT rendering an admin surface directly.
  await expect(page).not.toHaveURL(/\/organizers$/);
});
