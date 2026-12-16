import { test, expect, type Browser, type Page } from '@playwright/test';
// @ts-expect-error plain JS helper
import { sql, PASSWORD } from './stack.mjs';
import { login, watch } from './helpers';

const CUP = '30000000-0000-4000-8000-000000000001';
const id = (n: string) => sql(`select id from auth.users where email='${n}@local.test'`);
const problems = new Set<string>();

async function as(browser: Browser, name: string, path: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  watch(page, problems, () => name);
  page.on('dialog', (d) => d.accept());
  await login(page, name);
  await page.goto(path);
  await page.waitForLoadState('networkidle').catch(() => {});
  return page;
}
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name }).or(page.getByRole('button', { name })).first();
const db = (q: string, expected: string | RegExp, ms = 20_000) =>
  expect.poll(() => sql(q), { timeout: ms, message: q }).toMatch(expected instanceof RegExp ? expected : new RegExp(`^${expected}$`));

test.afterAll(() => { console.log('PROBLEMS\n' + [...problems].join('\n')); });
test.setTimeout(90_000);

test('1 register a new account', async ({ page }) => {
  watch(page, problems, () => 'register');
  await page.goto('/register');
  const main = page.getByRole('main');
  await main.getByLabel(/username/i).fill('newbie');
  await main.getByLabel(/email/i).fill('newbie@local.test');
  for (const field of await main.locator('input[type="password"]').all()) await field.fill(PASSWORD);
  for (const field of await main.getByLabel(/first name|last name/i).all()) await field.fill('New');
  for (const field of await main.getByLabel(/phone/i).all()) await field.fill('08031234567');
  for (const box of await main.getByRole('checkbox').all()) await box.check();
  await main.getByRole('button', { name: /create|sign up|register|join/i }).last().click();
  await db("select username from profiles where email='newbie@local.test'", 'newbie');
});

test('2 KYC with BVN only, then save a withdrawal account', async ({ browser }) => {
  const page = await as(browser, 'player1', '/wallet');
  await page.getByLabel('First name').fill('Ada');
  await page.getByLabel(/^Middle name/).fill('Ngozi');
  await page.getByLabel('Last name').fill('Obi');
  await page.getByLabel(/BVN/).fill('22212345671');
  await page.getByRole('button', { name: /verify/i }).click();
  await db(`select status from user_kyc_verifications where user_id='${id('player1')}'`, 'verified');
  await tab(page, /withdraw/i).click();
  await page.getByLabel('Account number').fill('0123456789');
  await page.getByRole('button', { name: /save account|verify|save|add/i }).last().click();
  await db(`select count(*) from user_bank_accounts where user_id='${id('player1')}' and is_default`, '1');
});

test('3 the same BVN cannot verify a second account', async ({ browser }) => {
  const page = await as(browser, 'player2', '/wallet');
  await page.getByLabel('First name').fill('Ada');
  await page.getByLabel('Last name').fill('Obi');
  await page.getByLabel(/BVN/).fill('22212345671');
  await page.getByRole('button', { name: /verify/i }).click();
  await db(`select status from user_kyc_verifications where user_id='${id('player2')}'`, 'rejected');
});

test('4 deposit through Paystack checkout, both players', async ({ browser }) => {
  for (const name of ['player1', 'player2']) {
    const page = await as(browser, name, '/wallet');
    await page.getByLabel('Deposit amount in Naira').fill('5000');
    await page.getByRole('button', { name: 'Fund via Paystack' }).click();
    await db(`select coalesce(sum(delta_kobo),0) from ngn_wallet_ledger where user_id='${id(name)}'`, '500000', 40_000);
  }
});

test('5 convert to entry tokens and join the paid cup', async ({ browser }) => {
  for (const name of ['player1', 'player2']) {
    const page = await as(browser, name, '/wallet');
    await tab(page, /convert/i).click();
    await page.getByRole('main').locator('form input[type="number"]').first().fill('3000');
    await page.getByRole('main').locator('form button[type="submit"]').first().click();
    await db(`select count(*) from pulsepoints_ledger where user_id='${id(name)}' and delta>0`, /^[1-9]/);
    await page.goto(`/tournaments/${CUP}`);
    await page.getByRole('button', { name: /join|register|enter/i }).first().click();
    const ign = page.getByPlaceholder(/in-?game|username|IGN|name/i).last();
    if (await ign.isVisible().catch(() => false)) { await ign.fill(`${name}_ign`); await page.getByRole('button', { name: /confirm|pay|join|register/i }).last().click(); }
    await db(`select count(*) from tournament_participants where tournament_id='${CUP}' and user_id='${id(name)}'`, '1');
  }
});

test('5b both players check in', async ({ browser }) => {
  for (const name of ['player1', 'player2']) {
    const page = await as(browser, name, `/tournaments/${CUP}`);
    await page.getByRole('button', { name: /check in/i }).first().click();
    await db(`select status from tournament_participants where tournament_id='${CUP}' and user_id='${id(name)}'`, 'checked_in');
  }
});

