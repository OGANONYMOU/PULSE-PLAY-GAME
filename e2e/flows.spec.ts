import { test, expect } from '@playwright/test';
import { mockSupabase, MEMBER, profileRow } from './fixtures/mockSupabase';

const TID = '33333333-3333-4333-8333-333333333333';
const tournament = (over: Record<string, unknown> = {}) => ({
  id: TID, name: 'Friday Night Cup', description: 'weekly', status: 'upcoming', format: 'single_elimination',
  entry_fee: 50, prize_pool: 100, max_players: 16, current_players: 3, game_id: 'g1', created_by: 'someone-else',
  date: new Date(Date.now() + 86400000).toISOString(), games: { id: 'g1', name: 'EA FC', icon: null, logo_url: null }, ...over,
});

test.describe('auth flows', () => {
  test('sign-in form is label-associated and submits credentials to Supabase', async ({ page }) => {
    const m = await mockSupabase(page, { user: null });
    await page.goto('/signin');
    await page.getByLabel('Email').fill('member@example.com');
    await page.getByLabel('Password', { exact: true }).fill('correct-horse-battery');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect.poll(() => m.calls.filter((c) => c.kind === 'auth' && c.table.endsWith('/token')).length).toBeGreaterThan(0);
  });

  test('wrong credentials show an error and stay on sign-in', async ({ page }) => {
    await mockSupabase(page, { user: null });
    await page.goto('/signin');
    await page.getByLabel('Email').fill('x@example.com');
    await page.getByLabel('Password', { exact: true }).fill('wrongwrongwrong');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.getByText(/invalid|incorrect|failed|credentials/i).first()).toBeVisible();
    await expect(page).toHaveURL(/signin/);
  });

  test('open-redirect attempt via ?next is neutralised after sign-in', async ({ page }) => {
    await mockSupabase(page, { user: null });
    await page.goto('/signin?next=https%3A%2F%2Fevil.example');
    await page.getByLabel('Email').fill('member@example.com');
    await page.getByLabel('Password', { exact: true }).fill('correct-horse-battery');
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForTimeout(800);
    expect(new URL(page.url()).origin).toBe('http://localhost:4173');
  });

  test('register blocks submit until terms/age is accepted and validates fields', async ({ page }) => {
    const m = await mockSupabase(page, { user: null });
    await page.goto('/register');
    await page.getByRole('button', { name: /create account|sign up|register/i }).first().click();
    expect(m.calls.filter((c) => c.kind === 'auth' && c.table.endsWith('/signup'))).toHaveLength(0);
    await expect(page.getByText(/required|enter|must/i).first()).toBeVisible();
    await page.getByLabel(/first name/i).fill('Ada');
    await page.getByLabel(/gaming username/i).fill('ada_player');
    await page.getByLabel(/^email/i).fill('ada@example.com');
    await page.getByLabel(/^password/i).first().fill('longenough1');
    await page.getByLabel(/confirm password/i).fill('longenough1');
    await page.getByRole('button', { name: /create account|sign up|register/i }).first().click();
    expect(m.calls.filter((c) => c.kind === 'auth' && c.table.endsWith('/signup'))).toHaveLength(0);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /create account|sign up|register/i }).first().click();
    await expect.poll(() => m.calls.filter((c) => c.kind === 'auth' && c.table.endsWith('/signup')).length).toBe(1);
    const body = m.calls.find((c) => c.table.endsWith('/signup'))!.body as { data?: { terms_accepted_at?: string } };
    expect(body.data?.terms_accepted_at).toBeTruthy();
  });

  test('forgot-password sends a recovery request and confirms', async ({ page }) => {
    const m = await mockSupabase(page, { user: null });
    await page.goto('/forgot-password');
    await page.getByLabel(/email/i).fill('member@example.com');
    await page.getByRole('button', { name: /send|reset/i }).click();
    await expect.poll(() => m.calls.filter((c) => c.table.endsWith('/recover')).length).toBe(1);
    await expect(page.getByText(/reset link is on its way/i).first()).toBeVisible();
  });

  test('reset-password without a recovery session explains the link is invalid', async ({ page }) => {
    await mockSupabase(page, { user: null });
    await page.goto('/reset-password');
    await expect(page.getByText(/invalid|expired|request a new/i).first()).toBeVisible();
  });
});

