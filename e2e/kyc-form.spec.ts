import { test, expect, type Page } from '@playwright/test';
import { mockSupabase, profileRow } from './fixtures/mockSupabase';

const user = { id: '11111111-1111-4111-8111-111111111111', email: 'm@example.test' };
const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('identity check asks for names and BVN only, never bank details', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await mockSupabase(page, { user, tables: { my_profile: [profileRow(user)] } });
  await page.goto('/wallet');
  const form = page.locator('form', { has: page.getByRole('button', { name: 'Verify identity' }) });
  for (const name of ['First name', 'Middle name (optional)', 'Last name', 'BVN']) await expect(form.getByLabel(name)).toBeVisible();
  await expect(form.getByLabel('Middle name (optional)')).not.toHaveAttribute('required');
  await expect(form.getByLabel('Account number')).toHaveCount(0);
  await expect(form.getByLabel('Bank', { exact: true })).toHaveCount(0);
  await form.getByLabel('BVN').fill('2222 2222 221x');
  await expect(form.getByLabel('BVN')).toHaveValue('22222222221');
  await fits(page);
  await form.screenshot({ path: 'test-results/kyc-form.png' });
});

test('the saved preferred account is filled in for withdrawals', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  const bank = { id: 'b1', user_id: user.id, bank_code: '058', bank_name: 'GTBank', account_number: '0123456789', account_name: 'ADA OBI', recipient_code: 'RCP_x', is_default: true };
  await mockSupabase(page, { user, tables: { my_profile: [profileRow(user)], user_bank_accounts: [bank] } });
  await page.goto('/wallet');
  await page.getByRole('tab', { name: 'Withdraw' }).click();
  await expect(page.getByRole('radio', { name: /ADA OBI/ })).toBeChecked();
  await expect(page.getByText('Paying to GTBank ••••6789')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add another account' })).toBeVisible();
  await fits(page);
  await page.locator('section[aria-labelledby="withdrawal-account"]').screenshot({ path: 'test-results/bank-account.png' });
});