test('6 admin builds the bracket and starts the cup', async ({ browser }) => {
  const page = await as(browser, 'superadmin', `/tournaments/${CUP}`);
  await tab(page, /manage/i).click();
  await tab(page, /fixtures/i).click();
  await page.getByRole('button', { name: /generate/i }).first().click();
  await db(`select count(*) from matches where tournament_id='${CUP}'`, /^[1-9]/);
  await db(`select status from tournaments where id='${CUP}'`, 'ongoing');
});

test('7 player1 reports the result, player2 confirms it', async ({ browser }) => {
  const p1 = id('player1');
  for (const name of ['player1', 'player2']) {
    const page = await as(browser, name, `/tournaments/${CUP}`);
    await tab(page, /bracket/i).click();
    await page.getByRole('main').getByText('player1', { exact: true }).last().click();
    if (name === 'player1') {
      await page.getByRole('button', { name: /submit match result/i }).click();
      const scores = page.locator('input[type="number"][min="0"]');
      const first = sql(`select player1_id from matches where tournament_id='${CUP}' limit 1`) === p1;
      await scores.nth(0).fill(first ? '3' : '1');
      await scores.nth(1).fill(first ? '1' : '3');
      await page.locator('input[type="file"]').setInputFiles({ name: 'score.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') });
      await page.getByRole('button', { name: 'Submit Result' }).click();
      await db(`select count(*) from match_reports`, '1');
    } else {
      await page.getByRole('button', { name: 'Confirm Result' }).click();
      await db(`select winner_id::text from matches where tournament_id='${CUP}' limit 1`, p1);
    }
  }
});

test('7b the cup completes and pays the sponsored prize', async () => {
  await db(`select status from tournaments where id='${CUP}'`, 'completed');
  await db(`select sum(delta) from pulsepoints_ledger where reason like 'Tournament win%'`, '5000'); // staff-sponsored; the community cap is checked in SQL
});

test('8 admin queues the prize and approves it to the wallet', async ({ browser }) => {
  const page = await as(browser, 'admin', '/admin/finance');
  await tab(page, /prize|winner|payout/i).click();
  await page.getByPlaceholder(/username/i).first().fill('player1');
  await page.getByPlaceholder(/tournament/i).first().fill('Local Cup');
  await page.locator('form input[type="number"]').last().fill('60000');
  await page.locator('form button[type="submit"]').first().click();
  await db(`select count(*) from tournament_payout_queue where winner_user_id='${id('player1')}'`, '1');
  await page.getByRole('button', { name: /wallet/i }).first().click();
  await db(`select sum(delta_kobo) > 500000 from ngn_wallet_ledger where user_id='${id('player1')}'`, 't');
});

test('9 player1 withdraws; admin approves; bank transfer completes', async ({ browser }) => {
  const player = await as(browser, 'player1', '/wallet');
  await tab(player, /withdraw/i).click();
  await player.getByLabel('Withdrawal amount in NGN').fill('2000');
  await player.getByRole('button', { name: 'Request Withdrawal' }).click();
  await db(`select count(*) from withdrawal_requests where user_id='${id('player1')}'`, '1');
  const admin = await as(browser, 'admin', '/admin/finance');
  await tab(admin, /withdrawal/i).click().catch(() => {});
  await admin.getByRole('button', { name: /approve/i }).first().click();
  await db(`select status from withdrawal_requests where user_id='${id('player1')}'`, 'paid');
});

test('10 rejected withdrawal is refunded', async ({ browser }) => {
  const balance = () => sql(`select sum(delta_kobo) from ngn_wallet_ledger where user_id='${id('player1')}'`);
  const before = balance();
  const player = await as(browser, 'player1', '/wallet');
  await tab(player, /withdraw/i).click();
  await player.getByLabel('Withdrawal amount in NGN').fill('1500');
  await player.getByRole('button', { name: 'Request Withdrawal' }).click();
  await db(`select count(*) from withdrawal_requests where user_id='${id('player1')}'`, '2');
  const admin = await as(browser, 'admin', '/admin/finance');
  await admin.getByRole('button', { name: /reject/i }).first().click();
  await db(`select count(*) from withdrawal_requests where status='rejected'`, '1');
  expect(balance()).toBe(before);
});

test('11 send money to another player', async ({ browser }) => {
  const page = await as(browser, 'player1', '/wallet');
  await tab(page, /send|transfer|p2p/i).click();
  await page.getByPlaceholder('@username').fill('player3');
  await page.getByPlaceholder('Amount (₦)').fill('500');
  await page.getByRole('button', { name: /^Send ₦/ }).click();
  await db(`select sum(delta_kobo) from ngn_wallet_ledger where user_id='${id('player3')}'`, '50000');
});

const CUP2 = '30000000-0000-4000-8000-000000000002';

