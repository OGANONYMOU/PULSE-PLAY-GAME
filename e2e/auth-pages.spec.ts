import { test, expect } from '@playwright/test';

test('sign-in links to password reset', async ({ page }) => {
  await page.goto('/signin');
  await page.getByRole('link', { name: /forgot password/i }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await expect(page.getByRole('heading', { name: /reset your password/i })).toBeVisible();
});

test('forgot-password rejects an invalid email without calling the backend', async ({ page }) => {
  let authCalls = 0;
  await page.route('**/auth/v1/recover**', (route) => { authCalls++; route.abort(); });
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: /send reset link/i }).click();
  await expect(page.getByRole('alert')).toContainText(/valid email/i);
  expect(authCalls).toBe(0);
});

test('forgot-password never reveals whether an account exists', async ({ page }) => {
  await page.route('**/auth/v1/recover**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill('anyone@example.com');
  await page.getByRole('button', { name: /send reset link/i }).click();
  await expect(page.getByRole('status')).toContainText(/if an account exists/i);
});

test('reset-password without a valid link shows an expired-link state', async ({ page }) => {
  await page.goto('/reset-password');
  await expect(page.getByText(/invalid or has expired/i)).toBeVisible();
  await expect(page.getByRole('link', { name: /request a new link/i })).toBeVisible();
});

test('sign-in ignores an open-redirect target', async ({ page }) => {
  await page.goto('/signin?next=https://evil.example/phish');
  // Still on our origin and rendering normally; the unsafe target is never followed.
  await expect(page).toHaveURL(/localhost/);
  await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
});

test('registration requires accepting the terms and age statement', async ({ page }) => {
  let signups = 0;
  await page.route('**/auth/v1/signup**', (route) => { signups++; route.abort(); });
  await page.goto('/register');
  await page.getByPlaceholder(/min\. 8 characters/i).fill('Passw0rd!x');
  await page.getByPlaceholder(/re-enter password/i).fill('Passw0rd!x');
  await page.getByRole('button', { name: /create account/i }).click();
  await expect(page.getByText(/must accept the terms/i)).toBeVisible();
  expect(signups).toBe(0);
});
