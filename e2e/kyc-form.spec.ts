import { test, expect } from '@playwright/test';
import { mockSupabase, profileRow } from './fixtures/mockSupabase';

test('KYC form is labelled, takes digits only and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'm@example.test' };
  await mockSupabase(page, { user, tables: { my_profile: [profileRow(user)] } });
  await page.goto('/wallet');
  await page.getByLabel('Account number').fill('01-2345 6789999');
  await expect(page.getByLabel('Account number')).toHaveValue('0123456789');
  await page.getByLabel('BVN').fill('2222 2222 221x');
  await expect(page.getByLabel('BVN')).toHaveValue('22222222221');
  await expect(page.getByRole('button', { name: 'Verify identity' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Verify identity' }).locator('xpath=ancestor::form').screenshot({ path: 'test-results/kyc-form.png' });
});