test('12 a disputed match is settled by staff (3 players, one bye)', async ({ browser }) => {
  for (const name of ['player1', 'player2', 'player3']) {
    const page = await as(browser, name, `/tournaments/${CUP2}`);
    await page.getByRole('button', { name: /join free/i }).first().click();
    await db(`select count(*) from tournament_participants where tournament_id='${CUP2}' and user_id='${id(name)}'`, '1');
  }
  const admin = await as(browser, 'superadmin', `/tournaments/${CUP2}`);
  await tab(admin, /manage/i).click();
  await tab(admin, /fixtures/i).click();
  await admin.getByRole('button', { name: /generate/i }).first().click();
  await db(`select count(*) from matches where tournament_id='${CUP2}'`, '3');

  const live = `from matches where tournament_id='${CUP2}' and round=1 and not is_bye`;
  const [first, second] = sql(`select (select username from profiles where id=player1_id) || ',' || (select username from profiles where id=player2_id) ${live}`).split(',');
  for (const name of [first, second]) {
    const page = await as(browser, name, `/tournaments/${CUP2}`);
    await tab(page, /bracket/i).click();
    await page.getByRole('main').getByText(name, { exact: true }).last().click({ force: true });
    if (name === first) {
      await page.getByRole('button', { name: /submit match result/i }).click();
      await page.locator('input[type="number"][min="0"]').nth(0).fill('2');
      await page.locator('input[type="number"][min="0"]').nth(1).fill('0');
      await page.locator('input[type="file"]').setInputFiles({ name: 'score.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') });
      await page.getByRole('button', { name: 'Submit Result' }).click();
      await db(`select status ${live}`, 'awaiting_proof');
    } else {
      await page.getByRole('button', { name: 'Dispute', exact: true }).click();
      await page.getByPlaceholder(/explain why/i).fill('Wrong score');
      await page.getByRole('button', { name: 'Dispute', exact: true }).last().click();
      await db(`select status ${live}`, 'disputed');
    }
  }
  await admin.goto(`/tournaments/${CUP2}`);
  await tab(admin, /manage/i).click();
  await tab(admin, /disputes/i).click();
  await admin.getByRole('button', { name: `Award win to ${second}` }).click();
  await db(`select (select username from profiles where id=winner_id) ${live}`, second);
  await db(`select state from disputes`, 'resolved');
  await db(`select count(*) from matches where tournament_id='${CUP2}' and round=2 and player1_id is not null and player2_id is not null`, '1');
});

test('13 create a tournament through the wizard', async ({ browser }) => {
  const page = await as(browser, 'player4', '/tournaments/create');
  const main = page.getByRole('main');
  for (let step = 0; step < 9; step++) {
    await page.waitForTimeout(800);
    const host = main.getByRole('button', { name: /create my organizer/i });
    if (await host.isVisible().catch(() => false)) { await host.click(); await main.getByPlaceholder('My Esports Club').fill('Local Club'); await main.getByRole('button', { name: /create & select/i }).click(); await db(`select count(*) from organizers where owner_id='${id('player4')}'`, '1'); await page.waitForTimeout(1000); }
    const name = main.getByPlaceholder(/eFootball Cup/i);
    if (await name.isVisible().catch(() => false)) await name.fill('Wizard Cup');
    const org = main.getByText('Local Club').first();
    if (await org.isVisible().catch(() => false)) await org.click();
    const game = main.getByText('Free Fire', { exact: false }).first();
    if (await game.isVisible().catch(() => false)) await game.click();
    const date = main.locator('input[type="datetime-local"]').first();
    if (await date.isVisible().catch(() => false)) await date.fill('2027-01-20T18:00');
    const create = main.getByRole('button', { name: /create tournament/i });
    if (await create.isVisible().catch(() => false)) { await create.click(); break; }
    await main.getByRole('button', { name: /next/i }).click();
  }
  await db(`select count(*) from tournaments where name='Wizard Cup' and created_by='${id('player4')}'`, '1');
});

test('14 redeem a reward; admin fulfils it', async ({ browser }) => {
  const page = await as(browser, 'player1', '/shop');
  await page.getByRole('button', { name: /redeem|buy|get/i }).first().click();
  await page.getByPlaceholder(/enter your player id/i).fill('PLAYER-123');
  await page.locator('form button[type="submit"]').last().click();
  await db(`select status from reward_redemptions`, 'pending');
  const admin = await as(browser, 'admin', '/admin/shop');
  await admin.getByPlaceholder(/voucher/i).first().fill('CODE-1');
  await admin.getByRole('button', { name: /fulfil/i }).first().click();
  await db(`select status from reward_redemptions`, 'fulfilled');
});

test('15 moderators cannot reach money pages', async ({ browser }) => {
  const page = await as(browser, 'moderator', '/admin/finance');
  await expect(page.getByRole('button', { name: /approve/i })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByText('player1@local.test')).toHaveCount(0);
});