test.describe('email links (/auth/callback)', () => {
  test('a token_hash link is verified with the server and an invalid one explains itself', async ({ page }) => {
    let verifyBody = '';
    await mockSupabase(page, { user: null });
    await page.route(/\/auth\/v1\/verify/, (r) => { verifyBody = r.request().postData() ?? ''; return r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: 400, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' }) }); });
    await page.goto('/auth/callback?token_hash=abc123&type=signup');
    await expect(page.getByText(/invalid or has expired/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /back to sign in/i })).toBeVisible();
    expect(verifyBody).toContain('abc123');
    expect(verifyBody).toContain('signup');
  });

  test('a code link opened in a browser without the original session says what to do instead of failing silently', async ({ page }) => {
    await mockSupabase(page, { user: null });
    await page.goto('/auth/callback?code=some-code-from-another-browser');
    await expect(page.getByText(/different browser/i).first()).toBeVisible();
    await expect(page.getByText(/just sign in|sign in/i).first()).toBeVisible();
  });

  test('unknown token types are ignored, not sent to the server', async ({ page }) => {
    let verified = false;
    await mockSupabase(page, { user: null });
    await page.route(/\/auth\/v1\/verify/, (r) => { verified = true; return r.fulfill({ status: 400, body: '{}' }); });
    await page.goto('/auth/callback?token_hash=abc&type=evil');
    await page.waitForTimeout(800);
    expect(verified).toBe(false);
  });
});

test.describe('tournament join (money path)', () => {
  const base = { user: MEMBER, tables: { my_profile: [profileRow(MEMBER)], tournaments: [tournament()], tournament_participants: [] as Record<string, unknown>[] } };

  test('joining a paid tournament goes through the join_tournament RPC and never writes money tables', async ({ page }) => {
    const m = await mockSupabase(page, { ...base, rpc: { join_tournament: () => null } });
    await page.goto(`/tournaments/${TID}`);
    await page.getByRole('button', { name: /join \(50 pp\)/i }).click();
    await page.getByRole('button', { name: /confirm|register|join/i }).last().click();
    await expect.poll(() => m.rpcCalls('join_tournament').length).toBe(1);
    expect(m.rpcCalls('join_tournament')[0].body).toMatchObject({ p_tournament_id: TID });
    const forbidden = m.calls.filter((c) => c.kind === 'rest' && c.method !== 'GET' && c.method !== 'HEAD' &&
      /wallet|ledger|pulsepoint|gamercred|leaderboard|tournament_participants/.test(c.table));
    expect(forbidden, 'client must not write balances/participation directly').toEqual([]);
  });

  test('insufficient-funds error from the server is surfaced to the user', async ({ page }) => {
    const m = await mockSupabase(page, { ...base, rpc: { join_tournament: () => ({ __status: 400, body: { message: 'Insufficient PulsePoints', code: 'P0001' } }) } });
    await page.goto(`/tournaments/${TID}`);
    await page.getByRole('button', { name: /join \(50 pp\)/i }).click();
    await page.getByRole('button', { name: /confirm|register|join/i }).last().click();
    await expect(page.getByText(/insufficient pulsepoints/i).first()).toBeVisible();
    expect(m.rpcCalls('join_tournament')).toHaveLength(1);
  });

  test('a full tournament cannot be joined', async ({ page }) => {
    await mockSupabase(page, { ...base, tables: { ...base.tables, tournaments: [tournament({ current_players: 16 })] } });
    await page.goto(`/tournaments/${TID}`);
    await expect(page.getByRole('button', { name: /tournament full/i })).toBeDisabled();
  });

  test('signed-out visitors are told to sign in instead of calling the RPC', async ({ page }) => {
    const m = await mockSupabase(page, { user: null, tables: base.tables });
    await page.goto(`/tournaments/${TID}`);
    await page.getByRole('button', { name: /join/i }).first().click();
    await expect(page.getByText(/sign in to join/i).first()).toBeVisible();
    expect(m.rpcCalls('join_tournament')).toHaveLength(0);
  });
});
