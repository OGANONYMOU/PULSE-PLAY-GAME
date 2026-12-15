import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Local-test-pass-1';

export async function login(page: Page, name: string) {
  await page.goto('/signin');
  await page.getByLabel(/email/i).first().fill(`${name}@local.test`);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('main').getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).not.toHaveURL(/signin/, { timeout: 15_000 });
}

/** Records everything a user would experience as broken. */
export function watch(page: Page, problems: Set<string>, where: () => string) {
  page.on('pageerror', (e) => problems.add(`${where()} | crash: ${e.message.slice(0, 160)}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime/i.test(m.text())) problems.add(`${where()} | console: ${m.text().slice(0, 200)}`); });
  page.on('response', async (r) => {
    if (r.status() < 400 || !r.url().includes(':54321')) return;
    const body = await r.text().catch(() => '');
    problems.add(`${where()} | ${r.status()} ${r.request().method()} ${r.url().split('54321')[1].split('?')[0]} ${body.slice(0, 200)}`);
  });
}
